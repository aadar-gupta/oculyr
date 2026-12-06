begin;
\ir fixtures.inc

select is((select display_name from public.profiles where id = '11111111-1111-4111-8111-111111111111'), 'Owner A', 'Auth bootstrap creates profile');
select is((select display_name from public.profiles where id = '22222222-2222-4222-8222-222222222222'), '', 'Malformed display metadata cannot block signup');
select is((select count(*) from public.user_preferences), 2::bigint, 'Auth bootstrap creates preferences');
select ok(relrowsecurity, 'RLS enabled: ' || n.nspname || '.' || c.relname)
  from pg_class c join pg_namespace n on c.relnamespace = n.oid
  where n.nspname in ('public','private') and c.relkind = 'r';
select ok(not has_schema_privilege('authenticated','private','usage'), 'Private schema is inaccessible');
select ok(not has_schema_privilege('anon','public','create'), 'Anonymous cannot create shadow objects');
select ok(not has_schema_privilege('authenticated','public','create'), 'Authenticated cannot create shadow objects');
select ok(p.proconfig @> array['search_path=""'], 'Elevated function fixes search_path: ' || p.proname)
  from pg_proc p join pg_namespace n on p.pronamespace = n.oid
  where n.nspname in ('public','private') and p.prosecdef;
select ok(not has_function_privilege('anon', p.oid, 'execute'), 'No anonymous elevated execution: ' || p.proname)
  from pg_proc p join pg_namespace n on p.pronamespace = n.oid
  where n.nspname in ('public','private') and p.prosecdef;
select ok(not has_function_privilege('authenticated', p.oid, 'execute'), 'No client private execution: ' || p.proname)
  from pg_proc p join pg_namespace n on p.pronamespace = n.oid where n.nspname = 'private';

set local role anon;
select throws_ok(format('insert into public.%I default values', t), '42501', null, 'Anonymous insert denied: ' || t)
  from unnest(array['profiles','user_preferences','folders','scripts','script_lines','setlists','setlist_items','devices']) t;
select throws_ok(format('select * from public.%I', t), '42501', null, 'Anonymous read denied: ' || t)
  from unnest(array['profiles','user_preferences','folders','scripts','script_lines','setlists','setlist_items','devices']) t;
select throws_ok(format('delete from public.%I', t), '42501', null, 'Anonymous delete denied: ' || t)
  from unnest(array['profiles','user_preferences','folders','scripts','script_lines','setlists','setlist_items','devices']) t;
select throws_ok(format('update public.%I set %I = %I', t, col, col), '42501', null, 'Anonymous update denied: ' || t)
  from (values ('profiles','display_name'),('user_preferences','theme'),('folders','name'),('scripts','title'),
    ('script_lines','text'),('setlists','name'),('setlist_items','position'),('devices','name')) x(t,col);
select throws_ok($$select public.save_script(gen_random_uuid(),null,'{"title":"Anon"}','[]')$$, '42501', null, 'Anonymous RPC denied');
select throws_ok($$select * from private.pairing_requests$$, '42501', null, 'Anonymous pairing read denied');
select throws_ok($$select * from private.device_credentials$$, '42501', null, 'Anonymous hash read denied');

reset role;
select pg_temp.login('11111111-1111-4111-8111-111111111111');
set local role authenticated;
select results_eq(format('select count(*) from public.%I', t), array[1::bigint], 'Only own row visible: ' || t)
  from unnest(array['profiles','user_preferences','folders','scripts','setlists','setlist_items','devices']) t;
select results_eq('select count(*) from public.script_lines', array[2::bigint], 'Only own cues visible');
select lives_ok($$update public.profiles set display_name = 'Edited'$$, 'Owner edits own display name');
select is((select display_name from public.profiles), 'Edited', 'Profile update actually changed own row');
select lives_ok($$update public.user_preferences set theme = 'light'$$, 'Owner edits own preferences');
select is((select theme from public.user_preferences), 'light', 'Preference update actually changed own row');
select lives_ok($$insert into public.folders(id,name) values ('20000000-0000-4000-8000-000000000003','New')$$, 'Owner creates own folder');
select lives_ok($$update public.folders set name='Renamed' where id='20000000-0000-4000-8000-000000000003'$$, 'Owner renames own folder');
select is((select name from public.folders where id='20000000-0000-4000-8000-000000000003'), 'Renamed', 'Rename has effect');
select lives_ok($$delete from public.folders where id='20000000-0000-4000-8000-000000000003'$$, 'Owner deletes own folder');
select throws_ok($$insert into public.folders(owner_id,name) values ('22222222-2222-4222-8222-222222222222','Forged')$$, '42501', null, 'Forged folder owner denied');
select throws_ok($$update public.folders set owner_id='22222222-2222-4222-8222-222222222222'$$, '42501', null, 'Ownership transfer denied');
select throws_ok($$update public.profiles set id='22222222-2222-4222-8222-222222222222'$$, '42501', null, 'Profile identity mutation denied');
select throws_ok($$update public.scripts set title='Bypass'$$, '42501', null, 'Direct script writes denied');
select throws_ok($$delete from public.script_lines$$, '42501', null, 'Direct cue deletes denied');
select throws_ok($$truncate public.scripts cascade$$, '42501', null, 'TRUNCATE cannot bypass RLS');
select throws_ok($$select public.save_script('10000000-0000-4000-8000-000000000002',0,'{}','[]')$$, '42501', 'Script unavailable', 'Other owner script update denied');
select throws_ok($$select public.delete_script('10000000-0000-4000-8000-000000000002',0)$$, '42501', null, 'Other owner script delete denied');
select throws_ok($$select public.save_setlist('40000000-0000-4000-8000-000000000002',0,'Stolen','[]')$$, '42501', null, 'Other owner setlist update denied');
select throws_ok($$select public.delete_setlist('40000000-0000-4000-8000-000000000002',0)$$, '42501', null, 'Other owner setlist delete denied');
select throws_ok($$select pg_temp.write_script('{"owner_id":"22222222-2222-4222-8222-222222222222"}')$$, '22023', null, 'RPC rejects input ownership');
select throws_ok($$select pg_temp.write_script('{"folder_id":"20000000-0000-4000-8000-000000000002"}')$$, '23503', null, 'Cross-owner folder FK denied through RPC');
select throws_ok($$select public.save_setlist('40000000-0000-4000-8000-000000000001',0,'Forged',
  '[{"id":"50000000-0000-4000-8000-000000000001","script_id":"10000000-0000-4000-8000-000000000002","position":0}]')$$,
  '23503', null, 'Cross-owner setlist script denied');
select throws_ok($$select * from private.device_credentials$$, '42501', null, 'Signed-in user cannot read hashes');
select throws_ok($$select * from private.pairing_requests$$, '42501', null, 'Signed-in user cannot read proofs');
select throws_ok($$update public.devices set revoked_at=null$$, '42501', null, 'User cannot clear revocation directly');
select throws_ok($$update public.devices set last_seen_at=now()$$, '42501', null, 'User cannot forge last-seen');
select throws_ok($$insert into public.devices(owner_id,name) values (auth.uid(),'Forged')$$, '42501', null, 'User cannot issue devices');
select throws_ok($$select public.revoke_device('60000000-0000-4000-8000-000000000002')$$, '42501', null, 'Cross-user revocation denied');
select ok((public.revoke_device('60000000-0000-4000-8000-000000000001')).revoked_at is not null, 'Owner revokes own device');
select lives_ok($$update public.devices set name='My glasses'$$, 'Owner can rename own device');
select is((select name from public.devices), 'My glasses', 'Device rename takes effect');
select throws_ok(format('insert into public.%I default values', t), '42501', null, 'Direct client insertion denied: ' || t)
  from unnest(array['profiles','user_preferences','scripts','script_lines','setlists','setlist_items','devices']) t;
select throws_ok(format('delete from public.%I', t), '42501', null, 'Direct client deletion denied: ' || t)
  from unnest(array['profiles','user_preferences','scripts','setlists','setlist_items','devices']) t;
select lives_ok($$update public.profiles set display_name='Hacked' where id='22222222-2222-4222-8222-222222222222'$$, 'Invisible update affects no other owner');
reset role;
select is((select display_name from public.profiles where id='22222222-2222-4222-8222-222222222222'), '', 'Cross-user update changed no data');
select throws_ok($$insert into public.script_lines(id,owner_id,script_id,position,text) values
  (gen_random_uuid(),'11111111-1111-4111-8111-111111111111','10000000-0000-4000-8000-000000000002',2,'Forged')$$,
  '23503', null, 'Composite cue FK enforces ownership even for privileged insertion');
select throws_ok($$insert into private.device_credentials(device_id,owner_id,credential_hash) values
  ('60000000-0000-4000-8000-000000000002','11111111-1111-4111-8111-111111111111',decode(repeat('12',32),'hex'))$$,
  '23503', null, 'Credential device ownership is consistent');
select pg_temp.login(null);
set local role authenticated;
select is((select count(*) from public.scripts), 0::bigint, 'No identity cannot read scripts');
select throws_ok($$select public.save_script(gen_random_uuid(),null,'{"title":"No identity"}','[]')$$,
  '42501', 'Authentication required', 'No identity cannot call elevated RPC');
reset role;
select pg_temp.login('22222222-2222-4222-8222-222222222222');
set local role authenticated;
select is((select title from public.scripts), 'B script', 'Second user sees their own records');
select is((select text from public.script_lines), 'Other', 'Second user sees only their own cues');
select * from finish();
rollback;
