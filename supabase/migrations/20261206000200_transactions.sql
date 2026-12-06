create function private.require_user() returns uuid
language plpgsql stable set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  if actor is null or coalesce((auth.jwt()->>'is_anonymous')::boolean, false)
      or not exists (select 1 from auth.users where id = actor) then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  return actor;
end;
$$;

-- The API patch uses SQL column names. Reject owner/system fields and JSON coercion.
create function private.assert_patch(data jsonb, strings text[], numbers text[], booleans text[], nullable text[])
returns void language plpgsql immutable set search_path = '' as $$
declare k text; v jsonb; kind text;
begin
  if data is null or jsonb_typeof(data) <> 'object' then
    raise exception using errcode = '22023', message = 'Expected a JSON object';
  end if;
  for k, v in select * from jsonb_each(data) loop
    kind := jsonb_typeof(v);
    if k = any(strings) and kind = 'string' then continue; end if;
    if k = any(numbers) and kind = 'number' then continue; end if;
    if k = any(booleans) and kind = 'boolean' then continue; end if;
    if k = any(nullable) and kind = 'null' then continue; end if;
    raise exception using errcode = '22023', message = 'Unknown field or invalid JSON value type';
  end loop;
end;
$$;

create function private.validate_script_timing(s public.scripts) returns void
language plpgsql stable set search_path = '' as $$
declare bpm_total numeric; time_total numeric;
begin
  select coalesce(sum(60000::numeric / s.bpm * coalesce(l.beat_override, s.beats_per_cue)), 0),
         coalesce(sum(coalesce(l.duration_override_ms, s.time_duration_ms)), 0)
    into bpm_total, time_total from public.script_lines l where l.script_id = s.id;
  if bpm_total > 9007199254740991 or time_total > 9007199254740991
      or s.bpm_start_offset_ms > bpm_total or s.time_start_offset_ms > time_total
      or bpm_total + 60000::numeric / s.bpm * s.bpm_countdown_beats > 9007199254740991
      or time_total + s.time_countdown_ms > 9007199254740991 then
    raise exception using errcode = '22023', message = 'Unrepresentable timeline or offset past script end';
  end if;
end;
$$;

-- NULL expected version creates; returned version is 1. Updates compare the locked version.
-- Cues are the complete replacement collection (max 5,000 and 2 MB total request).
create function public.save_script(p_id uuid, p_expected_version bigint, p_patch jsonb, p_cues jsonb)
returns public.scripts language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.require_user();
  current_script public.scripts;
  candidate public.scripts;
  row_data jsonb;
  ordinal bigint;
begin
  if p_id is null or p_cues is null or jsonb_typeof(p_cues) <> 'array'
      or jsonb_array_length(p_cues) > 5000
      or octet_length(coalesce(p_patch::text, '')) + octet_length(p_cues::text) > 2000000 then
    raise exception using errcode = '22023', message = 'Invalid or oversized script payload';
  end if;
  perform private.assert_patch(p_patch,
    array['title','description','text_type','default_mode','folder_id','last_performed_at','layout','text_size','alignment','text_colour'],
    array['bpm','beats_per_cue','bpm_countdown_beats','bpm_start_offset_ms','time_duration_ms',
      'time_countdown_ms','time_start_offset_ms','manual_countdown_ms','manual_start_cue_index'],
    array['favourite','show_progress','show_cue_counter','show_timing'], array['folder_id','last_performed_at']);
  if p_expected_version is null then
    if not (p_patch ? 'title') then
      raise exception using errcode = '22023', message = 'New scripts require a title';
    end if;
    insert into public.scripts(id, owner_id, title) values (p_id, actor, p_patch->>'title')
      on conflict (id) do nothing returning * into current_script;
    if not found then raise exception using errcode = '42501', message = 'Script unavailable'; end if;
  else
    select * into current_script from public.scripts where id = p_id and owner_id = actor for update;
    if not found then raise exception using errcode = '42501', message = 'Script unavailable'; end if;
    if current_script.version <> p_expected_version then
      raise exception using errcode = '40001', message = 'Stale script version';
    end if;
  end if;
  candidate := jsonb_populate_record(current_script, p_patch);
  update public.scripts set
    folder_id = candidate.folder_id, title = candidate.title, description = candidate.description,
    text_type = candidate.text_type, default_mode = candidate.default_mode,
    bpm = candidate.bpm, beats_per_cue = candidate.beats_per_cue,
    bpm_countdown_beats = candidate.bpm_countdown_beats, bpm_start_offset_ms = candidate.bpm_start_offset_ms,
    time_duration_ms = candidate.time_duration_ms, time_countdown_ms = candidate.time_countdown_ms,
    time_start_offset_ms = candidate.time_start_offset_ms, manual_countdown_ms = candidate.manual_countdown_ms,
    manual_start_cue_index = candidate.manual_start_cue_index, layout = candidate.layout,
    text_size = candidate.text_size, alignment = candidate.alignment, text_colour = candidate.text_colour,
    show_progress = candidate.show_progress, show_cue_counter = candidate.show_cue_counter,
    show_timing = candidate.show_timing, favourite = candidate.favourite, last_performed_at = candidate.last_performed_at
    where id = p_id and owner_id = actor returning * into current_script;
  delete from public.script_lines where script_id = p_id and owner_id = actor;
  for row_data, ordinal in select value, ordinality from jsonb_array_elements(p_cues) with ordinality loop
    perform private.assert_patch(row_data, array['id','text'],
      array['position','beat_override','duration_override_ms'], array[]::text[], array['beat_override','duration_override_ms']);
    if not (row_data ?& array['id','text','position']) or (row_data->>'position')::numeric <> ordinal - 1 then
      raise exception using errcode = '22023', message = 'Cues require IDs, text and contiguous positions';
    end if;
    insert into public.script_lines(id, owner_id, script_id, position, text, beat_override, duration_override_ms)
      values ((row_data->>'id')::uuid, actor, p_id, ordinal - 1, row_data->>'text',
        (row_data->>'beat_override')::numeric, (row_data->>'duration_override_ms')::numeric);
  end loop;
  perform private.validate_script_timing(current_script);
  return current_script;
end;
$$;

create function public.save_setlist(p_id uuid, p_expected_version bigint, p_name text, p_items jsonb)
returns public.setlists language plpgsql security definer set search_path = '' as $$
declare actor uuid := private.require_user(); current_list public.setlists; row_data jsonb; ordinal bigint;
begin
  if p_id is null or p_items is null or jsonb_typeof(p_items) <> 'array'
      or jsonb_array_length(p_items) > 5000 or octet_length(p_items::text) > 2000000
      or p_name is null or length(p_name) > 200 then
    raise exception using errcode = '22023', message = 'Invalid or oversized setlist payload';
  end if;
  if p_expected_version is null then
    insert into public.setlists(id, owner_id, name) values (p_id, actor, p_name)
      on conflict (id) do nothing returning * into current_list;
    if not found then raise exception using errcode = '42501', message = 'Setlist unavailable'; end if;
  else
    select * into current_list from public.setlists where id = p_id and owner_id = actor for update;
    if not found then raise exception using errcode = '42501', message = 'Setlist unavailable'; end if;
    if current_list.version <> p_expected_version then
      raise exception using errcode = '40001', message = 'Stale setlist version';
    end if;
  end if;
  update public.setlists set name = p_name where id = p_id and owner_id = actor returning * into current_list;
  delete from public.setlist_items where setlist_id = p_id and owner_id = actor;
  for row_data, ordinal in select value, ordinality from jsonb_array_elements(p_items) with ordinality loop
    perform private.assert_patch(row_data, array['id','script_id'], array['position'], array[]::text[], array[]::text[]);
    if not (row_data ?& array['id','script_id','position']) or (row_data->>'position')::numeric <> ordinal - 1 then
      raise exception using errcode = '22023', message = 'Items require IDs, script IDs and contiguous positions';
    end if;
    insert into public.setlist_items(id, owner_id, setlist_id, script_id, position)
      values ((row_data->>'id')::uuid, actor, p_id, (row_data->>'script_id')::uuid, ordinal - 1);
  end loop;
  return current_list;
end;
$$;

create function public.delete_script(p_id uuid, p_expected_version bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare actor uuid := private.require_user(); found_version bigint;
begin
  select version into found_version from public.scripts where id = p_id and owner_id = actor for update;
  if not found then raise exception using errcode = '42501', message = 'Script unavailable'; end if;
  if p_expected_version is null or found_version <> p_expected_version then
    raise exception using errcode = '40001', message = 'Stale script version';
  end if;
  delete from public.scripts where id = p_id and owner_id = actor;
end;
$$;
create function public.delete_setlist(p_id uuid, p_expected_version bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare actor uuid := private.require_user(); found_version bigint;
begin
  select version into found_version from public.setlists where id = p_id and owner_id = actor for update;
  if not found then raise exception using errcode = '42501', message = 'Setlist unavailable'; end if;
  if p_expected_version is null or found_version <> p_expected_version then
    raise exception using errcode = '40001', message = 'Stale setlist version';
  end if;
  delete from public.setlists where id = p_id and owner_id = actor;
end;
$$;
create function public.revoke_device(p_id uuid) returns public.devices
language plpgsql security definer set search_path = '' as $$
declare actor uuid := private.require_user(); result public.devices;
begin
  update public.devices set revoked_at = coalesce(revoked_at, clock_timestamp())
    where id = p_id and owner_id = actor returning * into result;
  if not found then raise exception using errcode = '42501', message = 'Device unavailable'; end if;
  return result;
end;
$$;

revoke all on all functions in schema private from public, anon, authenticated;
revoke all on function public.save_script(uuid,bigint,jsonb,jsonb) from public, anon;
revoke all on function public.save_setlist(uuid,bigint,text,jsonb) from public, anon;
revoke all on function public.delete_script(uuid,bigint) from public, anon;
revoke all on function public.delete_setlist(uuid,bigint) from public, anon;
revoke all on function public.revoke_device(uuid) from public, anon;
grant execute on function public.save_script(uuid,bigint,jsonb,jsonb), public.save_setlist(uuid,bigint,text,jsonb),
  public.delete_script(uuid,bigint), public.delete_setlist(uuid,bigint), public.revoke_device(uuid) to authenticated;
