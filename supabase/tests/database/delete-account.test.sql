begin;
\ir fixtures.inc
select ok(not has_function_privilege('anon','public.delete_own_account(uuid)','execute'),'anonymous deletion denied');
insert into public.folders(owner_id, name, parent_id)
 select owner_id,'Nested',id from public.folders where name='A folder';
insert into public.user_sports_preferences(owner_id) values ('11111111-1111-4111-8111-111111111111');
update private.pairing_requests set approved_owner_id='11111111-1111-4111-8111-111111111111',
  device_id='60000000-0000-4000-8000-000000000001',approved_at=now();
insert into private.session_handoffs(owner_id,attachment_kind,code_hash,proof_hash,state,snapshot,created_at,expires_at)
 values ('11111111-1111-4111-8111-111111111111','account',decode(repeat('31',32),'hex'),
   decode(repeat('32',32),'hex'),'ready','{}',now(),now()+interval '5 minutes');
insert into private.session_offers(id,owner_id,script_id,script_version,claim_hash,snapshot,created_at,expires_at)
 select gen_random_uuid(),owner_id,id,version,decode(repeat('33',32),'hex'),'{}',now(),now()+interval '5 minutes'
 from public.scripts where title='A script';
insert into auth.sessions(id,user_id,created_at) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111',now()-interval '5 minutes');
insert into private.glasses_connections(id,owner_id,name,credential_hash) values
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','11111111-1111-4111-8111-111111111111','Test',decode(repeat('12',32),'hex'));
insert into private.glasses_pairings(owner_id,connection_id,name,created_at,expires_at,exchanged_at)
 select owner_id,id,name,now(),now()+interval '5 minutes',now() from private.glasses_connections;
set local role authenticated;
select pg_temp.login('11111111-1111-4111-8111-111111111111');
select throws_ok('select public.delete_own_account(auth.uid())','42501',null,'missing session rejected');
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","session_id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","amr":[{"method":"password"}]}';
select throws_ok('select public.delete_own_account(auth.uid())','42501',null,'stale session rejected');
reset role;
update auth.sessions set created_at=now() where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
set local role authenticated;
select throws_ok('select public.delete_own_account(auth.uid())','42501',null,'unverified account rejected');
reset role;
update auth.users set email_confirmed_at=now() where id=auth.uid();
set local role authenticated;
select throws_ok($q$select public.delete_own_account('22222222-2222-4222-8222-222222222222')$q$,'42501',null,'cannot target another account');
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","session_id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","amr":[{"method":"recovery"}]}';
select throws_ok('select public.delete_own_account(auth.uid())','42501',null,'recovery session denied');
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","session_id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","amr":[{"method":"password"}]}';
select ok(public.delete_own_account(auth.uid()),'verified owner deleted');
select throws_ok('select public.delete_own_account(auth.uid())','42501',null,'replay rejected');
reset role;
select is_empty('select id from auth.users where id=auth.uid()','auth removed');
select is_empty('select id from public.profiles where id=auth.uid()','profile removed');
select is_empty(format('select 1 from %s where %I=auth.uid()', t, col), t || ' removed')
 from (values ('auth.sessions','user_id'),('private.email_consent','owner_id'),('public.user_preferences','owner_id'),('public.folders','owner_id'),
 ('public.user_sports_preferences','owner_id'),('private.pairing_requests','approved_owner_id'),
 ('private.session_offers','owner_id'),('private.session_handoffs','owner_id'),
 ('public.scripts','owner_id'),('public.script_lines','owner_id'),('public.devices','owner_id'),
 ('private.device_credentials','owner_id'),('private.glasses_connections','owner_id'),('private.glasses_pairings','owner_id')) x(t,col);
select is((select count(*) from public.scripts where owner_id='22222222-2222-4222-8222-222222222222'),1::bigint,'other account preserved');
select * from finish();
rollback;
