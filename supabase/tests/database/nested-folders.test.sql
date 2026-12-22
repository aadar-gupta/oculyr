begin;
\ir fixtures.inc
select pg_temp.login('11111111-1111-4111-8111-111111111111');
set local role authenticated;

select ok((select parent_id is null from public.folders where id='20000000-0000-4000-8000-000000000001'),
  'Existing root folder stays at root');
select lives_ok($$insert into public.folders(id,owner_id,name,parent_id) values
  ('21000000-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','Child',
  '20000000-0000-4000-8000-000000000001')$$, 'Owner creates child');
select lives_ok($$insert into public.folders(id,owner_id,name,parent_id) values
  ('21000000-0000-4000-8000-000000000002','11111111-1111-4111-8111-111111111111','Grandchild',
  '21000000-0000-4000-8000-000000000001')$$, 'Owner creates grandchild');
select is((select parent_id from public.folders where name='Grandchild'),
  '21000000-0000-4000-8000-000000000001'::uuid, 'Read retains immediate parent');
select throws_ok($$insert into public.folders(owner_id,name,parent_id) values
  ('11111111-1111-4111-8111-111111111111','Foreign parent','20000000-0000-4000-8000-000000000002')$$,
  '23503', null, 'Foreign parent is unavailable');
select throws_ok($$insert into public.folders(owner_id,name,parent_id) values
  ('11111111-1111-4111-8111-111111111111','Missing parent','29000000-0000-4000-8000-000000000001')$$,
  '23503', null, 'Missing parent rejected');
select throws_ok($$insert into public.folders(id,owner_id,name,parent_id) values
  ('21000000-0000-4000-8000-000000000003','11111111-1111-4111-8111-111111111111','Self',
  '21000000-0000-4000-8000-000000000003')$$, '23514', null, 'Self-parent rejected');
select throws_ok($$insert into public.folders(id,owner_id,name,parent_id) values
  ('21000000-0000-4000-8000-000000000003','11111111-1111-4111-8111-111111111111','Cycle A','21000000-0000-4000-8000-000000000004'),
  ('21000000-0000-4000-8000-000000000004','11111111-1111-4111-8111-111111111111','Cycle B','21000000-0000-4000-8000-000000000003')$$,
  '23503', null, 'Multi-row forward parent and cycle rejected');
select throws_ok($$update public.folders set parent_id='21000000-0000-4000-8000-000000000002'
  where id='20000000-0000-4000-8000-000000000001'$$, '42501', null, 'Authenticated reparenting denied');
select throws_ok($$insert into public.folders(owner_id,name,parent_id) values
  ('11111111-1111-4111-8111-111111111111',' child ','20000000-0000-4000-8000-000000000001')$$,
  '23505', null, 'Sibling canonical name uniqueness preserved');
select lives_ok($$select public.move_folder('21000000-0000-4000-8000-000000000001',
  (select updated_at from public.folders where name='Child'),null)$$, 'Owner moves a folder tree to root');
select is((select parent_id from public.folders where name='Grandchild'),
  '21000000-0000-4000-8000-000000000001'::uuid, 'Moving a parent preserves descendants');
select throws_ok($$select public.move_folder('21000000-0000-4000-8000-000000000001',
  (select created_at from public.folders where name='Child'),null)$$, '40001', null, 'Stale move timestamp rejected');
select throws_ok($$select public.move_folder('21000000-0000-4000-8000-000000000001',
  (select updated_at from public.folders where name='Child'),'21000000-0000-4000-8000-000000000002')$$,
  '23514', null, 'Move cannot place a folder inside its descendant');
select throws_ok($$select public.move_folder('21000000-0000-4000-8000-000000000001',
  (select updated_at from public.folders where name='Child'),'20000000-0000-4000-8000-000000000002')$$,
  '23503', null, 'Move cannot use another owner parent');
select throws_ok($$select public.move_folder('20000000-0000-4000-8000-000000000002',
  clock_timestamp(),null)$$, '42501', null, 'Move cannot mutate another owner folder');
select throws_ok($$select public.move_folder('21000000-0000-4000-8000-000000000001',null,null)$$,
  '22023', null, 'Move requires acknowledged revision');
select lives_ok($$select public.move_folder('21000000-0000-4000-8000-000000000001',
  (select updated_at from public.folders where name='Child'),'20000000-0000-4000-8000-000000000001')$$,
  'Owner moves the tree back into a folder');
select lives_ok($$update public.folders set name='Renamed child' where id='21000000-0000-4000-8000-000000000001'$$,
  'Renaming a parent is supported');
select is((select parent_id from public.folders where name='Grandchild'),
  '21000000-0000-4000-8000-000000000001'::uuid, 'Rename preserves child relationship');
select throws_ok($$delete from public.folders where id='20000000-0000-4000-8000-000000000001'$$,
  '23503', null, 'Deleting parent fails without recursively deleting contents');
select is((select folder_id from public.scripts), '20000000-0000-4000-8000-000000000001'::uuid,
  'Rejected parent deletion rolls back unfiling direct texts');
select is((select version from public.scripts), 0::bigint, 'Rejected deletion leaves text version unchanged');
select lives_ok($$select pg_temp.write_script('{"folder_id":"21000000-0000-4000-8000-000000000002"}')$$,
  'Text can be saved into a nested folder');
select lives_ok($$delete from public.folders where id='21000000-0000-4000-8000-000000000002'$$,
  'Leaf deletion succeeds');
select ok((select folder_id is null from public.scripts), 'Leaf texts are unfiled, never deleted');
select is((select version from public.scripts), 2::bigint, 'Unfiling owns the next text revision');
select results_eq('select text from public.script_lines order by position', array['Alpha',''], 'Leaf deletion preserves exact cues');
select lives_ok($$insert into public.folders(id,owner_id,name) values
  ('21000000-0000-4000-8000-000000000005','11111111-1111-4111-8111-111111111111','Renamed child')$$,
  'Identical names in different locations are allowed');
reset role;
select throws_ok($$update public.folders set parent_id='21000000-0000-4000-8000-000000000001'
  where id='20000000-0000-4000-8000-000000000001'$$, '23514', null, 'Elevated reparenting also cannot create cycles');
select pg_temp.login('22222222-2222-4222-8222-222222222222');
set local role authenticated;
select is((select count(*) from public.folders), 1::bigint, 'Other account cannot list nested folders');
select lives_ok($$delete from public.folders where id='21000000-0000-4000-8000-000000000001'$$,
  'Foreign deletion affects zero rows');
reset role;
select is((select count(*) from public.folders where owner_id='11111111-1111-4111-8111-111111111111'), 3::bigint,
  'Foreign deletion retained hierarchy');
select lives_ok($$delete from auth.users where id='11111111-1111-4111-8111-111111111111'$$,
  'Account deletion still cascades a nested hierarchy');
select is((select count(*) from public.folders), 1::bigint, 'Account deletion keeps other owner folders');
select is((select count(*) from public.scripts), 1::bigint, 'Account deletion keeps other owner writing');
select * from finish();
rollback;
