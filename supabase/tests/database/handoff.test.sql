begin;
\ir fixtures.inc
update auth.users set email_confirmed_at=clock_timestamp();
create temporary table handoff_fixture(ticket jsonb,payload jsonb);
insert into handoff_fixture(ticket) select public.handoff_create(decode(repeat('11',32),'hex'),decode(repeat('22',32),'hex'));
create function pg_temp.handoff_id() returns uuid language sql as $$ select (ticket->>'id')::uuid from handoff_fixture; $$;
create function pg_temp.attach_handoff() returns jsonb language sql as $$
  select public.handoff_account('11111111-1111-4111-8111-111111111111','attach',pg_temp.handoff_id(),
    decode(repeat('11',32),'hex'),'10000000-0000-4000-8000-000000000001',0);
$$;
select ok((select relrowsecurity from pg_class where oid='private.session_handoffs'::regclass),'handoff RLS enabled');
select ok(not has_table_privilege('anon','private.session_handoffs','select'),'no anonymous snapshot read');
select ok(not has_table_privilege('authenticated','private.session_handoffs','select,insert,update,delete'),'no user snapshot access');
select ok(not has_function_privilege('authenticated','public.handoff_account(uuid,text,uuid,bytea,uuid,bigint)','execute'),'no client impersonation RPC');
select ok(not has_function_privilege('anon','public.handoff_receive(uuid,bytea,text)','execute'),'no direct consume RPC');
select ok(not has_function_privilege('authenticated','public.handoff_create(bytea,bytea)','execute'),'no direct request RPC');
select ok(not has_function_privilege('authenticated','public.handoff_budget(text,bytea)','execute'),'no client budget bypass');
select ok(not has_function_privilege('authenticated','public.handoff_status(uuid,uuid)','execute'),'no client status impersonation');
select ok(not has_function_privilege('anon','public.handoff_status(uuid,uuid)','execute'),'no anonymous status');
select ok(has_function_privilege('service_role','public.handoff_status(uuid,uuid)','execute'),'service may read owner status');
select throws_ok($q$select public.handoff_status('11111111-1111-4111-8111-111111111111',pg_temp.handoff_id())$q$,
  'P0002','Handoff unavailable','waiting public locator is not owner management authority');
select ok(has_function_privilege('service_role','public.handoff_receive(uuid,bytea,text)','execute'),'server-only consume allowed');
select throws_ok($q$select public.handoff_create(null,decode(repeat('22',32),'hex'))$q$,'22023','Invalid handoff','invalid digests rejected');
select is(public.handoff_receive(pg_temp.handoff_id(),decode(repeat('22',32),'hex'),'poll')->>'status','waiting','proof sees waiting state');
select throws_ok($q$select public.handoff_receive(pg_temp.handoff_id(),decode(repeat('23',32),'hex'),'poll')$q$,
  'P0002','Handoff unavailable','wrong proof gets no state');
select throws_ok($q$select public.handoff_receive(pg_temp.handoff_id(),decode(repeat('22',32),'hex'),'consume')$q$,
  '40001','Text not ready','cannot consume before attachment');
select is(public.handoff_account('11111111-1111-4111-8111-111111111111','lookup',null,decode(repeat('11',32),'hex'))->>'id',
  pg_temp.handoff_id()::text,'verified user can look up public code');
select throws_ok($q$select public.handoff_account('22222222-2222-4222-8222-222222222222','attach',pg_temp.handoff_id(),
  decode(repeat('11',32),'hex'),'10000000-0000-4000-8000-000000000001',0)$q$,'P0002','Script unavailable','cannot attach another owner text');
select throws_ok($q$select public.handoff_account('11111111-1111-4111-8111-111111111111','attach',pg_temp.handoff_id(),
  decode(repeat('11',32),'hex'),'10000000-0000-4000-8000-000000000001',99)$q$,'40001','Stale version','requires reviewed saved version');
select throws_ok($q$select public.handoff_account('11111111-1111-4111-8111-111111111111','attach',
  '99999999-9999-4999-8999-999999999999',decode(repeat('11',32),'hex'),'10000000-0000-4000-8000-000000000001',0)$q$,
  '40001','Handoff changed','reviewed request id must match code');
select is(pg_temp.attach_handoff()->>'scriptId','10000000-0000-4000-8000-000000000001','attaches exactly selected text');
select is(public.handoff_status('11111111-1111-4111-8111-111111111111',pg_temp.handoff_id())->>'state','ready','lost attach response reconciles ready');
select is((select count(*)::integer from jsonb_object_keys(public.handoff_status('11111111-1111-4111-8111-111111111111',pg_temp.handoff_id()))),3,'status contains only three public metadata fields');
select throws_ok($q$select public.handoff_status('22222222-2222-4222-8222-222222222222',pg_temp.handoff_id())$q$,
  'P0002','Handoff unavailable','foreign owner gets no status');
select is(public.handoff_receive(pg_temp.handoff_id(),decode(repeat('22',32),'hex'),'poll')->>'status','ready','ready poll contains no text');
select is((select count(*) from public.devices),2::bigint,'handoff creates no device');
select is((select count(*) from private.device_credentials),1::bigint,'handoff creates no bearer credential');
select throws_ok($q$select pg_temp.attach_handoff()$q$,'P0002','Handoff unavailable','attachment is single-use');
select throws_ok($q$select public.handoff_account('22222222-2222-4222-8222-222222222222','cancel',pg_temp.handoff_id())$q$,
  'P0002','Handoff unavailable','different owner cannot cancel attached snapshot');
update public.scripts set title='New Studio version' where id='10000000-0000-4000-8000-000000000001';
update public.script_lines set text='Changed after send' where id='30000000-0000-4000-8000-000000000001';
update handoff_fixture set payload=public.handoff_receive(pg_temp.handoff_id(),decode(repeat('22',32),'hex'),'consume');
select is(public.handoff_status('11111111-1111-4111-8111-111111111111',pg_temp.handoff_id())->>'state','consumed','lost consume is not falsely cancelled');
select is((select payload->'script'->>'title' from handoff_fixture),'A script','snapshot retains sent version');
select is((select payload->'cues'->0->>'text' from handoff_fixture),'Alpha','snapshot retains sent cues');
select is((select payload->'cues'->1->>'text' from handoff_fixture),'','blank cue survives');
select is((select payload->'script'->>'time_duration_ms' from handoff_fixture),'4000','inactive settings retained');
select is((select jsonb_array_length(payload->'cues') from handoff_fixture),2,'full ordered snapshot');
select ok((select snapshot is null and code_hash is null and proof_hash is null and state='consumed'
  from private.session_handoffs where id=pg_temp.handoff_id()),'consumption erases snapshot and reusable authority');
select throws_ok($q$select public.handoff_receive(pg_temp.handoff_id(),decode(repeat('22',32),'hex'),'consume')$q$,
  'P0002','Handoff unavailable','cannot replay consumed proof');
select throws_ok($q$select public.handoff_account('11111111-1111-4111-8111-111111111111','cancel',pg_temp.handoff_id())$q$,
  '40001','Handoff no longer pending','cannot pretend to recall delivered data');

update handoff_fixture set ticket=public.handoff_create(decode(repeat('11',32),'hex'),decode(repeat('22',32),'hex'));
select is(public.handoff_receive(pg_temp.handoff_id(),decode(repeat('22',32),'hex'),'cancel')->>'status','cancelled','receiver cancels waiting request');
select throws_ok($q$select public.handoff_account('11111111-1111-4111-8111-111111111111','lookup',null,decode(repeat('11',32),'hex'))$q$,
  'P0002','Handoff unavailable','cancelled code unavailable');
update handoff_fixture set ticket=public.handoff_create(decode(repeat('11',32),'hex'),decode(repeat('22',32),'hex'));
select public.handoff_account('11111111-1111-4111-8111-111111111111','attach',pg_temp.handoff_id(),decode(repeat('11',32),'hex'),
  '10000000-0000-4000-8000-000000000001',(select version from public.scripts where id='10000000-0000-4000-8000-000000000001'));
select is(public.handoff_account('11111111-1111-4111-8111-111111111111','cancel',pg_temp.handoff_id())->>'status','cancelled','sender cancels pending delivery');
select is(public.handoff_account('11111111-1111-4111-8111-111111111111','cancel',pg_temp.handoff_id())->>'status','cancelled','sender cancellation acknowledgment is idempotent');
select is(public.handoff_status('11111111-1111-4111-8111-111111111111',pg_temp.handoff_id())->>'state','cancelled','lost cancellation reconciles actual state');
select ok((select snapshot is null and proof_hash is null and code_hash is null from private.session_handoffs where id=pg_temp.handoff_id()),'cancelled private payload erased');

update handoff_fixture set ticket=public.handoff_create(decode(repeat('11',32),'hex'),decode(repeat('22',32),'hex'));
select public.handoff_account('11111111-1111-4111-8111-111111111111','attach',pg_temp.handoff_id(),decode(repeat('11',32),'hex'),
  '10000000-0000-4000-8000-000000000001',(select version from public.scripts where id='10000000-0000-4000-8000-000000000001'));
update private.session_handoffs set created_at=clock_timestamp()-interval '2 minutes',expires_at=clock_timestamp()-interval '1 minute' where id=pg_temp.handoff_id();
select is(public.handoff_status('11111111-1111-4111-8111-111111111111',pg_temp.handoff_id())->>'state','expired','status rechecks expiry without a sweep');
select ok((select snapshot is null and proof_hash is null and code_hash is null from private.session_handoffs where id=pg_temp.handoff_id()),'status clears expired authority');

update handoff_fixture set ticket=public.handoff_create(decode(repeat('11',32),'hex'),decode(repeat('22',32),'hex'));
update private.session_handoffs set created_at=clock_timestamp()-interval '2 minutes',expires_at=clock_timestamp()-interval '1 minute' where id=pg_temp.handoff_id();
select throws_ok($q$select public.handoff_receive(pg_temp.handoff_id(),decode(repeat('22',32),'hex'),'poll')$q$,'P0410','Handoff expired','server expiry enforced');
select is(public.handoff_budget('start-source',decode(repeat('aa',32),'hex')),0,'first budget allowed');
select ok((select state='expired' and snapshot is null and proof_hash is null and code_hash is null from private.session_handoffs where id=pg_temp.handoff_id()),'bounded sweep clears expired authority');
select public.handoff_budget('start-source',decode(repeat('aa',32),'hex')) from generate_series(1,4);
select ok(public.handoff_budget('start-source',decode(repeat('aa',32),'hex'))>0,'durable source budget enforced');
select throws_ok($q$select public.handoff_budget('arbitrary',decode(repeat('aa',32),'hex'))$q$,'22023','Invalid budget','unknown budgets denied');
select throws_ok($q$select public.handoff_receive(pg_temp.handoff_id(),null,'arbitrary')$q$,'22023','Invalid operation','no extra receive capabilities');
select throws_ok($q$select public.handoff_account('11111111-1111-4111-8111-111111111111','scripts')$q$,'22023','Invalid operation','no owner-wide library action');
update auth.users set email_confirmed_at=null where id='22222222-2222-4222-8222-222222222222';
select throws_ok($q$select public.handoff_account('22222222-2222-4222-8222-222222222222','lookup',null,decode(repeat('11',32),'hex'))$q$,
  '42501','Verified account required','unconfirmed account denied');
update auth.users set email_confirmed_at=clock_timestamp(),is_anonymous=true where id='22222222-2222-4222-8222-222222222222';
select throws_ok($q$select public.handoff_account('22222222-2222-4222-8222-222222222222','lookup',null,decode(repeat('11',32),'hex'))$q$,
  '42501','Verified account required','anonymous Auth account denied');

insert into public.scripts(id,owner_id,title) values ('10000000-0000-4000-8000-000000000003','11111111-1111-4111-8111-111111111111','Oversized snapshot');
insert into public.script_lines(id,owner_id,script_id,position,text)
  select gen_random_uuid(),'11111111-1111-4111-8111-111111111111','10000000-0000-4000-8000-000000000003',n,repeat('a',20000) from generate_series(0,220) n;
update handoff_fixture set ticket=public.handoff_create(decode(repeat('11',32),'hex'),decode(repeat('22',32),'hex'));
select throws_ok($q$select public.handoff_account('11111111-1111-4111-8111-111111111111','attach',pg_temp.handoff_id(),decode(repeat('11',32),'hex'),
  '10000000-0000-4000-8000-000000000003',0)$q$,'54000','Document too large','oversized snapshots rejected before consumption');
select is((select state from private.session_handoffs where id=pg_temp.handoff_id()),'waiting','failed attachment rolls back');
select * from finish();
rollback;
