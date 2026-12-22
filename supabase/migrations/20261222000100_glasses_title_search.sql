-- Local/source activation only. No new credential, table grant or AI tool is issued.
-- This index bounds keyset traversal to the credential's owner instead of sorting
-- or enumerating the complete library in a browser. No cue/description search.
create index scripts_owner_search on public.scripts(owner_id,id);

create function public.glasses_search(p_hash bytea,p_query text,p_type text default null,
  p_folder uuid default null,p_unfoldered boolean default false,p_cursor uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d private.glasses_connections; result jsonb;
begin
  select * into d from private.glasses_connections where credential_hash=p_hash for update;
  if not found or d.revoked_at is not null or p_hash is null then
    raise exception using errcode='28000',message='Glasses authorization required'; end if;
  perform private.connect_actor(d.owner_id);
  if p_query is null or char_length(p_query) not between 1 and 200
    or length(btrim(p_query,E' \t\n\r\f'||chr(11)||U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'))=0
    or p_query ~ '[[:cntrl:]]' or (p_type is not null and p_type not in ('song','speech'))
    or p_unfoldered is null or (p_unfoldered and p_folder is not null) then
    raise exception using errcode='22023',message='Invalid glasses search'; end if;
  if p_folder is not null and not exists(select 1 from public.folders where id=p_folder and owner_id=d.owner_id) then
    raise exception using errcode='P0002',message='Folder unavailable'; end if;
  update private.glasses_connections set last_seen_at=clock_timestamp() where id=d.id;
  with matches as materialized (
    select s.id,s.title,s.text_type,s.folder_id,f.name as folder_name
    from public.scripts s left join public.folders f on f.id=s.folder_id and f.owner_id=s.owner_id
    where s.owner_id=d.owner_id and (p_cursor is null or s.id>p_cursor)
      and strpos(lower(s.title),lower(p_query))>0
      and (p_type is null or s.text_type=p_type)
      and (p_folder is null or s.folder_id=p_folder)
      and (not p_unfoldered or s.folder_id is null)
    order by s.id limit 6
  ), visible as (select * from matches order by id limit 5)
  select jsonb_build_object('ownerId',d.owner_id,
    'query',jsonb_build_object('query',p_query,'textType',p_type,'folderId',p_folder,'unfoldered',p_unfoldered,'cursor',p_cursor),
    'items',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'textType',text_type,
      'folderId',folder_id,'folderName',folder_name) order by id) from visible),'[]'::jsonb),
    'nextCursor',case when (select count(*) from matches)>5 then (select id from visible order by id desc limit 1) else null end)
    into result;
  return result;
end;
$$;
revoke all on function public.glasses_search(bytea,text,text,uuid,boolean,uuid) from public,anon,authenticated,service_role;
grant execute on function public.glasses_search(bytea,text,text,uuid,boolean,uuid) to service_role;
