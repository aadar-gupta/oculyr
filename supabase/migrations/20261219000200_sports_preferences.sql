-- Account-only foundation. No glasses, legacy device or guest write authority.
create function private.valid_sports_focus(data jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare item jsonb; seen text[] := array[]::text[];
begin
  if data is null or jsonb_typeof(data) <> 'array' then return false; end if;
  if jsonb_array_length(data) > 100 then return false; end if;
  for item in select value from jsonb_array_elements(data) loop
    if jsonb_typeof(item) <> 'object' then return false; end if;
    if not (item ?& array['sport','provider','kind','id'])
      or item - array['sport','provider','kind','id'] <> '{}'::jsonb
      or jsonb_typeof(item->'sport') <> 'string'
      or jsonb_typeof(item->'provider') <> 'string'
      or jsonb_typeof(item->'kind') <> 'string'
      or jsonb_typeof(item->'id') <> 'string' then return false; end if;
    if item->>'sport' not in ('cricket','soccer','nba','tennis')
      or item->>'kind' <> (case when item->>'sport' = 'tennis' then 'player' else 'team' end)
      or length(item->>'provider') not between 1 and 48
      or item->>'provider' !~ '^[a-z]'
      or item->>'provider' ~ '[^a-z0-9-]'
      or length(item->>'id') not between 1 and 128
      or item->>'id' !~ '^[A-Za-z0-9]'
      or item->>'id' ~ '[^A-Za-z0-9._:-]' then return false; end if;
    if item::text = any(seen) then return false; end if;
    seen := array_append(seen,item::text);
  end loop;
  return true;
end;
$$;

create table public.user_sports_preferences (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  schema_version integer not null default 1 check (schema_version = 1),
  focus jsonb not null default '[]'::jsonb check (private.valid_sports_focus(focus)),
  version bigint not null default 0 check (version between 0 and 9007199254740991),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
alter table public.user_sports_preferences enable row level security;
-- RPC-only access: no direct DML can bypass expected-version or verification checks.
revoke all on public.user_sports_preferences from public, anon, authenticated, service_role;
create trigger stamp_row before insert or update on public.user_sports_preferences
  for each row execute function private.stamp_row();

create function public.get_sports_preferences() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := private.require_user(); result jsonb;
begin
  perform private.connect_actor(actor);
  select jsonb_build_object('schemaVersion',schema_version,'ownerId',owner_id,'version',version,'focus',focus)
    into result from public.user_sports_preferences where owner_id = actor;
  -- Loading an existing account never mutates its preferences or writes an implicit default.
  return coalesce(result,jsonb_build_object('schemaVersion',1,'ownerId',actor,'version',0,'focus','[]'::jsonb));
end;
$$;

create function public.save_sports_preferences(p_expected_version bigint,p_focus jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := private.require_user(); current_row public.user_sports_preferences;
begin
  perform private.connect_actor(actor);
  if p_expected_version is null or p_expected_version < 0 or p_expected_version >= 9007199254740991
    or not private.valid_sports_focus(p_focus) then
    raise exception using errcode = '22023', message = 'Invalid sports preferences';
  end if;
  -- The unique owner key serializes concurrent first saves as well as subsequent row locks.
  insert into public.user_sports_preferences(owner_id) values(actor) on conflict(owner_id) do nothing;
  select * into current_row from public.user_sports_preferences where owner_id = actor for update;
  if current_row.version <> p_expected_version then
    raise exception using errcode = '40001', message = 'Stale sports preferences version';
  end if;
  perform private.connect_actor(actor);
  update public.user_sports_preferences set focus = p_focus where owner_id = actor returning * into current_row;
  return jsonb_build_object('schemaVersion',current_row.schema_version,'ownerId',current_row.owner_id,
    'version',current_row.version,'focus',current_row.focus);
end;
$$;

revoke all on function private.valid_sports_focus(jsonb) from public, anon, authenticated, service_role;
revoke all on function public.get_sports_preferences() from public, anon, authenticated, service_role;
revoke all on function public.save_sports_preferences(bigint,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.get_sports_preferences(), public.save_sports_preferences(bigint,jsonb) to authenticated;
