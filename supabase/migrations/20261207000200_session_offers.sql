create table private.session_offers (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  script_id uuid not null,
  script_version bigint not null check (script_version >= 0),
  claim_hash bytea unique check (octet_length(claim_hash) = 32),
  snapshot jsonb check (jsonb_typeof(snapshot) = 'object' and octet_length(snapshot::text) <= 4194304),
  state text not null default 'ready' check (state in ('ready','claimed','cancelled','expired')),
  created_at timestamptz not null,
  expires_at timestamptz not null,
  check (expires_at > created_at and expires_at <= created_at + interval '10 minutes'),
  check ((state='ready')=(claim_hash is not null)),
  check ((state='ready')=(snapshot is not null))
);
create index session_offer_expiry on private.session_offers(expires_at);
create index session_offer_owner on private.session_offers(owner_id,expires_at);
alter table private.session_offers enable row level security;
revoke all on private.session_offers from public, anon, authenticated;

create function private.offer_json(r private.session_offers) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id',r.id,'scriptId',r.script_id,'version',r.script_version,
    'expiresAt',r.expires_at,'state',r.state);
$$;
revoke all on function private.offer_json(private.session_offers) from public, anon, authenticated;

create function public.offer_budget(p_kind text,p_subject bytea) returns integer
language plpgsql security definer set search_path = '' as $$
declare cap integer; used integer; moment timestamptz := clock_timestamp();
begin
  cap := case p_kind
    when 'issue-owner' then 10 when 'issue-source' then 100 when 'issue-global' then 100
    when 'manage-owner' then 60 when 'manage-source' then 300 when 'manage-global' then 3000
    when 'claim-request' then 60 when 'claim-source' then 300 when 'claim-global' then 3000 else null end;
  if cap is null or p_subject is null or octet_length(p_subject)<>32 then
    raise exception using errcode='22023',message='Invalid budget';
  end if;
  insert into private.connect_budgets(kind,subject,window_start,hits)
    values ('offer-' || p_kind,p_subject,date_trunc('minute',moment),1)
    on conflict (kind,subject,window_start) do update set hits=least(private.connect_budgets.hits+1,cap+1)
    returning hits into used;
  delete from private.connect_budgets where ctid in (
    select ctid from private.connect_budgets where window_start<moment-interval '2 minutes'
      order by window_start limit 500 for update skip locked);
  update private.session_offers set state='expired',snapshot=null,claim_hash=null where id in (
    select id from private.session_offers where state='ready' and expires_at<=moment
      order by expires_at limit 100 for update skip locked);
  delete from private.session_offers where id in (
    select id from private.session_offers where expires_at<moment-interval '24 hours'
      order by expires_at limit 100 for update skip locked);
  return case when used>cap then greatest(1,ceil(extract(epoch from
    date_trunc('minute',moment)+interval '1 minute'-moment))::integer) else 0 end;
end;
$$;

create function public.offer_create(p_owner uuid,p_id uuid,p_script uuid,p_version bigint,p_claim_hash bytea) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.scripts; r private.session_offers; payload jsonb; moment timestamptz;
begin
  perform private.connect_actor(p_owner);
  if p_id is null or p_claim_hash is null or octet_length(p_claim_hash)<>32 then
    raise exception using errcode='22023',message='Invalid offer';
  end if;
  select * into s from public.scripts where id=p_script and owner_id=p_owner for share;
  if not found then raise exception using errcode='P0002',message='Script unavailable'; end if;
  if p_version is null or p_version<>s.version then raise exception using errcode='40001',message='Stale version'; end if;
  payload := jsonb_build_object('requestId',p_id) || private.connect_script(p_owner,s.id);
  if octet_length(payload::text)>4194304 then raise exception using errcode='54000',message='Document too large'; end if;
  perform private.connect_actor(p_owner);
  -- Serialize admission only; script copying happens before this short capacity lock.
  perform pg_catalog.pg_advisory_xact_lock(734291,1);
  moment := clock_timestamp();
  if (select count(*) from private.session_offers where state='ready' and expires_at>moment)>=100
    or (select count(*) from private.session_offers where owner_id=p_owner and state='ready' and expires_at>moment)>=5 then
    raise exception using errcode='P0429',message='Too many pending offers';
  end if;
  insert into private.session_offers(id,owner_id,script_id,script_version,claim_hash,snapshot,created_at,expires_at)
    values (p_id,p_owner,s.id,s.version,p_claim_hash,payload,moment,moment+interval '10 minutes') returning * into r;
  return private.offer_json(r);
end;
$$;

create function public.offer_account(p_owner uuid,p_id uuid,p_action text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r private.session_offers;
begin
  perform private.connect_actor(p_owner);
  if p_action not in ('status','cancel') or p_action is null then
    raise exception using errcode='22023',message='Invalid operation';
  end if;
  select * into r from private.session_offers where id=p_id and owner_id=p_owner for update;
  if not found then raise exception using errcode='P0002',message='Offer unavailable'; end if;
  if r.state='ready' and r.expires_at<=clock_timestamp() then
    update private.session_offers set state='expired',snapshot=null,claim_hash=null where id=r.id returning * into r;
  elsif r.state='ready' and p_action='cancel' then
    update private.session_offers set state='cancelled',snapshot=null,claim_hash=null where id=r.id returning * into r;
  end if;
  -- Return the actual terminal state, never pretend already-claimed data was recalled.
  return private.offer_json(r);
end;
$$;

create function public.offer_claim(p_id uuid,p_claim_hash bytea) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r private.session_offers; payload jsonb;
begin
  select * into r from private.session_offers where id=p_id and claim_hash=p_claim_hash for update;
  if not found then raise exception using errcode='P0002',message='Offer unavailable'; end if;
  if r.expires_at<=clock_timestamp() then raise exception using errcode='P0410',message='Offer expired'; end if;
  if r.state<>'ready' then raise exception using errcode='P0002',message='Offer unavailable'; end if;
  payload := r.snapshot;
  update private.session_offers set state='claimed',snapshot=null,claim_hash=null where id=r.id;
  return payload;
end;
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname like 'offer_%' loop
    execute format('revoke all on function %s from public, anon, authenticated',f.signature);
    execute format('grant execute on function %s to service_role',f.signature);
  end loop;
end;
$$;
