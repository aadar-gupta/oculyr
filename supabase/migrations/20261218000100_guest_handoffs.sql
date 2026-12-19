-- Local/source migration only. Hosted installation/activation requires approval.
create extension if not exists pg_cron;

alter table private.session_handoffs
  add column attachment_kind text check (attachment_kind in ('account','guest')),
  add column guest_sender_hash bytea check (octet_length(guest_sender_hash)=32);
update private.session_handoffs set attachment_kind='account' where owner_id is not null;
alter table private.session_handoffs drop constraint session_handoffs_check2;
alter table private.session_handoffs add constraint handoff_sender_invariant check ((
  (attachment_kind is null and owner_id is null and guest_sender_hash is null and state<>'ready')
  or (attachment_kind='account' and owner_id is not null and guest_sender_hash is null and state<>'waiting')
  or (attachment_kind='guest' and owner_id is null and guest_sender_hash is not null and state<>'waiting')
) is true);
create index handoff_guest_retention on private.session_handoffs(created_at) where attachment_kind='guest';

create function private.handoff_sender_invariant() returns trigger
language plpgsql set search_path='' as $$
begin
  if tg_op='UPDATE' and old.attachment_kind is not null and (
    new.attachment_kind is distinct from old.attachment_kind or new.owner_id is distinct from old.owner_id
    or new.guest_sender_hash is distinct from old.guest_sender_hash
  ) then raise exception using errcode='42501',message='Handoff sender is immutable'; end if;
  -- Preserve the existing account RPC, which establishes owner only on attachment.
  if new.attachment_kind is null and new.owner_id is not null and new.state='ready' then
    new.attachment_kind := 'account';
  end if;
  return new;
end;
$$;
create trigger handoff_sender before insert or update on private.session_handoffs
  for each row execute function private.handoff_sender_invariant();

create function private.cleanup_handoffs() returns jsonb
language plpgsql security definer set search_path='' as $$
declare moment timestamptz:=clock_timestamp(); expired integer; removed integer;
begin
  update private.session_handoffs set state='expired',snapshot=null,code_hash=null,proof_hash=null
    where id in (select id from private.session_handoffs
      where expires_at<=moment and state in ('waiting','ready')
      order by expires_at,id limit 500 for update skip locked);
  get diagnostics expired=row_count;
  -- Delete well before the seven-day outer policy, independently of new traffic.
  delete from private.session_handoffs where id in (
    select id from private.session_handoffs where expires_at<=moment and
      ((attachment_kind='guest' and created_at<=moment-interval '24 hours')
        or (attachment_kind is distinct from 'guest' and expires_at<moment-interval '24 hours'))
      order by created_at,id limit 500 for update skip locked);
  get diagnostics removed=row_count;
  delete from cron.job_run_details where runid in (
    select d.runid from cron.job_run_details d join cron.job j on j.jobid=d.jobid
      where j.jobname='oculyr-handoff-cleanup-v1' and d.end_time<moment-interval '24 hours'
      order by d.runid limit 1000);
  return jsonb_build_object('expired',expired,'removed',removed);
end;
$$;
revoke all on function private.cleanup_handoffs() from public,anon,authenticated,service_role;
select cron.schedule('oculyr-handoff-cleanup-v1','10 seconds','select private.cleanup_handoffs();');

create function public.guest_retention_ready() returns boolean
language plpgsql security definer set search_path='' as $$
declare j cron.job; r cron.job_run_details; moment timestamptz;
begin
  select * into j from cron.job where jobname='oculyr-handoff-cleanup-v1'
    and active and schedule='10 seconds' and command='select private.cleanup_handoffs();'
    and database=current_database() and username=current_user;
  if not found then return false; end if;
  select * into r from cron.job_run_details where jobid=j.jobid and end_time is not null order by runid desc limit 1;
  moment:=clock_timestamp();
  if not found or r.status is distinct from 'succeeded' or r.command is distinct from j.command or r.database is distinct from j.database
    or r.username is distinct from j.username or r.start_time is null or not isfinite(r.start_time) or not isfinite(r.end_time)
    or r.start_time>r.end_time or r.end_time>moment
    or r.end_time<moment-interval '30 seconds' then return false; end if;
  -- pg_cron 1.6.4 inserts STARTING/CONNECTING/SENDING before assigning start_time.
  -- These phases are healthy only while a prior genuine success remains fresh.
  if exists(select 1 from cron.job_run_details u where u.jobid=j.jobid and u.end_time is null and (
      u.command is distinct from j.command or u.database is distinct from j.database or u.username is distinct from j.username
      or (u.start_time is null and (not coalesce(u.status in ('starting','connecting','sending'),false) or u.runid<=r.runid))
      or (u.start_time is not null and (not coalesce(u.status in ('starting','connecting','sending','running'),false)
        or u.start_time>clock_timestamp() or u.start_time<clock_timestamp()-interval '30 seconds'))
    )) then return false; end if;
  return not exists(select 1 from private.session_handoffs where
    (attachment_kind='guest' and created_at<=moment-interval '6 days')
    or (snapshot is not null and expires_at<=moment-interval '1 minute'));
end;
$$;

create function public.guest_handoff_budget(p_kind text,p_subject bytea) returns integer
language plpgsql security definer set search_path='' as $$
declare cap integer; used integer; moment timestamptz:=clock_timestamp();
begin
  cap:=case p_kind when 'lookup-source' then 30 when 'lookup-global' then 100
    when 'attach-source' then 10 when 'attach-global' then 60
    when 'manage-source' then 120 when 'manage-global' then 600 when 'request' then 30 else null end;
  if cap is null or p_subject is null or octet_length(p_subject)<>32 then
    raise exception using errcode='22023',message='Invalid budget'; end if;
  insert into private.connect_budgets(kind,subject,window_start,hits)
    values ('guest-'||p_kind,p_subject,date_trunc('minute',moment),1)
    on conflict (kind,subject,window_start) do update
      set hits=least(private.connect_budgets.hits+1,cap+1) returning hits into used;
  delete from private.connect_budgets where ctid in (
    select ctid from private.connect_budgets where window_start<moment-interval '2 minutes'
      order by window_start limit 500 for update skip locked);
  return case when used>cap then greatest(1,ceil(extract(epoch from
    date_trunc('minute',moment)+interval '1 minute'-moment))::integer) else 0 end;
end;
$$;

create function private.guest_object(p_value jsonb,p_keys text[]) returns boolean
language sql immutable set search_path='' as $$
  select case when jsonb_typeof(p_value)='object' then
    p_value ?& p_keys and (select count(*) from jsonb_object_keys(p_value))=cardinality(p_keys)
    else false end;
$$;
create function private.guest_number(p_value jsonb,p_min numeric,p_max numeric,p_integer boolean default false)
returns numeric language plpgsql immutable set search_path='' as $$
declare n numeric;
begin
  if jsonb_typeof(p_value) is distinct from 'number' then
    raise exception using errcode='22023',message='Invalid guest text'; end if;
  n:=(p_value#>>'{}')::numeric;
  if n<p_min or n>p_max or (p_integer and n<>trunc(n)) then
    raise exception using errcode='22023',message='Invalid guest text'; end if;
  return n;
end;
$$;
create function private.guest_snapshot(p_id uuid,p_value jsonb) returns jsonb
language plpgsql volatile set search_path='' as $$
declare b jsonb; t jsonb; m jsonb; c jsonb; lines jsonb; script jsonb; result jsonb;
  n integer:=0; moment timestamptz:=clock_timestamp(); maxn numeric:=9007199254740991;
begin
  if not private.guest_object(p_value,array['title','description','textType','defaultMode','presets','cues'])
    or jsonb_typeof(p_value->'title') is distinct from 'string'
    or char_length(p_value->>'title') not between 1 and 200
    or length(btrim(p_value->>'title',E' \t\n\r\f'||chr(11)||
      U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'))=0
    or jsonb_typeof(p_value->'description') is distinct from 'string' or length(p_value->>'description')>4000
    or not coalesce((p_value->>'textType'='song' and p_value->>'defaultMode' in ('bpm','manual'))
      or (p_value->>'textType'='speech' and p_value->>'defaultMode' in ('manual','time')),false)
    or not private.guest_object(p_value->'presets',array['bpm','time','manual'])
    or jsonb_typeof(p_value->'cues') is distinct from 'array' then
    raise exception using errcode='22023',message='Invalid guest text'; end if;
  b:=p_value->'presets'->'bpm'; t:=p_value->'presets'->'time'; m:=p_value->'presets'->'manual';
  if not private.guest_object(b,array['bpm','beatsPerCue','countdownBeats','startOffsetMs'])
    or not private.guest_object(t,array['durationMs','countdownMs','startOffsetMs'])
    or not private.guest_object(m,array['countdownMs','startCueIndex'])
    or jsonb_array_length(p_value->'cues') not between 1 and 5000 then
    raise exception using errcode='22023',message='Invalid guest text'; end if;
  if private.guest_number(b->'beatsPerCue',0,maxn)<=0 then
    raise exception using errcode='22023',message='Invalid guest text'; end if;
  script:=jsonb_build_object(
    'id',p_id,'owner_id',p_id,'folder_id',null,'title',p_value->'title','description',p_value->'description',
    'text_type',p_value->'textType','default_mode',p_value->'defaultMode',
    'bpm',private.guest_number(b->'bpm',1,300,true),
    'beats_per_cue',private.guest_number(b->'beatsPerCue',0,maxn),
    'bpm_countdown_beats',private.guest_number(b->'countdownBeats',0,maxn),
    'bpm_start_offset_ms',private.guest_number(b->'startOffsetMs',0,maxn),
    'time_duration_ms',private.guest_number(t->'durationMs',1000,600000),
    'time_countdown_ms',private.guest_number(t->'countdownMs',0,maxn),
    'time_start_offset_ms',private.guest_number(t->'startOffsetMs',0,maxn),
    'manual_countdown_ms',private.guest_number(m->'countdownMs',0,maxn),
    'manual_start_cue_index',private.guest_number(m->'startCueIndex',0,maxn,true),
    'layout','current-next','text_size','large','alignment','center','text_colour','pure-light',
    'show_progress',true,'show_cue_counter',true,'show_timing',false,
    'favourite',false,'last_performed_at',null,'created_at',moment,'updated_at',moment,'version',1);
  for c in select value from jsonb_array_elements(p_value->'cues') loop
    if not private.guest_object(c,array['id','position','text','beatOverride','durationOverrideMs'])
      or jsonb_typeof(c->'id') is distinct from 'string'
      or (c->>'id')!~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or jsonb_typeof(c->'text') is distinct from 'string' or char_length(c->>'text')>80
      or private.guest_number(c->'position',0,4999,true)<>n then
      raise exception using errcode='22023',message='Invalid guest text'; end if;
    if c->'beatOverride'<>'null'::jsonb and private.guest_number(c->'beatOverride',0,maxn)<=0 then
      raise exception using errcode='22023',message='Invalid guest text'; end if;
    if c->'durationOverrideMs'<>'null'::jsonb then perform private.guest_number(c->'durationOverrideMs',1000,600000); end if;
    n:=n+1;
  end loop;
  if (select count(distinct (value->>'id')::uuid) from jsonb_array_elements(p_value->'cues'))<>n then
    raise exception using errcode='22023',message='Invalid guest text'; end if;
  select jsonb_agg(jsonb_build_object('id',(value->>'id')::uuid,'owner_id',p_id,'script_id',p_id,
    'position',ordinality-1,'text',value->'text','beat_override',value->'beatOverride',
    'duration_override_ms',value->'durationOverrideMs') order by ordinality) into lines
    from jsonb_array_elements(p_value->'cues') with ordinality;
  result:=jsonb_build_object('requestId',p_id,'script',script,'cues',lines);
  if octet_length(result::text)>4194304 then
    raise exception using errcode='54000',message='Document too large'; end if;
  return result;
end;
$$;

create function public.guest_handoff(p_action text,p_id uuid default null,p_code bytea default null,
  p_sender bytea default null,p_text jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r private.session_handoffs; payload jsonb;
begin
  if p_action='lookup' then
    if p_id is not null or p_sender is not null or p_text is not null or p_code is null or octet_length(p_code)<>32 then
      raise exception using errcode='22023',message='Invalid guest request'; end if;
    select * into r from private.session_handoffs where code_hash=p_code for update;
    if not found or r.state<>'waiting' or r.expires_at<=clock_timestamp() then
      raise exception using errcode='P0002',message='Handoff unavailable'; end if;
    if not public.guest_retention_ready() then
      raise exception using errcode='55000',message='Guest service unavailable'; end if;
    return jsonb_build_object('id',r.id,'expiresAt',r.expires_at);
  elsif p_action='attach' then
    if p_id is null or p_code is null or octet_length(p_code)<>32 or p_sender is null or octet_length(p_sender)<>32 then
      raise exception using errcode='22023',message='Invalid guest request'; end if;
    select * into r from private.session_handoffs where id=p_id and code_hash=p_code for update;
    if not found or r.state<>'waiting' or r.expires_at<=clock_timestamp() then
      raise exception using errcode='P0002',message='Handoff unavailable'; end if;
    if not public.guest_retention_ready() then
      raise exception using errcode='55000',message='Guest service unavailable'; end if;
    payload:=private.guest_snapshot(r.id,p_text);
    if r.expires_at<=clock_timestamp() then raise exception using errcode='P0410',message='Handoff expired'; end if;
    if not public.guest_retention_ready() then
      raise exception using errcode='55000',message='Guest service unavailable'; end if;
    update private.session_handoffs set state='ready',attachment_kind='guest',guest_sender_hash=p_sender,snapshot=payload where id=r.id;
    return jsonb_build_object('id',r.id,'expiresAt',r.expires_at,'state','ready');
  elsif p_action in ('status','cancel') then
    if p_id is null or p_sender is null or octet_length(p_sender)<>32 or p_code is not null or p_text is not null then
      raise exception using errcode='22023',message='Invalid guest request'; end if;
    -- Lock by locator first, then authenticate the winning attachment after waiting.
    select * into r from private.session_handoffs where id=p_id for update;
    if not found or r.attachment_kind is distinct from 'guest' or r.owner_id is not null
      or r.guest_sender_hash is distinct from p_sender then
      raise exception using errcode='P0002',message='Handoff unavailable'; end if;
    if r.state='ready' and (r.expires_at<=clock_timestamp() or p_action='cancel') then
      r.state:=case when r.expires_at<=clock_timestamp() then 'expired' else 'cancelled' end;
      update private.session_handoffs set state=r.state,snapshot=null,code_hash=null,proof_hash=null where id=r.id;
    end if;
    return jsonb_build_object('id',r.id,'expiresAt',r.expires_at,'state',r.state);
  end if;
  raise exception using errcode='22023',message='Invalid guest request';
end;
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure signature,n.nspname='public' is_public from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where (n.nspname='public' and p.proname in ('guest_retention_ready','guest_handoff_budget','guest_handoff'))
      or (n.nspname='private' and p.proname in ('guest_object','guest_number','guest_snapshot','handoff_sender_invariant')) loop
    execute format('revoke all on function %s from public,anon,authenticated,service_role',f.signature);
    if f.is_public then
      execute format('grant execute on function %s to service_role',f.signature);
    end if;
  end loop;
end;
$$;
