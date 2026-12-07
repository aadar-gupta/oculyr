create table private.session_handoffs (
  id uuid primary key default gen_random_uuid(),
  code_hash bytea unique check (octet_length(code_hash) = 32),
  proof_hash bytea check (octet_length(proof_hash) = 32),
  owner_id uuid references auth.users(id) on delete cascade,
  state text not null default 'waiting' check (state in ('waiting','ready','consumed','cancelled','expired')),
  snapshot jsonb check (jsonb_typeof(snapshot) = 'object' and octet_length(snapshot::text) <= 4194304),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  check (expires_at > created_at and expires_at <= created_at + interval '10 minutes'),
  check ((state = 'ready') = (snapshot is not null)),
  check (state <> 'ready' or owner_id is not null),
  check (state <> 'waiting' or owner_id is null),
  check ((state in ('waiting','ready')) = (code_hash is not null and proof_hash is not null))
);
create index session_handoff_expiry on private.session_handoffs(expires_at);
alter table private.session_handoffs enable row level security;
revoke all on private.session_handoffs from public, anon, authenticated;

-- Budgets commit in separate HTTP->RPC calls. The fixed unverified-source bucket
-- is deliberately independent from the legacy device protocol while both coexist.
create function public.handoff_budget(p_kind text,p_subject bytea) returns integer
language plpgsql security definer set search_path = '' as $$
declare cap integer; used integer; moment timestamptz := clock_timestamp();
begin
  cap := case p_kind
    when 'start-source' then 5 when 'start-global' then 60
    when 'account-source' then 100 when 'account-global' then 100 when 'account-owner' then 10
    when 'receive-source' then 300 when 'receive-global' then 3000 when 'request' then 60 else null end;
  if cap is null or p_subject is null or octet_length(p_subject) <> 32 then
    raise exception using errcode='22023',message='Invalid budget';
  end if;
  insert into private.connect_budgets(kind,subject,window_start,hits)
    values ('handoff-' || p_kind,p_subject,date_trunc('minute',moment),1)
    on conflict (kind,subject,window_start) do update
      set hits=least(private.connect_budgets.hits+1,cap+1)
    returning hits into used;
  delete from private.connect_budgets where ctid in (
    select ctid from private.connect_budgets where window_start < moment-interval '2 minutes'
      order by window_start limit 500 for update skip locked);
  -- Opportunistic bounded cleanup, not a claim of a scheduled retention job.
  update private.session_handoffs set state='expired',snapshot=null,code_hash=null,proof_hash=null
    where id in (select id from private.session_handoffs where expires_at<=moment and state in ('waiting','ready')
      order by expires_at limit 100 for update skip locked);
  delete from private.session_handoffs where id in (
    select id from private.session_handoffs where expires_at<moment-interval '24 hours'
      order by expires_at limit 100 for update skip locked);
  return case when used>cap then greatest(1,ceil(extract(epoch from
    date_trunc('minute',moment)+interval '1 minute'-moment))::integer) else 0 end;
end;
$$;

create function public.handoff_create(p_code bytea,p_proof bytea) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r private.session_handoffs; moment timestamptz := clock_timestamp();
begin
  if p_code is null or p_proof is null or octet_length(p_code)<>32 or octet_length(p_proof)<>32 then
    raise exception using errcode='22023',message='Invalid handoff';
  end if;
  insert into private.session_handoffs(code_hash,proof_hash,created_at,expires_at)
    values (p_code,p_proof,moment,moment+interval '10 minutes') returning * into r;
  return jsonb_build_object('id',r.id,'expiresAt',r.expires_at,'pollAfterMs',2000);
end;
$$;

create function public.handoff_account(p_owner uuid,p_action text,p_id uuid default null,
  p_code bytea default null,p_script uuid default null,p_version bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r private.session_handoffs; s public.scripts; payload jsonb;
begin
  perform private.connect_actor(p_owner);
  if p_action='cancel' then
    select * into r from private.session_handoffs where id=p_id and owner_id=p_owner for update;
    if not found then raise exception using errcode='P0002',message='Handoff unavailable'; end if;
    if r.state='cancelled' then return jsonb_build_object('status','cancelled'); end if;
    if r.state<>'ready' or r.expires_at<=clock_timestamp() then
      raise exception using errcode='40001',message='Handoff no longer pending';
    end if;
    update private.session_handoffs set state='cancelled',snapshot=null,code_hash=null,proof_hash=null where id=r.id;
    return jsonb_build_object('status','cancelled');
  end if;
  if p_action not in ('lookup','attach') or p_action is null then
    raise exception using errcode='22023',message='Invalid operation';
  end if;
  select * into r from private.session_handoffs where code_hash=p_code for update;
  if not found or r.state<>'waiting' or r.expires_at<=clock_timestamp() then
    raise exception using errcode='P0002',message='Handoff unavailable';
  end if;
  if p_action='lookup' then return jsonb_build_object('id',r.id,'expiresAt',r.expires_at); end if;
  if p_id is null or p_id<>r.id then raise exception using errcode='40001',message='Handoff changed'; end if;
  select * into s from public.scripts where id=p_script and owner_id=p_owner for share;
  if not found then raise exception using errcode='P0002',message='Script unavailable'; end if;
  if p_version is null or p_version<>s.version then raise exception using errcode='40001',message='Stale version'; end if;
  payload := jsonb_build_object('requestId',r.id) || private.connect_script(p_owner,s.id);
  if octet_length(payload::text)>4194304 then raise exception using errcode='54000',message='Document too large'; end if;
  -- Recheck expiry/identity after waiting for the script lock and copying all cues.
  perform private.connect_actor(p_owner);
  if r.expires_at<=clock_timestamp() then raise exception using errcode='P0410',message='Handoff expired'; end if;
  update private.session_handoffs set state='ready',owner_id=p_owner,snapshot=payload where id=r.id;
  return jsonb_build_object('id',r.id,'expiresAt',r.expires_at,'scriptId',s.id,'version',s.version);
end;
$$;

create function public.handoff_receive(p_id uuid,p_proof bytea,p_action text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r private.session_handoffs; payload jsonb;
begin
  if p_action not in ('poll','consume','cancel') or p_action is null then
    raise exception using errcode='22023',message='Invalid operation';
  end if;
  select * into r from private.session_handoffs where id=p_id and proof_hash=p_proof for update;
  if not found then raise exception using errcode='P0002',message='Handoff unavailable'; end if;
  if r.expires_at<=clock_timestamp() then raise exception using errcode='P0410',message='Handoff expired'; end if;
  if p_action='poll' then
    return jsonb_build_object('status',r.state,'expiresAt',r.expires_at,'pollAfterMs',2000);
  elsif p_action='cancel' then
    update private.session_handoffs set state='cancelled',snapshot=null,code_hash=null,proof_hash=null where id=r.id;
    return jsonb_build_object('status','cancelled');
  end if;
  if r.state<>'ready' then raise exception using errcode='40001',message='Text not ready'; end if;
  payload := r.snapshot;
  update private.session_handoffs set state='consumed',snapshot=null,code_hash=null,proof_hash=null where id=r.id;
  return payload;
end;
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname like 'handoff_%' loop
    execute format('revoke all on function %s from public, anon, authenticated',f.signature);
    execute format('grant execute on function %s to service_role',f.signature);
  end loop;
end;
$$;
