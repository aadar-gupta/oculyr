begin;
\ir fixtures.inc
update auth.users set email_confirmed_at=clock_timestamp();
select ok(not has_function_privilege('anon','public.glasses_read(bytea,text,uuid,uuid,uuid)','execute'),'anonymous cannot invoke glasses read RPC');
select ok(not has_function_privilege('authenticated','public.glasses_account(uuid,text,uuid,bytea,text,uuid)','execute'),'account cannot impersonate verified service');
select ok(not has_table_privilege('service_role','private.glasses_connections','select'),'service cannot enumerate credential storage directly');
create temporary table glasses_fixture(ticket jsonb,device jsonb);
insert into glasses_fixture(ticket) select public.glasses_pair('start',p_code:=decode(repeat('11',32),'hex'),
  p_proof:=decode(repeat('12',32),'hex'),p_name:='Synthetic glasses');
create function pg_temp.glasses_id() returns uuid language sql as $$ select (ticket->>'id')::uuid from glasses_fixture $$;
select throws_ok($q$select public.glasses_pair('exchange',pg_temp.glasses_id(),p_proof:=decode(repeat('12',32),'hex'),p_credential:=decode(repeat('13',32),'hex'))$q$,
  '40001','Approval required','exchange requires independent account approval');
update glasses_fixture set device=public.glasses_account('11111111-1111-4111-8111-111111111111','approve',
  pg_temp.glasses_id(),decode(repeat('11',32),'hex'));
select is((select device->>'state' from glasses_fixture),'pending','approval is not exchange');
select throws_ok($q$select public.glasses_account('22222222-2222-4222-8222-222222222222','approve',pg_temp.glasses_id(),decode(repeat('11',32),'hex'))$q$,
  'P0002','Glasses request unavailable','second account cannot reclaim approval');
select throws_ok($q$select public.glasses_pair('exchange',pg_temp.glasses_id(),p_proof:=decode(repeat('14',32),'hex'),p_credential:=decode(repeat('13',32),'hex'))$q$,
  'P0002','Glasses request unavailable','wrong proof cannot exchange a code');
select is(public.glasses_pair('exchange',pg_temp.glasses_id(),p_proof:=decode(repeat('12',32),'hex'),p_credential:=decode(repeat('13',32),'hex'))->>'state',
  'connected','proof owner receives connection');
select throws_ok($q$select public.glasses_pair('exchange',pg_temp.glasses_id(),p_proof:=decode(repeat('12',32),'hex'),p_credential:=decode(repeat('15',32),'hex'))$q$,
  'P0002','Glasses request unavailable','exchange cannot be replayed');
select is(jsonb_array_length(public.glasses_read(decode(repeat('13',32),'hex'),'folders')->'items'),1,'folder list is owner isolated');
select is(jsonb_array_length(public.glasses_read(decode(repeat('13',32),'hex'),'texts')->'items'),0,'root means unfoldered texts');
select is(jsonb_array_length(public.glasses_read(decode(repeat('13',32),'hex'),'texts',p_folder:='20000000-0000-4000-8000-000000000001')->'items'),1,'folder text browsing works');
select throws_ok($q$select public.glasses_read(decode(repeat('13',32),'hex'),'texts',p_folder:='20000000-0000-4000-8000-000000000002')$q$,
  'P0002','Folder unavailable','foreign folder is unavailable');
select is(public.glasses_read(decode(repeat('13',32),'hex'),'text','10000000-0000-4000-8000-000000000001')->'cues'->1->>'text','','complete download preserves blank cue');
select throws_ok($q$select public.glasses_read(decode(repeat('13',32),'hex'),'text','10000000-0000-4000-8000-000000000002')$q$,
  'P0002','Script unavailable','foreign text cannot be downloaded');
select throws_ok($q$select public.connect_device_request(decode(repeat('13',32),'hex'),'me')$q$,
  '28000','Device authorization required','new read-only credential cannot use legacy device API');
select throws_ok($q$select public.glasses_read(decode(repeat('ab',32),'hex'),'me')$q$,
  '28000','Glasses authorization required','legacy credential cannot use glasses API');
select throws_ok($q$select public.glasses_read(decode(repeat('13',32),'hex'),'saveDefaults')$q$,
  '22023','Invalid glasses action','no write action on glasses API');
select throws_ok($q$select public.glasses_account('22222222-2222-4222-8222-222222222222','revoke',(select (device->>'id')::uuid from glasses_fixture))$q$,
  'P0002','Glasses unavailable','foreign account cannot revoke');
select is(public.glasses_read(decode(repeat('13',32),'hex'),'disconnect')->>'state','revoked','self-disconnect revokes credential');
select throws_ok($q$select public.glasses_read(decode(repeat('13',32),'hex'),'me')$q$,
  '28000','Glasses authorization required','revocation denies future reads');
select is((select count(*) from public.scripts),2::bigint,'pairing does not change saved writing');
insert into public.folders(owner_id,name) select '11111111-1111-4111-8111-111111111111','Synthetic pagination '||n from generate_series(1,101) as series(n);
insert into public.scripts(owner_id,title) select '11111111-1111-4111-8111-111111111111','Synthetic pagination' from generate_series(1,101);
-- A second connection tests real cursor progression rather than increasing page size.
insert into private.glasses_connections(owner_id,name,credential_hash)
  values('11111111-1111-4111-8111-111111111111','Pagination glasses',decode(repeat('16',32),'hex'));
create temporary table glasses_pages(folders jsonb,texts jsonb);
insert into glasses_pages select public.glasses_read(decode(repeat('16',32),'hex'),'folders'),
  public.glasses_read(decode(repeat('16',32),'hex'),'texts');
select is((select jsonb_array_length(folders->'items') from glasses_pages),100,'folder pagination is bounded');
select is((select jsonb_array_length(texts->'items') from glasses_pages),100,'text pagination is bounded');
select is(jsonb_array_length(public.glasses_read(decode(repeat('16',32),'hex'),'folders',
  p_cursor:=(select (folders->>'nextCursor')::uuid from glasses_pages))->'items'),2,'remaining folders are accessible');
select is(jsonb_array_length(public.glasses_read(decode(repeat('16',32),'hex'),'texts',
  p_cursor:=(select (texts->>'nextCursor')::uuid from glasses_pages))->'items'),1,'remaining unfoldered text is accessible');
select * from finish();
rollback;
