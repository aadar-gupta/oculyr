create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
revoke create on schema public from public, anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema private revoke execute on functions from public, anon, authenticated;

-- Numeric comparisons also reject NaN and both infinities, including inactive presets.
create domain public.safe_number as numeric
  check (value >= 0 and value <= 9007199254740991 and value::double precision >= 0);
create domain public.positive_number as numeric
  check (value > 0 and value <= 9007199254740991 and value::double precision > 0);
create domain public.cue_duration as numeric
  check (value >= 1000 and value <= 600000);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (length(display_name) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.user_preferences (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  theme text not null default 'system' check (theme in ('dark', 'light', 'system')),
  layout text not null default 'current-next' check (layout in ('current', 'current-next', 'previous-current-next')),
  text_size text not null default 'large' check (text_size in ('small', 'medium', 'large')),
  alignment text not null default 'center' check (alignment in ('left', 'center', 'right')),
  text_colour text not null default 'pure-light' check (text_colour in ('pure-light', 'neural-mint')),
  show_progress boolean not null default true,
  show_cue_counter boolean not null default true,
  show_timing boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.folders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)
);
create unique index folders_owner_name on public.folders(owner_id, lower(btrim(name)));

create table public.scripts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  folder_id uuid,
  title text not null check (length(btrim(title)) between 1 and 200),
  description text not null default '' check (length(description) <= 4000),
  text_type text not null default 'speech' check (text_type in ('song', 'speech')),
  default_mode text not null default 'manual',
  bpm integer not null default 120 check (bpm between 1 and 300),
  beats_per_cue public.positive_number not null default 4,
  bpm_countdown_beats public.safe_number not null default 0,
  bpm_start_offset_ms public.safe_number not null default 0,
  time_duration_ms public.cue_duration not null default 4000,
  time_countdown_ms public.safe_number not null default 0,
  time_start_offset_ms public.safe_number not null default 0,
  manual_countdown_ms public.safe_number not null default 0,
  manual_start_cue_index bigint not null default 0 check (manual_start_cue_index between 0 and 9007199254740991),
  layout text not null default 'current-next' check (layout in ('current', 'current-next', 'previous-current-next')),
  text_size text not null default 'large' check (text_size in ('small', 'medium', 'large')),
  alignment text not null default 'center' check (alignment in ('left', 'center', 'right')),
  text_colour text not null default 'pure-light' check (text_colour in ('pure-light', 'neural-mint')),
  show_progress boolean not null default true,
  show_cue_counter boolean not null default true,
  show_timing boolean not null default false,
  favourite boolean not null default false,
  last_performed_at timestamptz check (isfinite(last_performed_at)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version bigint not null default 0 check (version between 0 and 9007199254740991),
  unique (id, owner_id),
  foreign key (folder_id, owner_id) references public.folders(id, owner_id) on delete set null (folder_id),
  check ((text_type = 'song' and default_mode in ('bpm', 'manual'))
      or (text_type = 'speech' and default_mode in ('manual', 'time')))
);
create index scripts_owner_updated on public.scripts(owner_id, updated_at desc);
create index scripts_folder_owner on public.scripts(folder_id, owner_id);

create table public.script_lines (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  script_id uuid not null,
  position integer not null check (position between 0 and 4999),
  text text not null check (length(text) <= 20000),
  beat_override public.positive_number,
  duration_override_ms public.cue_duration,
  foreign key (script_id, owner_id) references public.scripts(id, owner_id) on delete cascade,
  unique (script_id, position) deferrable initially immediate
);
create index script_lines_owner on public.script_lines(owner_id);

create table public.setlists (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  version bigint not null default 0 check (version between 0 and 9007199254740991),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)
);
create index setlists_owner_updated on public.setlists(owner_id, updated_at desc);
create table public.setlist_items (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  setlist_id uuid not null,
  script_id uuid not null,
  position integer not null check (position between 0 and 4999),
  foreign key (setlist_id, owner_id) references public.setlists(id, owner_id) on delete cascade,
  foreign key (script_id, owner_id) references public.scripts(id, owner_id) on delete cascade,
  unique (setlist_id, position) deferrable initially immediate
);
create index setlist_items_script_owner on public.setlist_items(script_id, owner_id);
create index setlist_items_owner on public.setlist_items(owner_id);

create table public.devices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_seen_at timestamptz check (isfinite(last_seen_at)),
  revoked_at timestamptz check (isfinite(revoked_at)),
  unique (id, owner_id)
);
create index devices_owner on public.devices(owner_id);
create table private.device_credentials (
  device_id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  credential_hash bytea not null unique check (octet_length(credential_hash) = 32),
  created_at timestamptz not null default now(),
  foreign key (device_id, owner_id) references public.devices(id, owner_id) on delete cascade
);
create table private.pairing_requests (
  id uuid primary key default gen_random_uuid(),
  code_hash bytea not null unique check (octet_length(code_hash) = 32),
  proof_hash bytea not null check (octet_length(proof_hash) = 32),
  approved_owner_id uuid references auth.users(id) on delete cascade,
  device_id uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null check (isfinite(expires_at)),
  approved_at timestamptz check (isfinite(approved_at)),
  exchanged_at timestamptz check (isfinite(exchanged_at)),
  foreign key (device_id, approved_owner_id) references public.devices(id, owner_id) on delete cascade,
  check (expires_at > created_at and expires_at <= created_at + interval '10 minutes'),
  check ((device_id is null) = (approved_owner_id is null)),
  check ((approved_at is null) = (approved_owner_id is null)),
  check (exchanged_at is null or (approved_at is not null and exchanged_at >= approved_at)),
  check (approved_at is null or (approved_at >= created_at and approved_at < expires_at))
);
create index pairing_expiration on private.pairing_requests(expires_at);
create index pairing_owner on private.pairing_requests(approved_owner_id);
create index credential_owner on private.device_credentials(owner_id);

-- Metadata is always database-owned, including writes made by the narrow RPCs.
create function private.stamp_row() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if to_jsonb(new)->'id' is distinct from to_jsonb(old)->'id'
       or to_jsonb(new)->'owner_id' is distinct from to_jsonb(old)->'owner_id' then
      raise exception using errcode = '42501', message = 'Identity and ownership are immutable';
    end if;
    new := jsonb_populate_record(new, jsonb_build_object('created_at', old.created_at, 'updated_at', clock_timestamp()));
    if to_jsonb(old) ? 'version' then
      new := jsonb_populate_record(new, jsonb_build_object('version', (to_jsonb(old)->>'version')::bigint + 1));
    end if;
  else
    new := jsonb_populate_record(new, jsonb_build_object('created_at', clock_timestamp(), 'updated_at', clock_timestamp()));
    if to_jsonb(new) ? 'version' then new := jsonb_populate_record(new, '{"version":0}'::jsonb); end if;
  end if;
  return new;
end;
$$;

do $$
declare t text; owner_column text;
begin
  foreach t in array array['profiles','user_preferences','folders','scripts','setlists','devices'] loop
    execute format('create trigger stamp_row before insert or update on public.%I for each row execute function private.stamp_row()', t);
  end loop;
  foreach t in array array['profiles','user_preferences','folders','scripts','script_lines','setlists','setlist_items','devices'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    owner_column := case when t = 'profiles' then 'id' else 'owner_id' end;
    execute format('create policy owner_read on public.%I for select to authenticated using (%I = (select auth.uid()))', t, owner_column);
  end loop;
end;
$$;
alter table private.pairing_requests enable row level security;
alter table private.device_credentials enable row level security;
revoke all on all tables in schema private from public, anon, authenticated;

grant update (display_name) on public.profiles to authenticated;
create policy owner_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
grant update (theme,layout,text_size,alignment,text_colour,show_progress,show_cue_counter,show_timing)
  on public.user_preferences to authenticated;
create policy owner_update on public.user_preferences for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
grant insert (id,owner_id,name), update (name), delete on public.folders to authenticated;
create policy owner_insert on public.folders for insert to authenticated with check (owner_id = (select auth.uid()));
create policy owner_update on public.folders for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy owner_delete on public.folders for delete to authenticated using (owner_id = (select auth.uid()));
grant update (name) on public.devices to authenticated;
create policy owner_update on public.devices for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create function private.bootstrap_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id, display_name) values (
    new.id, case when jsonb_typeof(new.raw_user_meta_data->'display_name') = 'string'
      then left(new.raw_user_meta_data->>'display_name', 200) else '' end);
  insert into public.user_preferences(owner_id) values (new.id);
  return new;
end;
$$;
create trigger bootstrap_oculyr_user after insert on auth.users
  for each row execute function private.bootstrap_user();

-- Linking does not apply this migration. When explicitly deployed later, existing
-- Auth users need the same profile/preferences bootstrap as subsequent signups.
insert into public.profiles(id, display_name)
  select id, case when jsonb_typeof(raw_user_meta_data->'display_name') = 'string'
    then left(raw_user_meta_data->>'display_name', 200) else '' end
  from auth.users on conflict (id) do nothing;
insert into public.user_preferences(owner_id)
  select id from auth.users on conflict (owner_id) do nothing;

-- Script deletion changes referenced setlists; invalidate their stale save versions.
create function private.touch_referencing_setlists() returns trigger
language plpgsql security definer set search_path = '' as $$
declare list_id uuid;
begin
  for list_id in select distinct i.setlist_id from public.setlist_items i
    where i.owner_id = old.owner_id and i.script_id = old.id order by i.setlist_id loop
    update public.setlists s set name = s.name where s.id = list_id and s.owner_id = old.owner_id;
    delete from public.setlist_items where setlist_id = list_id and script_id = old.id and owner_id = old.owner_id;
    -- The deferrable uniqueness constraint checks the final order at statement end.
    with ordered as (
      select id, (row_number() over (order by position) - 1)::integer as position
      from public.setlist_items where setlist_id = list_id and owner_id = old.owner_id
    )
    update public.setlist_items i set position = o.position from ordered o
      where i.id = o.id and i.position <> o.position;
  end loop;
  return old;
end;
$$;
create trigger invalidate_setlists before delete on public.scripts
  for each row execute function private.touch_referencing_setlists();
revoke all on all functions in schema private from public, anon, authenticated;
