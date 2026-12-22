-- Existing folders remain at the root with names and ownership unchanged.
alter table public.folders
  add column parent_id uuid,
  add constraint folders_not_self_parent check (parent_id is distinct from id),
  add constraint folders_parent_owner foreign key (parent_id, owner_id)
    references public.folders(id, owner_id);
create index folders_parent_owner on public.folders(owner_id, parent_id);
drop index public.folders_owner_name;
create unique index folders_owner_parent_name on public.folders(owner_id, parent_id, lower(btrim(name))) nulls not distinct;

-- Serialize hierarchy edits per account, then inspect ancestry using a fresh
-- command snapshot after lock acquisition. The FK arbitrates deletion racing
-- creation/moving. NO ACTION permits account cascading deletion but ordinary
-- deletion of a folder with children fails atomically.
create function private.guard_folder_parent() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.owner_id::text, 220002));
  if new.parent_id is not null then
    if new.parent_id = new.id then
      raise exception using errcode = '23514', message = 'A folder cannot contain itself';
    end if;
    if not exists (
      select 1 from public.folders f
      where f.id = new.parent_id and f.owner_id = new.owner_id
    ) then
      raise exception using errcode = '23503', message = 'Folder parent unavailable';
    end if;
    if exists (
      with recursive ancestors(id, parent_id) as (
        select f.id, f.parent_id from public.folders f
          where f.id = new.parent_id and f.owner_id = new.owner_id
        union
        select f.id, f.parent_id from public.folders f
          join ancestors a on f.id = a.parent_id where f.owner_id = new.owner_id
      )
      select 1 from ancestors where id = new.id
    ) then
      raise exception using errcode = '23514', message = 'A folder cannot contain its ancestor';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_folder_parent() from public, anon, authenticated;
create trigger guard_folder_parent before insert or update of parent_id on public.folders
  for each row execute function private.guard_folder_parent();

-- Direct parent changes remain denied: the RPC acquires the account lock before
-- any target row lock, and compares the server-owned timestamp after waiting.
grant insert (parent_id) on public.folders to authenticated;

create function public.move_folder(p_id uuid, p_expected_updated_at timestamptz, p_parent_id uuid)
returns public.folders language plpgsql security definer set search_path = '' as $$
declare actor uuid := private.require_user(); current_folder public.folders;
begin
  if p_id is null or p_expected_updated_at is null or not isfinite(p_expected_updated_at) then
    raise exception using errcode = '22023', message = 'Folder identity and revision are required';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text, 220002));
  select * into current_folder from public.folders where id = p_id and owner_id = actor for update;
  if not found then raise exception using errcode = '42501', message = 'Folder unavailable'; end if;
  if current_folder.updated_at <> p_expected_updated_at then
    raise exception using errcode = '40001', message = 'Stale folder revision';
  end if;
  if current_folder.parent_id is not distinct from p_parent_id then return current_folder; end if;
  update public.folders set parent_id = p_parent_id where id = p_id and owner_id = actor
    returning * into current_folder;
  return current_folder;
end;
$$;
revoke all on function public.move_folder(uuid,timestamptz,uuid) from public, anon;
grant execute on function public.move_folder(uuid,timestamptz,uuid) to authenticated;
