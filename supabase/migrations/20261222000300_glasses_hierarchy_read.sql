-- Requires the separately owned nested-folder foundation (20261222000200).
-- Existing glasses_read/folders and direct-text endpoints retain their semantics.
create index folders_owner_parent_cursor on public.folders(owner_id, parent_id, id);
create index scripts_owner_folder_cursor on public.scripts(owner_id, folder_id, id);

create function public.glasses_browse(p_hash bytea, p_folder uuid default null,
  p_folders_cursor uuid default null, p_texts_cursor uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  d private.glasses_connections;
  result jsonb;
  location_ok boolean;
  ancestry_ok boolean;
  cursors_ok boolean;
begin
  select * into d from private.glasses_connections where credential_hash = p_hash for update;
  if not found or d.revoked_at is not null or p_hash is null then
    raise exception using errcode = '28000', message = 'Glasses authorization required';
  end if;
  -- Same lock/order as the Studio-owned move transaction, after connection lock.
  perform pg_advisory_xact_lock(hashtextextended(d.owner_id::text, 220002));
  perform private.connect_actor(d.owner_id);
  update private.glasses_connections set last_seen_at = clock_timestamp() where id = d.id;

  -- All location, ancestry, cursor and page metadata comes from one MVCC snapshot.
  -- UNION bounds malformed cyclic ancestry by distinct rows, without array growth.
  with recursive location as (
    select id, owner_id, parent_id, name, created_at, updated_at
    from public.folders where id = p_folder and owner_id = d.owner_id
  ), lineage(id, parent_id) as (
    select id, parent_id from location
    union
    select f.id, f.parent_id from public.folders f join lineage l on f.id = l.parent_id
      where f.owner_id = d.owner_id
  ), parent as (
    select f.id, f.owner_id, f.parent_id, f.name, f.created_at, f.updated_at
    from public.folders f join location l on l.parent_id = f.id where f.owner_id = d.owner_id
  ), folder_rows as materialized (
    select id, owner_id, parent_id, name, created_at, updated_at from public.folders
    where owner_id = d.owner_id and parent_id is not distinct from p_folder
      and (p_folders_cursor is null or id > p_folders_cursor)
    order by id limit 101
  ), folder_page as (
    select * from folder_rows order by id limit 100
  ), text_rows as materialized (
    select id, owner_id, folder_id, title, text_type, default_mode, description, favourite, version, updated_at
    from public.scripts where owner_id = d.owner_id and folder_id is not distinct from p_folder
      and (p_texts_cursor is null or id > p_texts_cursor)
    order by id limit 101
  ), text_page as (
    select * from text_rows order by id limit 100
  )
  select jsonb_build_object(
    'version', 1, 'ownerId', d.owner_id, 'folderId', p_folder,
    'folder', (select to_jsonb(l) from location l),
    'parent', (select to_jsonb(p) from parent p),
    'folders', jsonb_build_object(
      'items', coalesce((select jsonb_agg(to_jsonb(f) order by f.id) from folder_page f), '[]'::jsonb),
      'nextCursor', case when (select count(*) from folder_rows) > 100
        then (select id from folder_page order by id desc limit 1) else null end),
    'texts', jsonb_build_object(
      'items', coalesce((select jsonb_agg(to_jsonb(t) order by t.id) from text_page t), '[]'::jsonb),
      'nextCursor', case when (select count(*) from text_rows) > 100
        then (select id from text_page order by id desc limit 1) else null end)
  ), p_folder is null or exists(select 1 from location),
    p_folder is null or exists(select 1 from lineage where parent_id is null),
    (p_folders_cursor is null or exists(select 1 from public.folders
      where id = p_folders_cursor and owner_id = d.owner_id and parent_id is not distinct from p_folder))
    and (p_texts_cursor is null or exists(select 1 from public.scripts
      where id = p_texts_cursor and owner_id = d.owner_id and folder_id is not distinct from p_folder))
  into result, location_ok, ancestry_ok, cursors_ok;
  if not location_ok or not ancestry_ok then
    raise exception using errcode = 'P0002', message = 'Folder unavailable';
  end if;
  if not cursors_ok then
    raise exception using errcode = '22023', message = 'Library cursor unavailable; refresh this location';
  end if;
  return result;
end;
$$;
revoke all on function public.glasses_browse(bytea,uuid,uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.glasses_browse(bytea,uuid,uuid,uuid) to service_role;
