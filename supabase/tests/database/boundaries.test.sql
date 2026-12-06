begin;
\ir fixtures.inc
select throws_ok($$insert into public.script_lines(id,owner_id,script_id,position,text) values
  (gen_random_uuid(),'11111111-1111-4111-8111-111111111111','10000000-0000-4000-8000-000000000001',0,'Duplicate')$$,
  '23505', null, 'Duplicate positions rejected');
select lives_ok($$update public.script_lines set position=1-position where script_id='10000000-0000-4000-8000-000000000001'$$,
  'Deferrable uniqueness permits an atomic position swap');
select results_eq($$select text from public.script_lines where script_id='10000000-0000-4000-8000-000000000001' order by position$$,
  array['','Alpha'], 'Swap really persisted');
select throws_ok($$update public.scripts set beats_per_cue='1e-1000'::numeric$$, '22003', null, 'JavaScript numeric underflow rejected');
select throws_ok($$update public.scripts set bpm_countdown_beats='1e-1000'::numeric$$, '22003', null, 'Countdown underflow rejected');
select throws_ok($$update public.scripts set time_start_offset_ms=-1$$, '23514', null, 'Negative offset rejected');
select throws_ok($$update public.scripts set show_progress=null$$, '23502', null, 'Null display boolean rejected');
select throws_ok($$update public.scripts set text_size='tiny'$$, '23514', null, 'Invalid display size rejected');
select throws_ok($$insert into private.device_credentials(device_id,owner_id,credential_hash) values
  ('60000000-0000-4000-8000-000000000002','22222222-2222-4222-8222-222222222222',decode('ab','hex'))$$,
  '23514', null, 'Invalid digest length rejected');
select throws_ok($$insert into private.pairing_requests(code_hash,proof_hash,expires_at) values
  (decode(repeat('12',32),'hex'),decode(repeat('34',32),'hex'),now()+interval '11 minutes')$$,
  '23514', null, 'Pairing schema limits expiration window');
select throws_ok($$insert into private.pairing_requests(code_hash,proof_hash,expires_at,device_id,approved_owner_id,approved_at) values
  (decode(repeat('12',32),'hex'),decode(repeat('34',32),'hex'),now()+interval '5 minutes',
  '60000000-0000-4000-8000-000000000002','11111111-1111-4111-8111-111111111111',now())$$,
  '23503', null, 'Pairing schema enforces owner-consistent device references');
select lives_ok($$insert into auth.users(id,raw_user_meta_data) values
  ('44444444-4444-4444-8444-444444444444',jsonb_build_object('display_name',repeat('x',500)))$$,
  'Oversized display metadata cannot block signup');
select is((select length(display_name) from public.profiles where id='44444444-4444-4444-8444-444444444444'), 200, 'Bootstrap bounds display metadata');
select ok((select not exists(select 1 from information_schema.columns where table_schema='public' and column_name in ('proof_hash','credential_hash','code_hash'))),
  'No secret digest fields are in exposed tables');
select pg_temp.login('11111111-1111-4111-8111-111111111111');
set local role authenticated;
select throws_ok($$select pg_temp.write_script('{}',(select jsonb_agg(jsonb_build_object(
  'id',gen_random_uuid(),'position',i,'text','')) from generate_series(0,5000) i))$$,
  '22023', null, 'Cue count bound enforced');
select throws_ok($$select pg_temp.write_script('{}',jsonb_build_array(jsonb_build_object(
  'id',gen_random_uuid(),'position',0,'text',repeat('x',20001))))$$, '23514', null, 'Individual cue text bound enforced');
select is((select version from public.scripts), 0::bigint, 'Boundary failures leave version intact');
select ok((public.revoke_device('60000000-0000-4000-8000-000000000001')).revoked_at is not null, 'Revocation succeeds');
select is((public.revoke_device('60000000-0000-4000-8000-000000000001')).revoked_at,
  (select revoked_at from public.devices), 'Revocation is idempotent');
reset role;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","is_anonymous":true}',true);
set local role authenticated;
select throws_ok($$select public.save_script(gen_random_uuid(),null,'{"title":"Anonymous Auth user"}','[]')$$,
  '42501', 'Authentication required', 'Anonymous Auth accounts cannot use elevated persistence');
reset role;
select * from finish();
rollback;
