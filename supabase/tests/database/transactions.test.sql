begin;
\ir fixtures.inc
select pg_temp.login('11111111-1111-4111-8111-111111111111');
set local role authenticated;

select is(pg_temp.write_script('{"title":"Updated","bpm":93,"beats_per_cue":0.5,"time_duration_ms":1234.5}'), 1::bigint, 'Save increments exactly one version');
select is((select title from public.scripts), 'Updated', 'Save changes metadata');
select is((select beats_per_cue::numeric from public.scripts), 0.5::numeric, 'Fractional beats survive');
select is((select time_duration_ms::numeric from public.scripts), 1234.5::numeric, 'Inactive decimal duration survives');
select results_eq('select text from public.script_lines order by position', array['Alpha',''], 'Blank cues are preserved');
select ok((select updated_at > created_at from public.scripts), 'Database owns updated timestamp');
select throws_ok($$select public.save_script('10000000-0000-4000-8000-000000000001',0,'{"title":"Stale"}','[]')$$,
  '40001', 'Stale script version', 'Stale save rejected');
select throws_ok($$select public.save_script('10000000-0000-4000-8000-000000000001',null,'{"title":"Recreate"}','[]')$$,
  '42501', null, 'Create cannot overwrite an existing ID');
select throws_ok($$select public.delete_script('10000000-0000-4000-8000-000000000001',null)$$, '40001', null, 'Delete requires expected version');
select throws_ok($$select public.delete_script('10000000-0000-4000-8000-000000000001',0)$$, '40001', null, 'Stale delete rejected');
select throws_ok($$select pg_temp.write_script('{"title":"Partial"}',
  '[{"id":"30000000-0000-4000-8000-000000000001","position":0,"text":"Changed"},
    {"id":"30000000-0000-4000-8000-000000000002","position":8,"text":"Invalid"}]')$$,
  '22023', null, 'Bad second cue rejects the entire replacement');
select is((select title from public.scripts), 'Updated', 'Failed save rolls metadata back');
select is((select version from public.scripts), 1::bigint, 'Failed save rolls version back');
select results_eq('select text from public.script_lines order by position', array['Alpha',''], 'Failed save rolls all cues back');
select throws_ok($$select pg_temp.write_script('{}',
  '[{"id":"30000000-0000-4000-8000-000000000001","position":0,"text":"A"},
    {"id":"30000000-0000-4000-8000-000000000001","position":1,"text":"B"}]')$$,
  '23505', null, 'Duplicate cue IDs rejected atomically');
select lives_ok($$select pg_temp.write_script('{}',
  '[{"id":"30000000-0000-4000-8000-000000000002","position":0,"text":"","beat_override":0.75,"duration_override_ms":1500.5},
    {"id":"30000000-0000-4000-8000-000000000001","position":1,"text":"Alpha"}]')$$, 'Atomic reorder keeps stable cue IDs and overrides');
select results_eq('select id::text from public.script_lines order by position',
  array['30000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000001'], 'Reorder persisted');
select is((select beat_override::numeric from public.script_lines where position=0), 0.75::numeric, 'Beat override survives reorder');
select lives_ok($$select pg_temp.write_script('{"text_type":"speech","default_mode":"time"}')$$, 'Speech switches atomically to time');
select is((select bpm from public.scripts), 93, 'Speech retains inactive BPM');
select lives_ok($$select pg_temp.write_script('{"text_type":"song","default_mode":"bpm"}')$$, 'Song switches atomically to BPM');
select is((select time_duration_ms::numeric from public.scripts), 1234.5::numeric, 'Song retains inactive time');
select throws_ok($$select pg_temp.write_script('{"default_mode":"time"}')$$, '23514', null, 'Song/time denied');
select throws_ok($$select pg_temp.write_script('{"text_type":"speech","default_mode":"bpm"}')$$, '23514', null, 'Speech/BPM denied');
select throws_ok($$select pg_temp.write_script('{"text_type":"timed-text"}')$$, '23514', null, 'Timed Text not enabled');
select throws_ok($$select pg_temp.write_script('{"created_at":"2000-01-01"}')$$, '22023', null, 'Client cannot set creation time');
select throws_ok($$select pg_temp.write_script('{"version":999}')$$, '22023', null, 'Client cannot set revision');
select throws_ok($$select pg_temp.write_script('{"title":null}')$$, '22023', null, 'Null required title rejected');
select throws_ok($$select pg_temp.write_script('{"title":"  "}')$$, '23514', null, 'Blank title rejected');
select throws_ok($$select pg_temp.write_script('{"bpm":"120"}')$$, '22023', null, 'Numeric strings are not coerced');
select throws_ok($$select pg_temp.write_script('{"favourite":"true"}')$$, '22023', null, 'Boolean strings are not coerced');
select throws_ok($$select pg_temp.write_script('{"beats_per_cue":"NaN"}')$$, '22023', null, 'Non-finite JSON strings rejected');
select throws_ok($$select pg_temp.write_script('{"bpm_start_offset_ms":9000000}')$$, '22023', null, 'Offset beyond script rejected');
select throws_ok($$select pg_temp.write_script('{"last_performed_at":"infinity"}')$$, '23514', null, 'Infinite rehearsal timestamp rejected');
select throws_ok($$select pg_temp.write_script('{"layout":"invalid"}')$$, '23514', null, 'Display enums validated');
select throws_ok($$select pg_temp.write_script('{"manual_start_cue_index":0.5}')$$, '22P02', null, 'Fractional start index rejected');
select throws_ok($$select pg_temp.write_script('{"bpm":90.5}')$$, '22P02', null, 'Fractional saved BPM rejected');
select throws_ok(format('select pg_temp.write_script(%L::jsonb)', jsonb_build_object('description',repeat('x',2000001))),
  '22023', null, 'Oversized payload rejected before mutation');
select throws_ok($$select pg_temp.write_script('{}','[{}]')$$, '22023', null, 'Missing cue fields rejected');
select throws_ok($$select pg_temp.write_script('{}','[{"id":"not-a-uuid","position":0,"text":"Bad"}]')$$, '22P02', null, 'Invalid cue UUID rejected');
select throws_ok($$select pg_temp.write_script('{}','[{"id":"30000000-0000-4000-8000-000000000001","position":0,"text":"Bad","owner_id":"x"}]')$$,
  '22023', null, 'Cue cannot override derived owner');
select throws_ok($$select pg_temp.write_script('{}','[{"id":"30000000-0000-4000-8000-000000000003","position":0,"text":"Stolen"}]')$$,
  '23505', null, 'Other script cue ID cannot be hijacked');
select lives_ok($$select pg_temp.write_script('{}','[]')$$, 'Empty script supported');
select is((select count(*) from public.script_lines), 0::bigint, 'Empty save really removes cues');
select lives_ok($$select public.save_script('10000000-0000-4000-8000-000000000003',null,'{"title":"New"}','[]')$$, 'Owner creates new script');
select is((select version from public.scripts where id='10000000-0000-4000-8000-000000000003'), 1::bigint, 'Creation returns first committed revision');
select is((select owner_id from public.scripts where id='10000000-0000-4000-8000-000000000003'),
  '11111111-1111-4111-8111-111111111111'::uuid, 'New owner is derived from authenticated identity');
select lives_ok($$select public.save_setlist('40000000-0000-4000-8000-000000000001',0,'Changed',
  '[{"id":"50000000-0000-4000-8000-000000000003","script_id":"10000000-0000-4000-8000-000000000003","position":0},
    {"id":"50000000-0000-4000-8000-000000000001","script_id":"10000000-0000-4000-8000-000000000001","position":1}]')$$,
  'Setlist replacement is atomic');
select is((select version from public.setlists), 1::bigint, 'Setlist version increments once');
select throws_ok($$select public.save_setlist('40000000-0000-4000-8000-000000000001',0,'Stale','[]')$$, '40001', null, 'Stale setlist save denied');
select throws_ok($$select public.save_setlist('40000000-0000-4000-8000-000000000001',1,'Partial',
  '[{"id":"50000000-0000-4000-8000-000000000003","script_id":"10000000-0000-4000-8000-000000000003","position":0},
    {"id":"50000000-0000-4000-8000-000000000001","script_id":"10000000-0000-4000-8000-000000000002","position":1}]')$$,
  '23503', null, 'Bad second setlist row rolls back the entire save');
select is((select name from public.setlists), 'Changed', 'Failed setlist save retains name');
select is((select count(*) from public.setlist_items), 2::bigint, 'Failed setlist save retains all items');
select throws_ok($$select public.delete_setlist('40000000-0000-4000-8000-000000000001',0)$$, '40001', null, 'Stale setlist deletion denied');
select lives_ok($$select public.delete_script('10000000-0000-4000-8000-000000000003',1)$$, 'Owner deletes own script');
select is((select count(*) from public.setlist_items), 1::bigint, 'Script deletion cascades to setlist references');
select is((select position from public.setlist_items), 0, 'Script deletion atomically compacts remaining item positions');
select is((select version from public.setlists), 2::bigint, 'Cascade invalidates stale setlist revision');
select lives_ok($$select public.save_setlist('40000000-0000-4000-8000-000000000001',2,'Compacted',
  '[{"id":"50000000-0000-4000-8000-000000000001","script_id":"10000000-0000-4000-8000-000000000001","position":0}]')$$,
  'Owner can compact positions after cascade');
select lives_ok($$select public.delete_setlist('40000000-0000-4000-8000-000000000001',3)$$, 'Owner deletes own setlist');
select is((select count(*) from public.scripts), 1::bigint, 'Deleting setlist keeps scripts');
select lives_ok($$delete from public.folders where id='20000000-0000-4000-8000-000000000001'$$, 'Deleting a folder safely unfiles scripts');
select ok((select folder_id is null from public.scripts), 'Folder deletion keeps script content unfiled');
reset role;

-- Direct privileged inserts prove constraints, independent of RPC validation.
select throws_ok(format('update public.scripts set bpm=%s where id=%L', value, '10000000-0000-4000-8000-000000000001'),
  '23514', null, 'Reject BPM outside bounds: ' || value) from unnest(array[0,301]) value;
select throws_ok(format('update public.scripts set beats_per_cue=%L::numeric where id=%L', value, '10000000-0000-4000-8000-000000000001'),
  '23514', null, 'Reject invalid beats: ' || value) from unnest(array['0','-1','NaN','Infinity','-Infinity','9007199254740992']) value;
select throws_ok(format('update public.scripts set time_duration_ms=%L::numeric where id=%L', value, '10000000-0000-4000-8000-000000000001'),
  '23514', null, 'Reject invalid duration: ' || value) from unnest(array['999.9','600000.1','NaN','Infinity','-Infinity']) value;
select lives_ok(format('update public.scripts set bpm=%s where id=%L', value, '10000000-0000-4000-8000-000000000001'),
  'Accept BPM boundary: ' || value) from unnest(array[1,300]) value;
select lives_ok(format('update public.scripts set time_duration_ms=%s where id=%L', value, '10000000-0000-4000-8000-000000000001'),
  'Accept duration boundary: ' || value) from unnest(array[1000,600000]) value;
select throws_ok($$update public.scripts set owner_id='22222222-2222-4222-8222-222222222222'
  where id='10000000-0000-4000-8000-000000000001'$$, '42501', null, 'Immutable ownership enforced even on elevated writes');
select lives_ok($$delete from auth.users where id='11111111-1111-4111-8111-111111111111'$$, 'Deleting account cascades all owned records');
select is((select count(*) from public.profiles), 1::bigint, 'Account cascade keeps other profile');
select is((select count(*) from public.user_preferences), 1::bigint, 'Account cascade keeps other preferences');
select is((select count(*) from public.scripts), 1::bigint, 'Account cascade keeps other scripts');
select is((select count(*) from public.devices), 1::bigint, 'Account cascade keeps other devices');
select is((select count(*) from private.device_credentials), 0::bigint, 'Account cascade removes hashes');
select * from finish();
rollback;
