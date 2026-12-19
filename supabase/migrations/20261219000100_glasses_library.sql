-- Separate from transitional write-capable devices and single-text handoffs.
create table private.glasses_connections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  credential_hash bytea unique check (octet_length(credential_hash)=32),
  created_at timestamptz not null default clock_timestamp(),
  last_seen_at timestamptz,
  revoked_at timestamptz,
  unique(id,owner_id),
  check (revoked_at is null or credential_hash is null)
);
create table private.glasses_pairings (
  id uuid primary key default gen_random_uuid(),
  code_hash bytea unique check (octet_length(code_hash)=32),
  proof_hash bytea check (octet_length(proof_hash)=32),
  name text not null check (length(btrim(name)) between 1 and 200),
  owner_id uuid,
  connection_id uuid,
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  exchanged_at timestamptz,
  cancelled_at timestamptz,
  foreign key(connection_id,owner_id) references private.glasses_connections(id,owner_id) on delete cascade,
  check ((owner_id is null)=(connection_id is null)),
  check (isfinite(expires_at) and expires_at>created_at and expires_at<=created_at+interval '10 minutes'),
  check ((exchanged_at is null and cancelled_at is null)=(proof_hash is not null and code_hash is not null))
);
create index glasses_pairing_expiry on private.glasses_pairings(expires_at);
create index glasses_connection_owner on private.glasses_connections(owner_id,id);
alter table private.glasses_connections enable row level security;
alter table private.glasses_pairings enable row level security;
revoke all on private.glasses_connections,private.glasses_pairings from public,anon,authenticated,service_role;

create function private.glasses_metadata(d private.glasses_connections) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('id',d.id,'ownerId',d.owner_id,'name',d.name,'createdAt',d.created_at,
    'lastSeenAt',d.last_seen_at,'revokedAt',d.revoked_at,
    'state',case when d.revoked_at is not null then 'revoked'
      when d.credential_hash is not null then 'connected'
      when exists(select 1 from private.glasses_pairings where connection_id=d.id and cancelled_at is null
        and exchanged_at is null and expires_at>clock_timestamp()) then 'pending' else 'expired' end);
$$;
create function public.glasses_budget(p_kind text,p_subject bytea) returns integer
language plpgsql security definer set search_path='' as $$
declare cap integer; used integer; moment timestamptz:=clock_timestamp();
begin
  cap:=case p_kind when 'start-source' then 5 when 'start-global' then 60
    when 'account-source' then 100 when 'account-global' then 300 when 'account-owner' then 60
    when 'poll-source' then 300 when 'poll-global' then 3000 when 'pairing' then 60
    when 'exchange-source' then 30 when 'exchange-global' then 100
    when 'read-source' then 300 when 'read-global' then 3000 when 'device' then 120 else null end;
  if cap is null or p_subject is null or octet_length(p_subject)<>32 then
    raise exception using errcode='22023',message='Invalid glasses budget'; end if;
  insert into private.connect_budgets(kind,subject,window_start,hits)
    values ('glasses-'||p_kind,p_subject,date_trunc('minute',moment),1)
    on conflict(kind,subject,window_start) do update set hits=least(private.connect_budgets.hits+1,cap+1)
    returning hits into used;
  delete from private.glasses_pairings where id in (
    select id from private.glasses_pairings where expires_at<moment-interval '24 hours'
      order by expires_at,id limit 100 for update skip locked);
  delete from private.connect_budgets where ctid in (
    select ctid from private.connect_budgets where window_start<moment-interval '2 minutes'
      order by window_start limit 500 for update skip locked);
  return case when used>cap then greatest(1,ceil(extract(epoch from
    date_trunc('minute',moment)+interval '1 minute'-moment))::integer) else 0 end;
end;
$$;
create function public.glasses_pair(p_action text,p_id uuid default null,p_code bytea default null,
  p_proof bytea default null,p_credential bytea default null,p_name text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r private.glasses_pairings; d private.glasses_connections; moment timestamptz;
begin
  if p_action='start' then
    if p_id is not null or p_credential is not null or p_code is null or octet_length(p_code)<>32
      or p_proof is null or octet_length(p_proof)<>32 or p_name is null or length(btrim(p_name)) not between 1 and 200 then
      raise exception using errcode='22023',message='Invalid glasses request'; end if;
    moment:=clock_timestamp();
    insert into private.glasses_pairings(code_hash,proof_hash,name,created_at,expires_at)
      values(p_code,p_proof,p_name,moment,moment+interval '10 minutes') returning * into r;
    return jsonb_build_object('id',r.id,'expiresAt',r.expires_at,'pollAfterMs',2000);
  end if;
  if p_action is null or p_action not in ('poll','exchange','cancel') or p_id is null
    or p_proof is null or octet_length(p_proof)<>32 or p_code is not null or p_name is not null
    or (p_action='exchange' and (p_credential is null or octet_length(p_credential)<>32))
    or (p_action<>'exchange' and p_credential is not null) then
    raise exception using errcode='22023',message='Invalid glasses request'; end if;
  select * into r from private.glasses_pairings where id=p_id for update;
  if not found or r.proof_hash is distinct from p_proof or r.exchanged_at is not null or r.cancelled_at is not null then
    raise exception using errcode='P0002',message='Glasses request unavailable'; end if;
  if r.connection_id is not null then
    select * into d from private.glasses_connections where id=r.connection_id for update;
    if not found or d.revoked_at is not null then
      raise exception using errcode='P0002',message='Glasses request unavailable'; end if;
    perform private.connect_actor(d.owner_id);
  end if;
  if p_action='cancel' then
    update private.glasses_pairings set cancelled_at=clock_timestamp(),code_hash=null,proof_hash=null where id=r.id;
    if d.id is not null then update private.glasses_connections set revoked_at=clock_timestamp(),credential_hash=null where id=d.id; end if;
    return jsonb_build_object('status','cancelled');
  end if;
  if r.expires_at<=clock_timestamp() then raise exception using errcode='P0410',message='Glasses request expired'; end if;
  if p_action='poll' then
    return jsonb_build_object('status',case when r.connection_id is null then 'pending' else 'approved' end,
      'expiresAt',r.expires_at,'pollAfterMs',2000);
  end if;
  if d.id is null then raise exception using errcode='40001',message='Approval required'; end if;
  update private.glasses_connections set credential_hash=p_credential,last_seen_at=clock_timestamp() where id=d.id returning * into d;
  update private.glasses_pairings set exchanged_at=clock_timestamp(),code_hash=null,proof_hash=null where id=r.id;
  return private.glasses_metadata(d);
end;
$$;
create function public.glasses_account(p_owner uuid,p_action text,p_id uuid default null,
  p_code bytea default null,p_name text default null,p_cursor uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r private.glasses_pairings; d private.glasses_connections; items jsonb; last_id uuid; more boolean;
begin
  perform private.connect_actor(p_owner);
  if p_action in ('lookup','approve','request') then
    if p_action='request' then
      select * into r from private.glasses_pairings where id=p_id for update;
      if not found or r.owner_id is distinct from p_owner then
        raise exception using errcode='P0002',message='Glasses request unavailable'; end if;
    else
      select * into r from private.glasses_pairings where code_hash=p_code for update;
      if not found or r.cancelled_at is not null or r.exchanged_at is not null or r.expires_at<=clock_timestamp()
        or (r.owner_id is not null and r.owner_id<>p_owner) then
        raise exception using errcode='P0002',message='Glasses request unavailable'; end if;
    end if;
    if p_action='lookup' then return jsonb_build_object('id',r.id,'name',r.name,'expiresAt',r.expires_at); end if;
    if p_action='approve' then
      if p_id is null or p_id<>r.id or r.owner_id is not null then
        raise exception using errcode='40001',message='Glasses request changed'; end if;
      if (select count(*) from private.glasses_connections where owner_id=p_owner and revoked_at is null)>=20 then
        raise exception using errcode='P0429',message='Connection limit'; end if;
      -- Serialize per-account admission without changing account data.
      perform pg_advisory_xact_lock(hashtextextended('glasses:'||p_owner::text,0));
      if (select count(*) from private.glasses_connections where owner_id=p_owner and revoked_at is null)>=20 then
        raise exception using errcode='P0429',message='Connection limit'; end if;
      if r.expires_at<=clock_timestamp() then raise exception using errcode='P0410',message='Glasses request expired'; end if;
      perform private.connect_actor(p_owner);
      insert into private.glasses_connections(owner_id,name) values(p_owner,r.name) returning * into d;
      update private.glasses_pairings set owner_id=p_owner,connection_id=d.id where id=r.id;
    else
      select * into d from private.glasses_connections where id=r.connection_id and owner_id=p_owner for update;
      if not found then raise exception using errcode='P0002',message='Glasses request unavailable'; end if;
    end if;
    return private.glasses_metadata(d);
  elsif p_action='devices' then
    select coalesce(jsonb_agg(private.glasses_metadata(q) order by q.id),'[]'::jsonb) into items from (
      select * from private.glasses_connections where owner_id=p_owner and (p_cursor is null or id>p_cursor)
        order by id limit 100) q;
    if jsonb_array_length(items)>0 then last_id:=(items->-1->>'id')::uuid; end if;
    select exists(select 1 from private.glasses_connections where owner_id=p_owner and id>last_id) into more;
    return jsonb_build_object('items',items,'nextCursor',case when more then last_id else null end);
  elsif p_action in ('rename','revoke') then
    if p_action='rename' and (p_name is null or length(btrim(p_name)) not between 1 and 200) then
      raise exception using errcode='22023',message='Invalid name'; end if;
    update private.glasses_connections set name=case when p_action='rename' then p_name else name end,
      revoked_at=case when p_action='revoke' then coalesce(revoked_at,clock_timestamp()) else revoked_at end,
      credential_hash=case when p_action='revoke' then null else credential_hash end
      where id=p_id and owner_id=p_owner returning * into d;
    if not found then raise exception using errcode='P0002',message='Glasses unavailable'; end if;
    return private.glasses_metadata(d);
  end if;
  raise exception using errcode='22023',message='Invalid glasses action';
end;
$$;
create function public.glasses_subject(p_hash bytea) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  select id into result from private.glasses_connections where credential_hash=p_hash and revoked_at is null;
  if not found then raise exception using errcode='28000',message='Glasses authorization required'; end if;
  return result;
end;
$$;
create function public.glasses_read(p_hash bytea,p_action text,p_id uuid default null,
  p_cursor uuid default null,p_folder uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare d private.glasses_connections; items jsonb; last_id uuid; more boolean;
begin
  select * into d from private.glasses_connections where credential_hash=p_hash for update;
  if not found or d.revoked_at is not null or p_hash is null then
    raise exception using errcode='28000',message='Glasses authorization required'; end if;
  perform private.connect_actor(d.owner_id);
  update private.glasses_connections set last_seen_at=clock_timestamp() where id=d.id returning * into d;
  if p_action='disconnect' then
    update private.glasses_connections set credential_hash=null,revoked_at=clock_timestamp() where id=d.id returning * into d;
    return private.glasses_metadata(d);
  elsif p_action='me' then return private.glasses_metadata(d);
  elsif p_action='text' then return private.connect_script(d.owner_id,p_id);
  elsif p_action='folders' then
    select coalesce(jsonb_agg(to_jsonb(q) order by q.id),'[]'::jsonb) into items from (
      select id,owner_id,name,created_at,updated_at from public.folders
        where owner_id=d.owner_id and (p_cursor is null or id>p_cursor) order by id limit 100) q;
    if jsonb_array_length(items)>0 then last_id:=(items->-1->>'id')::uuid; end if;
    select exists(select 1 from public.folders where owner_id=d.owner_id and id>last_id) into more;
  elsif p_action='texts' then
    if p_folder is not null and not exists(select 1 from public.folders where id=p_folder and owner_id=d.owner_id) then
      raise exception using errcode='P0002',message='Folder unavailable'; end if;
    select coalesce(jsonb_agg(to_jsonb(q) order by q.id),'[]'::jsonb) into items from (
      select id,owner_id,folder_id,title,text_type,default_mode,description,favourite,version,updated_at from public.scripts
        where owner_id=d.owner_id and folder_id is not distinct from p_folder
          and (p_cursor is null or id>p_cursor) order by id limit 100) q;
    if jsonb_array_length(items)>0 then last_id:=(items->-1->>'id')::uuid; end if;
    select exists(select 1 from public.scripts where owner_id=d.owner_id
      and folder_id is not distinct from p_folder and id>last_id) into more;
  else raise exception using errcode='22023',message='Invalid glasses action';
  end if;
  return jsonb_build_object('items',items,'nextCursor',case when more then last_id else null end);
end;
$$;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure signature,n.nspname='public' exposed from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.proname like 'glasses_%' loop
    execute format('revoke all on function %s from public,anon,authenticated,service_role',f.signature);
    if f.exposed then execute format('grant execute on function %s to service_role',f.signature); end if;
  end loop;
end;
$$;
