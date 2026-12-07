alter table private.pairing_requests add column requested_name text not null default 'Oculyr device'
  check (length(btrim(requested_name)) between 1 and 200);

create table private.connect_budgets (
  kind text not null,
  subject bytea not null check (octet_length(subject) = 32),
  window_start timestamptz not null,
  hits integer not null check (hits > 0),
  primary key (kind, subject, window_start)
);
create index connect_budget_expiry on private.connect_budgets(window_start);
alter table private.connect_budgets enable row level security;
revoke all on private.connect_budgets from public, anon, authenticated;

-- Called in a separate HTTP->RPC transaction BEFORE the operation. Denials commit too.
create function public.connect_budget(p_kind text, p_subject bytea) returns integer
language plpgsql security definer set search_path = '' as $$
declare cap integer; used integer; moment timestamptz := clock_timestamp();
begin
  cap := case p_kind
    when 'start-source' then 5 when 'start-global' then 60
    when 'account-source' then 100 when 'account-global' then 100 when 'account-owner' then 10
    when 'poll-source' then 300 when 'poll-global' then 3000 when 'pairing' then 30
    when 'exchange-source' then 30 when 'exchange-global' then 100
    when 'device-source' then 300 when 'device-global' then 3000 when 'device' then 60
    when 'write-global' then 300 when 'device-write' then 10 else null end;
  if cap is null or p_subject is null or octet_length(p_subject) <> 32 then
    raise exception using errcode = '22023', message = 'Invalid budget';
  end if;
  insert into private.connect_budgets(kind,subject,window_start,hits)
    values (p_kind,p_subject,date_trunc('minute',moment),1)
    on conflict (kind,subject,window_start) do update
      set hits = least(private.connect_budgets.hits + 1, cap + 1)
    returning hits into used;
  delete from private.connect_budgets where ctid in (
    select ctid from private.connect_budgets where window_start < moment - interval '2 minutes'
      order by window_start limit 500 for update skip locked);
  delete from private.pairing_requests where id in (
    select id from private.pairing_requests where expires_at < moment - interval '24 hours'
      order by expires_at limit 50 for update skip locked);
  return case when used > cap then greatest(1,ceil(extract(epoch from
    date_trunc('minute',moment) + interval '1 minute' - moment))::integer) else 0 end;
end;
$$;

create function private.connect_actor(p_owner uuid) returns void
language plpgsql stable set search_path = '' as $$
begin
  if p_owner is null or not exists (
    select 1 from auth.users where id = p_owner and email_confirmed_at is not null
      and not coalesce(is_anonymous,false)
  ) then raise exception using errcode = '42501', message = 'Verified account required'; end if;
end;
$$;

create function private.connect_device_json(d public.devices) returns jsonb
language sql volatile set search_path = '' as $$
  select jsonb_build_object('id',d.id,'owner_id',d.owner_id,'name',d.name,
    'created_at',d.created_at,'last_seen_at',d.last_seen_at,'revoked_at',d.revoked_at,
    'state',case when d.revoked_at is not null then 'revoked'
      when exists (select 1 from private.device_credentials c where c.device_id = d.id) then 'paired'
      when exists (select 1 from private.pairing_requests p where p.device_id = d.id
        and p.exchanged_at is null and p.expires_at > clock_timestamp()) then 'pending'
      else 'expired' end);
$$;

create function public.connect_create_pairing(p_code bytea,p_proof bytea,p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r private.pairing_requests; moment timestamptz := clock_timestamp();
begin
  if p_code is null or p_proof is null or octet_length(p_code) <> 32 or octet_length(p_proof) <> 32
      or p_name is null or length(btrim(p_name)) not between 1 and 200 then
    raise exception using errcode = '22023', message = 'Invalid pairing';
  end if;
  insert into private.pairing_requests(code_hash,proof_hash,requested_name,created_at,expires_at)
    values (p_code,p_proof,p_name,moment,moment + interval '10 minutes') returning * into r;
  return jsonb_build_object('id',r.id,'expiresAt',r.expires_at,'pollAfterMs',2000);
end;
$$;

create function public.connect_poll_pairing(p_id uuid,p_proof bytea) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r private.pairing_requests;
begin
  select * into r from private.pairing_requests where id = p_id and proof_hash = p_proof for share;
  if not found then raise exception using errcode = 'P0002', message = 'Pairing unavailable'; end if;
  if r.exchanged_at is not null then raise exception using errcode = '40001', message = 'Pairing consumed'; end if;
  if r.expires_at <= clock_timestamp() then raise exception using errcode = 'P0410', message = 'Pairing expired'; end if;
  if r.device_id is not null and exists (select 1 from public.devices where id=r.device_id and revoked_at is not null)
    then raise exception using errcode = 'P0002', message = 'Pairing unavailable'; end if;
  return jsonb_build_object('status',case when r.approved_at is null then 'pending' else 'approved' end,
    'expiresAt',r.expires_at,'pollAfterMs',2000);
end;
$$;

create function public.connect_account(p_owner uuid,p_action text,p_id uuid default null,
  p_code bytea default null,p_name text default null,p_cursor uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r private.pairing_requests; d public.devices; page jsonb; last_id uuid; more boolean;
begin
  perform private.connect_actor(p_owner);
  if p_action in ('lookup','approve') then
    select * into r from private.pairing_requests where code_hash = p_code for update;
    if not found or r.expires_at <= clock_timestamp() or r.exchanged_at is not null
        or (r.approved_owner_id is not null and r.approved_owner_id <> p_owner) then
      raise exception using errcode = 'P0002', message = 'Pairing unavailable';
    end if;
    if p_action = 'lookup' then
      return jsonb_build_object('id',r.id,'name',r.requested_name,'expiresAt',r.expires_at);
    end if;
    if r.id <> p_id or p_id is null or r.approved_at is not null then
      raise exception using errcode = '40001', message = 'Pairing cannot be approved';
    end if;
    insert into public.devices(owner_id,name) values (p_owner,r.requested_name) returning * into d;
    update private.pairing_requests set approved_owner_id=p_owner,device_id=d.id,approved_at=clock_timestamp()
      where id=r.id;
    return private.connect_device_json(d);
  elsif p_action = 'devices' then
    select coalesce(jsonb_agg(private.connect_device_json(q::public.devices) order by q.id),'[]'::jsonb)
      into page from (select * from public.devices where owner_id=p_owner
        and (p_cursor is null or id > p_cursor) order by id limit 100) q;
    if jsonb_array_length(page) > 0 then last_id := (page->-1->>'id')::uuid; end if;
    select exists(select 1 from public.devices where owner_id=p_owner and id > last_id) into more;
    return jsonb_build_object('items',page,'nextCursor',case when more then last_id else null end);
  elsif p_action in ('rename','revoke') then
    if p_action='rename' and (p_name is null or length(btrim(p_name)) not between 1 and 200) then
      raise exception using errcode = '22023', message = 'Invalid name';
    end if;
    update public.devices set
      name=case when p_action='rename' then p_name else name end,
      revoked_at=case when p_action='revoke' then coalesce(revoked_at,clock_timestamp()) else revoked_at end
      where id=p_id and owner_id=p_owner returning * into d;
    if not found then raise exception using errcode = 'P0002', message = 'Device unavailable'; end if;
    return private.connect_device_json(d);
  end if;
  raise exception using errcode = '22023', message = 'Invalid operation';
end;
$$;

create function public.connect_exchange(p_id uuid,p_proof bytea,p_new_hash bytea) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r private.pairing_requests; d public.devices;
begin
  if p_new_hash is null or octet_length(p_new_hash) <> 32 then
    raise exception using errcode = '22023', message = 'Invalid credential digest';
  end if;
  select * into r from private.pairing_requests where id=p_id and proof_hash=p_proof for update;
  if not found then raise exception using errcode = 'P0002', message = 'Pairing unavailable'; end if;
  if r.exchanged_at is not null then raise exception using errcode = '40001', message = 'Pairing consumed'; end if;
  if r.expires_at <= clock_timestamp() then raise exception using errcode = 'P0410', message = 'Pairing expired'; end if;
  if r.approved_at is null then raise exception using errcode = '40001', message = 'Approval required'; end if;
  select * into d from public.devices where id=r.device_id and owner_id=r.approved_owner_id for update;
  if not found or d.revoked_at is not null then
    raise exception using errcode = 'P0002', message = 'Device unavailable';
  end if;
  -- Recheck the clock after waiting for either lock.
  if r.expires_at <= clock_timestamp() then raise exception using errcode = 'P0410', message = 'Pairing expired'; end if;
  insert into private.device_credentials(device_id,owner_id,credential_hash) values (d.id,d.owner_id,p_new_hash);
  update private.pairing_requests set exchanged_at=clock_timestamp() where id=r.id;
  update public.devices set last_seen_at=clock_timestamp() where id=d.id returning * into d;
  return private.connect_device_json(d);
end;
$$;

create function private.connect_authorize(p_hash bytea) returns public.devices
language plpgsql set search_path = '' as $$
declare d public.devices;
begin
  if p_hash is null or octet_length(p_hash) <> 32 then
    raise exception using errcode = '28000', message = 'Device authorization required';
  end if;
  select device.* into d from public.devices device join private.device_credentials c on c.device_id=device.id
    where c.credential_hash=p_hash for update of device;
  if not found or d.revoked_at is not null or not exists (
    select 1 from private.device_credentials where device_id=d.id and owner_id=d.owner_id and credential_hash=p_hash
  ) then raise exception using errcode = '28000', message = 'Device authorization required'; end if;
  update public.devices set last_seen_at=clock_timestamp() where id=d.id returning * into d;
  return d;
end;
$$;

-- This lookup supplies a quota subject, not authority for later data access.
-- Each content operation rechecks the credential under its own device row lock.
create function public.connect_subject(p_hash bytea) returns uuid
language plpgsql security definer set search_path = '' as $$
declare result uuid;
begin
  select d.id into result from private.device_credentials c join public.devices d on d.id=c.device_id
    where c.credential_hash=p_hash and d.revoked_at is null;
  if not found then raise exception using errcode='28000',message='Device authorization required'; end if;
  return result;
end;
$$;

create function private.connect_script(p_owner uuid,p_id uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare s public.scripts; result jsonb;
begin
  select * into s from public.scripts where id=p_id and owner_id=p_owner for share;
  if not found then raise exception using errcode = 'P0002', message = 'Script unavailable'; end if;
  select jsonb_build_object('script',to_jsonb(s),'cues',coalesce(jsonb_agg(to_jsonb(l) order by l.position)
    filter (where l.id is not null),'[]'::jsonb)) into result
    from public.script_lines l where l.script_id=s.id and l.owner_id=p_owner;
  if octet_length(result::text) > 4194304 then
    raise exception using errcode = '54000', message = 'Document too large';
  end if;
  return result;
end;
$$;

create function public.connect_device_request(p_hash bytea,p_action text,p_id uuid default null,
  p_cursor uuid default null,p_new_hash bytea default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d public.devices;
  page jsonb; last_id uuid; more boolean;
begin
  d := private.connect_authorize(p_hash);
  if p_action='me' then return private.connect_device_json(d);
  elsif p_action='rotate' then
    if p_new_hash is null or octet_length(p_new_hash) <> 32 or p_new_hash=p_hash then
      raise exception using errcode = '22023', message = 'Invalid credential digest';
    end if;
    update private.device_credentials set credential_hash=p_new_hash,created_at=clock_timestamp()
      where device_id=d.id and credential_hash=p_hash;
    return private.connect_device_json(d);
  elsif p_action='script' then return private.connect_script(d.owner_id,p_id);
  elsif p_action='scripts' then
      select coalesce(jsonb_agg(to_jsonb(q) order by q.id),'[]'::jsonb) into page from (
        select id,owner_id,title,text_type,default_mode,description,favourite,version,updated_at
          from public.scripts where owner_id=d.owner_id and (p_cursor is null or id>p_cursor) order by id limit 100
      ) q;
      if jsonb_array_length(page)>0 then last_id := (page->-1->>'id')::uuid; end if;
      select exists(select 1 from public.scripts where owner_id=d.owner_id and id>last_id) into more;
    return jsonb_build_object('items',page,'nextCursor',case when more then last_id else null end);
  else raise exception using errcode='22023',message='Invalid operation';
  end if;
end;
$$;

-- The default-write wrapper owns a separate strict patch contract, never script content.
create function public.connect_save_defaults(p_hash bytea,p_id uuid,p_version bigint,p_mode text,p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.devices; s public.scripts; c public.scripts; allowed text[];
begin
  d := private.connect_authorize(p_hash);
  if p_mode not in ('bpm','time','manual') or p_mode is null then
    raise exception using errcode='22023',message='Invalid mode';
  end if;
  allowed := case p_mode when 'bpm' then array['bpm','beats_per_cue','bpm_countdown_beats','bpm_start_offset_ms']
    when 'time' then array['time_duration_ms','time_countdown_ms','time_start_offset_ms']
    else array['manual_countdown_ms','manual_start_cue_index'] end;
  perform private.assert_patch(p_patch,array[]::text[],allowed,array[]::text[],array[]::text[]);
  if not (p_patch ?& allowed) then raise exception using errcode='22023',message='Incomplete preset'; end if;
  select * into s from public.scripts where id=p_id and owner_id=d.owner_id for update;
  if not found then raise exception using errcode='P0002',message='Script unavailable'; end if;
  if p_version is null or s.version<>p_version then raise exception using errcode='40001',message='Stale version'; end if;
  if (s.text_type='song' and p_mode='time') or (s.text_type='speech' and p_mode='bpm') then
    raise exception using errcode='22023',message='Unavailable mode';
  end if;
  c := jsonb_populate_record(s,p_patch);
  update public.scripts set default_mode=p_mode,
    bpm=c.bpm,beats_per_cue=c.beats_per_cue,bpm_countdown_beats=c.bpm_countdown_beats,
    bpm_start_offset_ms=c.bpm_start_offset_ms,time_duration_ms=c.time_duration_ms,
    time_countdown_ms=c.time_countdown_ms,time_start_offset_ms=c.time_start_offset_ms,
    manual_countdown_ms=c.manual_countdown_ms,manual_start_cue_index=c.manual_start_cue_index
    where id=s.id returning * into s;
  perform private.validate_script_timing(s);
  return private.connect_script(d.owner_id,p_id);
end;
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as signature,n.nspname from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','private') and p.proname like 'connect_%' loop
    execute format('revoke all on function %s from public, anon, authenticated',f.signature);
    if f.nspname='public' then execute format('grant execute on function %s to service_role',f.signature); end if;
  end loop;
end;
$$;
