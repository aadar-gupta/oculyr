begin;
\ir fixtures.inc
update auth.users set email_confirmed_at=clock_timestamp();
create temporary table connect_fixture(ticket jsonb,device jsonb);
insert into connect_fixture(ticket) select public.connect_create_pairing(
  decode(repeat('11',32),'hex'),decode(repeat('22',32),'hex'),'Test display');
create function pg_temp.pair_id() returns uuid language sql as $$
  select (ticket->>'id')::uuid from connect_fixture;
$$;
create function pg_temp.device_id() returns uuid language sql as $$
  select (device->>'id')::uuid from connect_fixture;
$$;

select ok(not has_table_privilege('authenticated','private.connect_budgets','select'),'budgets are private');
select ok(not has_function_privilege('anon','public.connect_budget(text,bytea)','execute'),'anonymous cannot reset budgets');
select ok(not has_function_privilege('authenticated','public.connect_account(uuid,text,uuid,bytea,text,uuid)','execute'),'clients cannot impersonate account RPCs');
select ok(has_function_privilege('service_role','public.connect_account(uuid,text,uuid,bytea,text,uuid)','execute'),'server can call narrow account RPC');
select is(public.connect_poll_pairing(pg_temp.pair_id(),decode(repeat('22',32),'hex'))->>'status','pending','proof can poll pending');
select throws_ok($q$select public.connect_poll_pairing(pg_temp.pair_id(),decode(repeat('23',32),'hex'))$q$,
  'P0002','Pairing unavailable','wrong proof learns no state');
select throws_ok($q$select public.connect_exchange(pg_temp.pair_id(),decode(repeat('22',32),'hex'),decode(repeat('33',32),'hex'))$q$,
  '40001','Approval required','cannot exchange before approval');
select is(public.connect_account('11111111-1111-4111-8111-111111111111','lookup',null,
  decode(repeat('11',32),'hex'))->>'name','Test display','verified account can inspect candidate');
update connect_fixture set device=public.connect_account('11111111-1111-4111-8111-111111111111',
  'approve',pg_temp.pair_id(),decode(repeat('11',32),'hex'));
select is((select device->>'state' from connect_fixture),'pending','approval is not yet paired');
select throws_ok($q$select public.connect_account('22222222-2222-4222-8222-222222222222','approve',
  pg_temp.pair_id(),decode(repeat('11',32),'hex'))$q$,'P0002','Pairing unavailable','other account cannot reclaim code');
select throws_ok($q$select public.connect_account('11111111-1111-4111-8111-111111111111','approve',
  pg_temp.pair_id(),decode(repeat('11',32),'hex'))$q$,'40001','Pairing cannot be approved','approval is single use');
select is(public.connect_poll_pairing(pg_temp.pair_id(),decode(repeat('22',32),'hex'))->>'status','approved','device sees approval through proof');
select is(public.connect_exchange(pg_temp.pair_id(),decode(repeat('22',32),'hex'),
  decode(repeat('33',32),'hex'))->>'state','paired','exchange activates credential');
select throws_ok($q$select public.connect_exchange(pg_temp.pair_id(),decode(repeat('22',32),'hex'),
  decode(repeat('44',32),'hex'))$q$,'40001','Pairing consumed','exchange cannot be replayed');
select is(public.connect_device_request(decode(repeat('33',32),'hex'),'me')->>'owner_id',
  '11111111-1111-4111-8111-111111111111','credential derives owner');
select is(jsonb_array_length(public.connect_device_request(decode(repeat('33',32),'hex'),'scripts')->'items'),1,'library cannot read other owner');
select is(jsonb_array_length(public.connect_device_request(decode(repeat('33',32),'hex'),'script',
  '10000000-0000-4000-8000-000000000001')->'cues'),2,'download includes all cues');
select is(public.connect_device_request(decode(repeat('33',32),'hex'),'script',
  '10000000-0000-4000-8000-000000000001')->'cues'->1->>'text','','blank cue preserved');
select throws_ok($q$select public.connect_device_request(decode(repeat('33',32),'hex'),'script',
  '10000000-0000-4000-8000-000000000002')$q$,'P0002','Script unavailable','foreign script indistinguishable from missing');
select throws_ok($q$select public.connect_save_defaults(decode(repeat('33',32),'hex'),
  '10000000-0000-4000-8000-000000000001',0,'time','{}')$q$,'22023','Incomplete preset','partial presets rejected');
select throws_ok($q$select public.connect_save_defaults(decode(repeat('33',32),'hex'),
  '10000000-0000-4000-8000-000000000001',0,'bpm','{"owner_id":1}')$q$,
  '22023','Unknown field or invalid JSON value type','forged owner rejected');
select is(public.connect_save_defaults(decode(repeat('33',32),'hex'),
  '10000000-0000-4000-8000-000000000001',0,'bpm',
  '{"bpm":94,"beats_per_cue":0.5,"bpm_countdown_beats":0,"bpm_start_offset_ms":0}')
  ->'script'->>'version','1','default save increments version');
select is((select time_duration_ms::text from public.scripts where id='10000000-0000-4000-8000-000000000001'),
  '4000','inactive time preset retained');
select throws_ok($q$select public.connect_save_defaults(decode(repeat('33',32),'hex'),
  '10000000-0000-4000-8000-000000000001',0,'bpm',
  '{"bpm":95,"beats_per_cue":4,"bpm_countdown_beats":0,"bpm_start_offset_ms":0}')$q$,
  '40001','Stale version','stale device cannot overwrite Studio change');
select throws_ok($q$select public.connect_save_defaults(decode(repeat('33',32),'hex'),
  '10000000-0000-4000-8000-000000000001',1,'time',
  '{"time_duration_ms":5000,"time_countdown_ms":0,"time_start_offset_ms":0}')$q$,
  '22023','Unavailable mode','Song cannot select Time');
select is(public.connect_device_request(decode(repeat('33',32),'hex'),'rotate',null,null,
  decode(repeat('44',32),'hex'))->>'state','paired','credential rotates atomically');
select throws_ok($q$select public.connect_device_request(decode(repeat('33',32),'hex'),'me')$q$,
  '28000','Device authorization required','old credential immediately denied');
select is(public.connect_account('11111111-1111-4111-8111-111111111111','revoke',pg_temp.device_id())->>'state',
  'revoked','account revokes own device');
select throws_ok($q$select public.connect_device_request(decode(repeat('44',32),'hex'),'me')$q$,
  '28000','Device authorization required','revoked credential denied');
select throws_ok($q$select public.connect_account('22222222-2222-4222-8222-222222222222','revoke',pg_temp.device_id())$q$,
  'P0002','Device unavailable','cannot revoke other owner');
update auth.users set email_confirmed_at=null where id='22222222-2222-4222-8222-222222222222';
select throws_ok($q$select public.connect_account('22222222-2222-4222-8222-222222222222','devices')$q$,
  '42501','Verified account required','unconfirmed accounts denied');
update auth.users set email_confirmed_at=clock_timestamp(),is_anonymous=true
  where id='22222222-2222-4222-8222-222222222222';
select throws_ok($q$select public.connect_account('22222222-2222-4222-8222-222222222222','devices')$q$,
  '42501','Verified account required','anonymous Auth accounts denied');

select is(public.connect_budget('start-source',decode(repeat('55',32),'hex')),0,'first budget attempt accepted');
select public.connect_budget('start-source',decode(repeat('55',32),'hex')) from generate_series(1,4);
select ok(public.connect_budget('start-source',decode(repeat('55',32),'hex'))>0,'source budget enforced');
select throws_ok($q$select public.connect_poll_pairing(pg_temp.pair_id(),decode(repeat('23',32),'hex'))$q$,
  'P0002','Pairing unavailable','failed authorization after budget');
select is((select max(hits) from private.connect_budgets where subject=decode(repeat('55',32),'hex')),6,
  'failed operation did not roll back consumed budget');
insert into private.pairing_requests(code_hash,proof_hash,created_at,expires_at)
  values (decode(repeat('66',32),'hex'),decode(repeat('77',32),'hex'),
    clock_timestamp()-interval '2 minutes',clock_timestamp()-interval '1 minute');
select throws_ok($q$select public.connect_poll_pairing((select id from private.pairing_requests
  where code_hash=decode(repeat('66',32),'hex')),decode(repeat('77',32),'hex'))$q$,
  'P0410','Pairing expired','expiry enforced');
select * from finish();
rollback;
