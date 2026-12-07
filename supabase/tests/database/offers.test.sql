begin;
\ir fixtures.inc
update auth.users set email_confirmed_at=clock_timestamp();
create temporary table offer_fixture(info jsonb,payload jsonb);
create function pg_temp.issue_offer(key uuid,hash text) returns jsonb language sql as $$
  select public.offer_create('11111111-1111-4111-8111-111111111111',key,
    '10000000-0000-4000-8000-000000000001',
    (select version from public.scripts where id='10000000-0000-4000-8000-000000000001'),decode(repeat(hash,32),'hex'));
$$;
insert into offer_fixture(info) select pg_temp.issue_offer('70000000-0000-4000-8000-000000000001','11');
select ok((select relrowsecurity from pg_class where oid='private.session_offers'::regclass),'offer RLS enabled');
select ok(not has_table_privilege('anon','private.session_offers','select'),'anonymous cannot read snapshots');
select ok(not has_table_privilege('authenticated','private.session_offers','select,insert,update,delete'),'users cannot access offer storage');
select ok(not has_function_privilege('anon','public.offer_claim(uuid,bytea)','execute'),'no anonymous direct RPC');
select ok(not has_function_privilege('authenticated','public.offer_create(uuid,uuid,uuid,bigint,bytea)','execute'),'no client server impersonation');
select ok(not has_function_privilege('authenticated','public.offer_account(uuid,uuid,text)','execute'),'no cross-owner RPC impersonation');
select ok(not has_function_privilege('authenticated','public.offer_budget(text,bytea)','execute'),'no client quota bypass');
select ok(not has_function_privilege('authenticated','private.offer_json(private.session_offers)','execute'),'private metadata helper inaccessible');
select ok(has_function_privilege('service_role','public.offer_claim(uuid,bytea)','execute'),'server can use narrow claim RPC');
select is((select info->>'state' from offer_fixture),'ready','Studio creates ready snapshot directly');
select ok(not ((select info from offer_fixture) ?| array['snapshot','claim_hash','capability','owner_id']),'issuance returns metadata only');
select is((select count(*) from public.devices),2::bigint,'offer creates no paired device');
select is((select count(*) from private.device_credentials),1::bigint,'offer creates no continuing credential');
select is(public.offer_account('11111111-1111-4111-8111-111111111111','70000000-0000-4000-8000-000000000001','status')->>'scriptId',
  '10000000-0000-4000-8000-000000000001','owner sees exactly selected saved text identity');
select throws_ok($q$select public.offer_create('22222222-2222-4222-8222-222222222222',gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',0,decode(repeat('12',32),'hex'))$q$,'P0002','Script unavailable','foreign text cannot be offered');
select throws_ok($q$select public.offer_create('11111111-1111-4111-8111-111111111111',gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',99,decode(repeat('12',32),'hex'))$q$,'40001','Stale version','reviewed saved version required');
select throws_ok($q$select public.offer_create('11111111-1111-4111-8111-111111111111',null,
  '10000000-0000-4000-8000-000000000001',0,decode(repeat('12',32),'hex'))$q$,'22023','Invalid offer','missing offer identity denied');
select throws_ok($q$select public.offer_create('11111111-1111-4111-8111-111111111111',gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',0,null)$q$,'22023','Invalid offer','missing capability digest denied');
select throws_ok($q$select pg_temp.issue_offer('70000000-0000-4000-8000-000000000001','12')$q$,'23505',null,'duplicate offer cannot overwrite snapshot');
select throws_ok($q$select public.offer_account('22222222-2222-4222-8222-222222222222','70000000-0000-4000-8000-000000000001','status')$q$,
  'P0002','Offer unavailable','another owner cannot inspect metadata');
select throws_ok($q$select public.offer_account('22222222-2222-4222-8222-222222222222','70000000-0000-4000-8000-000000000001','cancel')$q$,
  'P0002','Offer unavailable','another owner cannot cancel');
select throws_ok($q$select public.offer_claim('70000000-0000-4000-8000-000000000001',decode(repeat('12',32),'hex'))$q$,
  'P0002','Offer unavailable','wrong capability learns no state or content');
select throws_ok($q$select public.offer_claim('70000000-0000-4000-8000-000000000099',decode(repeat('11',32),'hex'))$q$,
  'P0002','Offer unavailable','capability must match its offer identity');
update public.scripts set title='Edited after QR issue' where id='10000000-0000-4000-8000-000000000001';
update public.script_lines set text='Changed after issue' where id='30000000-0000-4000-8000-000000000001';
update offer_fixture set payload=public.offer_claim('70000000-0000-4000-8000-000000000001',decode(repeat('11',32),'hex'));
select is((select payload->'script'->>'title' from offer_fixture),'A script','QR binds immutable sent version');
select is((select payload->'cues'->0->>'text' from offer_fixture),'Alpha','snapshot preserves original cues');
select is((select payload->'cues'->1->>'text' from offer_fixture),'','blank pause retained');
select is((select payload->'script'->>'time_duration_ms' from offer_fixture),'4000','inactive settings preserved');
select ok((select state='claimed' and snapshot is null and claim_hash is null from private.session_offers
  where id='70000000-0000-4000-8000-000000000001'),'claim erases reusable authority and private payload');
select throws_ok($q$select public.offer_claim('70000000-0000-4000-8000-000000000001',decode(repeat('11',32),'hex'))$q$,
  'P0002','Offer unavailable','claim response cannot be replayed');
select is(public.offer_account('11111111-1111-4111-8111-111111111111','70000000-0000-4000-8000-000000000001','cancel')->>'state',
  'claimed','cancel reports claimed, never pretends offline data was recalled');

select pg_temp.issue_offer('70000000-0000-4000-8000-000000000002','21');
select is(public.offer_account('11111111-1111-4111-8111-111111111111','70000000-0000-4000-8000-000000000002','cancel')->>'state',
  'cancelled','owner cancels unclaimed QR');
select is(public.offer_account('11111111-1111-4111-8111-111111111111','70000000-0000-4000-8000-000000000002','cancel')->>'state',
  'cancelled','cancellation acknowledgment is idempotent');
select ok((select snapshot is null and claim_hash is null from private.session_offers where id='70000000-0000-4000-8000-000000000002'),'cancel clears payload and capability digest');
select throws_ok($q$select public.offer_claim('70000000-0000-4000-8000-000000000002',decode(repeat('21',32),'hex'))$q$,'P0002','Offer unavailable','cancelled QR cannot retrieve text');

select pg_temp.issue_offer('70000000-0000-4000-8000-000000000003','31');
update private.session_offers set created_at=clock_timestamp()-interval '2 minutes',expires_at=clock_timestamp()-interval '1 minute'
  where id='70000000-0000-4000-8000-000000000003';
select throws_ok($q$select public.offer_claim('70000000-0000-4000-8000-000000000003',decode(repeat('31',32),'hex'))$q$,'P0410','Offer expired','server rejects expired capability');
select is(public.offer_account('11111111-1111-4111-8111-111111111111','70000000-0000-4000-8000-000000000003','status')->>'state','expired','owner status materializes expiry');
select ok((select snapshot is null and claim_hash is null from private.session_offers where id='70000000-0000-4000-8000-000000000003'),'expiry status clears private snapshot');
select pg_temp.issue_offer('70000000-0000-4000-8000-000000000004','41');
update private.session_offers set created_at=clock_timestamp()-interval '2 minutes',expires_at=clock_timestamp()-interval '1 minute'
  where id='70000000-0000-4000-8000-000000000004';
select is(public.offer_budget('issue-owner',decode(repeat('a1',32),'hex')),0,'first budget attempt succeeds');
select ok((select state='expired' and snapshot is null and claim_hash is null from private.session_offers
  where id='70000000-0000-4000-8000-000000000004'),'traffic-driven cleanup clears expired snapshots');
select public.offer_budget('issue-owner',decode(repeat('a1',32),'hex')) from generate_series(1,9);
select ok(public.offer_budget('issue-owner',decode(repeat('a1',32),'hex'))>0,'persistent issue quota enforced');
select throws_ok($q$select public.offer_claim('70000000-0000-4000-8000-000000000001',null)$q$,'P0002','Offer unavailable','failed business operation after quota');
select is((select max(hits) from private.connect_budgets where kind='offer-issue-owner' and subject=decode(repeat('a1',32),'hex')),11,'failed operations do not refund quota');
select throws_ok($q$select public.offer_budget('invalid',decode(repeat('a1',32),'hex'))$q$,'22023','Invalid budget','unknown budget kind denied');
select throws_ok($q$select public.offer_account('11111111-1111-4111-8111-111111111111','70000000-0000-4000-8000-000000000001','snapshot')$q$,
  '22023','Invalid operation','owner management cannot retrieve a second payload');

update auth.users set email_confirmed_at=null where id='22222222-2222-4222-8222-222222222222';
select throws_ok($q$select public.offer_create('22222222-2222-4222-8222-222222222222',gen_random_uuid(),
  '10000000-0000-4000-8000-000000000002',0,decode(repeat('51',32),'hex'))$q$,'42501','Verified account required','unconfirmed issuer denied');
update auth.users set email_confirmed_at=clock_timestamp(),is_anonymous=true where id='22222222-2222-4222-8222-222222222222';
select throws_ok($q$select public.offer_create('22222222-2222-4222-8222-222222222222',gen_random_uuid(),
  '10000000-0000-4000-8000-000000000002',0,decode(repeat('51',32),'hex'))$q$,'42501','Verified account required','anonymous Auth issuer denied');
update auth.users set is_anonymous=false where id='22222222-2222-4222-8222-222222222222';
insert into public.scripts(id,owner_id,title) values ('10000000-0000-4000-8000-000000000003','11111111-1111-4111-8111-111111111111','Oversized offer');
insert into public.script_lines(id,owner_id,script_id,position,text)
  select gen_random_uuid(),'11111111-1111-4111-8111-111111111111','10000000-0000-4000-8000-000000000003',n,repeat('a',20000) from generate_series(0,220) n;
select throws_ok($q$select public.offer_create('11111111-1111-4111-8111-111111111111','70000000-0000-4000-8000-000000000090',
  '10000000-0000-4000-8000-000000000003',0,decode(repeat('91',32),'hex'))$q$,'54000','Document too large','oversized QR snapshot rejected before issuance');
select is((select count(*) from private.session_offers where id='70000000-0000-4000-8000-000000000090'),0::bigint,'failed issuance creates no grant');

select pg_temp.issue_offer(gen_random_uuid(),lpad(to_hex(160+n),2,'0')) from generate_series(1,5) n;
select throws_ok($q$select pg_temp.issue_offer(gen_random_uuid(),'a9')$q$,'P0429','Too many pending offers','per-owner pending snapshot capacity enforced');
select public.offer_account('11111111-1111-4111-8111-111111111111',(select id from private.session_offers where state='ready' limit 1),'cancel');
select lives_ok($q$select pg_temp.issue_offer(gen_random_uuid(),'a9')$q$,'cancellation frees pending capacity');
delete from private.session_offers where state='ready';
insert into private.session_offers(id,owner_id,script_id,script_version,claim_hash,snapshot,created_at,expires_at)
  select q.id,'11111111-1111-4111-8111-111111111111','10000000-0000-4000-8000-000000000001',1,
    decode(lpad(to_hex(1000+q.n),64,'0'),'hex'),
    jsonb_build_object('requestId',q.id) || private.connect_script('11111111-1111-4111-8111-111111111111','10000000-0000-4000-8000-000000000001'),
    clock_timestamp(),clock_timestamp()+interval '9 minutes'
  from (select gen_random_uuid() id,n from generate_series(1,100) n) q;
select throws_ok($q$select public.offer_create('22222222-2222-4222-8222-222222222222',gen_random_uuid(),
  '10000000-0000-4000-8000-000000000002',0,decode(repeat('ff',32),'hex'))$q$,'P0429','Too many pending offers','global capacity enforced even for an owner without pending offers');
delete from auth.users where id='11111111-1111-4111-8111-111111111111';
select is((select count(*) from private.session_offers where owner_id='11111111-1111-4111-8111-111111111111'),0::bigint,'account deletion cascades private offers');
select * from finish();
rollback;
