begin;
\ir fixtures.inc
update auth.users set email_confirmed_at = clock_timestamp();
insert into private.glasses_connections(owner_id,name,credential_hash)
values('11111111-1111-4111-8111-111111111111','Hierarchy fixture',decode(repeat('17',32),'hex'));
create function pg_temp.browse(folder uuid default null, fc uuid default null, tc uuid default null)
returns jsonb language sql as $$
  select public.glasses_browse(decode(repeat('17',32),'hex'),folder,fc,tc);
$$;
select ok(not has_function_privilege('anon','public.glasses_browse(bytea,uuid,uuid,uuid)','execute'),'Anonymous cannot call hierarchy RPC');
select ok(not has_function_privilege('authenticated','public.glasses_browse(bytea,uuid,uuid,uuid)','execute'),'Account JWT role cannot call service hierarchy RPC');
select ok(has_function_privilege('service_role','public.glasses_browse(bytea,uuid,uuid,uuid)','execute'),'Only service gets exposed hierarchy execution');
select throws_ok($$select public.glasses_browse(null)$$,'28000','Glasses authorization required','Null credential is rejected');
select throws_ok($$select public.glasses_browse(decode(repeat('ab',32),'hex'))$$,
  '28000','Glasses authorization required','Legacy credential cannot read hierarchy');

insert into public.folders(id,owner_id,name) values
('20000000-0000-4000-8000-000000000003','11111111-1111-4111-8111-111111111111','Other root');
do $$
declare previous uuid := '20000000-0000-4000-8000-000000000001'; next_id uuid;
begin
  for n in 1..7 loop
    next_id := ('21000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
    insert into public.folders(id,owner_id,parent_id,name)
    values(next_id,'11111111-1111-4111-8111-111111111111',previous,'Level '||n);
    previous := next_id;
  end loop;
end;
$$;
insert into public.scripts(id,owner_id,title) values
('10000000-0000-4000-8000-000000000003','11111111-1111-4111-8111-111111111111','Unfiled');
select is(pg_temp.browse()->>'version','1','Explicit response version');
select is(pg_temp.browse()->>'ownerId','11111111-1111-4111-8111-111111111111','Owner binding comes from credential');
select ok(pg_temp.browse()->'folder' = 'null'::jsonb and pg_temp.browse()->'parent' = 'null'::jsonb,'Root has no fictional folder/parent');
select is(jsonb_array_length(pg_temp.browse()->'folders'->'items'),2,'Root shows root folders only');
select is(jsonb_array_length(pg_temp.browse()->'texts'->'items'),1,'Root shows unfiled texts only');
select is(pg_temp.browse()->'texts'->'items'->0->>'id','10000000-0000-4000-8000-000000000003','Root excludes assigned and foreign texts');
select is(jsonb_array_length(public.glasses_read(decode(repeat('17',32),'hex'),'folders')->'items'),9,
  'Existing flat endpoint still returns all owner folders');
select is(jsonb_array_length(pg_temp.browse('20000000-0000-4000-8000-000000000001')->'folders'->'items'),1,
  'Folder shows immediate child, not all descendants');
select is(jsonb_array_length(pg_temp.browse('20000000-0000-4000-8000-000000000001')->'texts'->'items'),1,
  'Folder shows immediate assigned text');
select is(pg_temp.browse('21000000-0000-4000-8000-000000000007')->'folder'->>'name','Level 7','Deep folder context is available');
select is(pg_temp.browse('21000000-0000-4000-8000-000000000007')->'parent'->>'name','Level 6','Immediate parent context is authoritative');
select is(jsonb_array_length(pg_temp.browse('21000000-0000-4000-8000-000000000007')->'folders'->'items'),0,'Empty leaf is successful');
select ok(not (pg_temp.browse('20000000-0000-4000-8000-000000000001')::text like '%Alpha%'),'Listing never includes cue writing');
select throws_ok($$select pg_temp.browse('20000000-0000-4000-8000-000000000002')$$,'P0002','Folder unavailable','Foreign folder cannot be enumerated');
select throws_ok($$select pg_temp.browse('29000000-0000-4000-8000-000000000009')$$,'P0002','Folder unavailable','Missing folder is not an empty library');
select throws_ok($$select pg_temp.browse(null,'21000000-0000-4000-8000-000000000001')$$,
  '22023','Library cursor unavailable; refresh this location','Nested-folder cursor cannot be reused at root');
select throws_ok($$select pg_temp.browse(null,null,'10000000-0000-4000-8000-000000000002')$$,
  '22023','Library cursor unavailable; refresh this location','Foreign text cursor rejected');

insert into public.folders(id,owner_id,parent_id,name)
select ('22000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
  '11111111-1111-4111-8111-111111111111','20000000-0000-4000-8000-000000000001','Page '||n
from generate_series(1,101) s(n);
insert into public.scripts(id,owner_id,folder_id,title)
select ('12000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
  '11111111-1111-4111-8111-111111111111','20000000-0000-4000-8000-000000000001','Page text '||n
from generate_series(1,101) s(n);
create temporary table library_first as select pg_temp.browse('20000000-0000-4000-8000-000000000001') value;
select is((select jsonb_array_length(value->'folders'->'items') from library_first),100,'Child-folder page is bounded');
select is((select jsonb_array_length(value->'texts'->'items') from library_first),100,'Direct-text page is bounded independently');
select is(jsonb_array_length(pg_temp.browse('20000000-0000-4000-8000-000000000001',
  (select (value->'folders'->>'nextCursor')::uuid from library_first),
  (select (value->'texts'->>'nextCursor')::uuid from library_first))->'folders'->'items'),2,'Child folder continuation is complete');
select is(jsonb_array_length(pg_temp.browse('20000000-0000-4000-8000-000000000001',
  (select (value->'folders'->>'nextCursor')::uuid from library_first),
  (select (value->'texts'->>'nextCursor')::uuid from library_first))->'texts'->'items'),2,'Direct text continuation is complete');
delete from public.folders where id=(select (value->'folders'->>'nextCursor')::uuid from library_first);
select throws_ok($$select pg_temp.browse('20000000-0000-4000-8000-000000000001',
  (select (value->'folders'->>'nextCursor')::uuid from library_first))$$,
  '22023','Library cursor unavailable; refresh this location','Deleted continuation cursor requires explicit refresh');

select pg_temp.login('11111111-1111-4111-8111-111111111111');
select lives_ok($$select public.move_folder('21000000-0000-4000-8000-000000000001',
  (select updated_at from public.folders where id='21000000-0000-4000-8000-000000000001'),
  '20000000-0000-4000-8000-000000000003')$$,'Studio-owned move remains available');
select is(pg_temp.browse('21000000-0000-4000-8000-000000000001')->'parent'->>'id',
  '20000000-0000-4000-8000-000000000003','Refresh observes the moved parent context');
select is(jsonb_array_length(pg_temp.browse('20000000-0000-4000-8000-000000000003')->'folders'->'items'),1,'Move appears only under its immediate new parent');
delete from public.folders where id='21000000-0000-4000-8000-000000000007';
select throws_ok($$select pg_temp.browse('21000000-0000-4000-8000-000000000007')$$,'P0002','Folder unavailable','Deleted location is unavailable');
select is((select version from public.scripts where id='10000000-0000-4000-8000-000000000001'),0::bigint,'Browsing and folder move do not save writing');
update private.glasses_connections set revoked_at=clock_timestamp(),credential_hash=null
where credential_hash=decode(repeat('17',32),'hex');
select throws_ok($$select pg_temp.browse()$$,'28000','Glasses authorization required','Revocation denies hierarchy metadata');
select * from finish();
rollback;
