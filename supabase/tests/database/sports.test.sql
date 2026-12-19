begin;
\ir fixtures.inc

select ok((select relrowsecurity from pg_class where oid='public.user_sports_preferences'::regclass),'sports table has RLS');
select ok(not has_table_privilege(role_name,'public.user_sports_preferences',privilege),
  role_name||' cannot bypass sports RPC: '||privilege)
from unnest(array['anon','authenticated','service_role']) role_name
cross join unnest(array['SELECT','INSERT','UPDATE','DELETE']) privilege;
select ok(not has_function_privilege(role_name,signature,'execute'),role_name||' cannot invoke '||signature)
from unnest(array['anon','service_role']) role_name
cross join unnest(array['public.get_sports_preferences()','public.save_sports_preferences(bigint,jsonb)']) signature;

select pg_temp.login('11111111-1111-4111-8111-111111111111');
set local role authenticated;
select throws_ok('select public.get_sports_preferences()','42501',null,'unverified account cannot read');
select throws_ok($$select public.save_sports_preferences(0,'[]')$$,'42501',null,'unverified account cannot save');
reset role;
update auth.users set email_confirmed_at=clock_timestamp();
create temporary table sports_unchanged as select
  (select jsonb_agg(to_jsonb(p)) from public.user_preferences p) as preferences,
  (select jsonb_agg(to_jsonb(p)) from public.profiles p) as profiles,
  (select jsonb_agg(to_jsonb(p)) from public.scripts p) as scripts,
  (select jsonb_agg(to_jsonb(p)) from public.script_lines p) as cues;
set local role authenticated;
select is(public.get_sports_preferences(),jsonb_build_object('schemaVersion',1,
  'ownerId','11111111-1111-4111-8111-111111111111','version',0,'focus','[]'::jsonb),'existing account reads empty defaults');
reset role;
select is((select count(*) from public.user_sports_preferences),0::bigint,'reading does not create an implicit saved record');
set local role authenticated;
select throws_ok($$select public.save_sports_preferences(1,'[]')$$,'40001',null,'first save needs version zero');
reset role;
select is((select count(*) from public.user_sports_preferences),0::bigint,'failed first save rolls back insertion');
set local role authenticated;
select is((public.save_sports_preferences(0,
  '[{"sport":"cricket","provider":"cricketdata","kind":"team","id":"india"},
    {"sport":"soccer","provider":"football-data","kind":"team","id":"1"},
    {"sport":"nba","provider":"balldontlie","kind":"team","id":"1"},
    {"sport":"tennis","provider":"future","kind":"player","id":"1"}]')->>'version')::bigint,
  1::bigint,'first save acknowledges version one with all four sports');
select is(jsonb_array_length(public.get_sports_preferences()->'focus'),4,'owner reads back all selections');
select throws_ok($$select public.save_sports_preferences(0,'[]')$$,'40001',null,'stale writer cannot clear selections');
select is(jsonb_array_length(public.get_sports_preferences()->'focus'),4,'conflict preserves current data');

select throws_ok(format('select public.save_sports_preferences(1,%L::jsonb)',bad),
  '22023',null,'invalid focus rejected: '||label)
from (values
  ('null'::text,'null'),('{}','object'),('[null]','null item'),('[[]]','array item'),('[{}]','missing fields'),
  ('[{"sport":"cricket","provider":"test","kind":"team","id":"1","ownerId":"x"}]','owner injection'),
  ('[{"sport":"cricket","provider":"test","kind":"team","id":"1","theme":"dark"}]','unrelated field'),
  ('[{"sport":null,"provider":"test","kind":"team","id":"1"}]','null sport'),
  ('[{"sport":"hockey","provider":"test","kind":"team","id":"1"}]','unsupported sport'),
  ('[{"sport":"tennis","provider":"test","kind":"team","id":"1"}]','tennis team'),
  ('[{"sport":"cricket","provider":"test","kind":"player","id":"1"}]','cricket player'),
  ('[{"sport":"cricket","provider":null,"kind":"team","id":"1"}]','null provider'),
  ('[{"sport":"cricket","provider":"Upper","kind":"team","id":"1"}]','uppercase provider'),
  ('[{"sport":"cricket","provider":"-a","kind":"team","id":"1"}]','provider prefix'),
  ('[{"sport":"cricket","provider":"a\n","kind":"team","id":"1"}]','provider newline'),
  ('[{"sport":"cricket","provider":"test","kind":null,"id":"1"}]','null kind'),
  ('[{"sport":"cricket","provider":"test","kind":"team","id":1}]','numeric ID'),
  ('[{"sport":"cricket","provider":"test","kind":"team","id":null}]','null ID'),
  ('[{"sport":"cricket","provider":"test","kind":"team","id":""}]','empty ID'),
  ('[{"sport":"cricket","provider":"test","kind":"team","id":"a\n"}]','ID newline'),
  ('[{"sport":"cricket","provider":"test","kind":"team","id":"a/b"}]','ID path'),
  ('[{"sport":"cricket","provider":"test","kind":"team","id":"-a"}]','ID prefix'),
  ('[{"sport":"cricket","provider":"test","kind":"team","id":"é"}]','non-ASCII ID'),
  ('[{"sport":"cricket","provider":"test","kind":"team","id":"1"},
    {"id":"1","kind":"team","provider":"test","sport":"cricket"}]','duplicate in reordered object')
) as cases(bad,label);
select throws_ok(format('select public.save_sports_preferences(%s,''[]'')',bad),
  '22023',null,'invalid expected version: '||bad) from unnest(array['null','-1','9007199254740991','9007199254740992']) bad;
select throws_ok(format('select public.save_sports_preferences(1,%L::jsonb)',
  jsonb_build_array(jsonb_build_object('sport','cricket','provider',repeat('a',49),'kind','team','id','1'))),
  '22023',null,'provider length bounded');
select throws_ok(format('select public.save_sports_preferences(1,%L::jsonb)',
  jsonb_build_array(jsonb_build_object('sport','cricket','provider','a','kind','team','id',repeat('a',129)))),
  '22023',null,'entity ID length bounded');
select throws_ok(format('select public.save_sports_preferences(1,%L::jsonb)',
  (select jsonb_agg(jsonb_build_object('sport','cricket','provider','a','kind','team','id',n::text)) from generate_series(1,101) n)),
  '22023',null,'focus list capped at 100');
select is((public.get_sports_preferences()->>'version')::bigint,1::bigint,'all invalid saves preserve revision');
select lives_ok(format('select public.save_sports_preferences(1,%L::jsonb)',
  (select jsonb_agg(jsonb_build_object('sport','cricket','provider',repeat('a',48),'kind','team','id',lpad(n::text,128,'A')))
    from generate_series(1,100) n)),'exact selection and identifier limits accepted');
select lives_ok($$select public.save_sports_preferences(2,
  '[{"sport":"cricket","provider":"a","kind":"team","id":"b"},{"sport":"cricket","provider":"b","kind":"team","id":"a"}]')$$,
  'provider and ID occupy distinct identity fields');
select is((public.save_sports_preferences(3,'[]')->>'version')::bigint,4::bigint,'clearing is an explicit versioned save');
select is(public.get_sports_preferences()->'focus','[]'::jsonb,'empty focus is preserved');

select pg_temp.login('22222222-2222-4222-8222-222222222222');
select is((public.get_sports_preferences()->>'version')::bigint,0::bigint,'second owner cannot see first owner revision');
select is(public.get_sports_preferences()->>'ownerId','22222222-2222-4222-8222-222222222222','read identity is server derived');
select lives_ok($$select public.save_sports_preferences(0,'[{"sport":"nba","provider":"test","kind":"team","id":"2"}]')$$,
  'second owner has an independent record');
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","is_anonymous":true}',true);
select throws_ok('select public.get_sports_preferences()','42501',null,'anonymous JWT cannot read');
select throws_ok($$select public.save_sports_preferences(1,'[]')$$,'42501',null,'anonymous JWT cannot write');
select pg_temp.login(null);
select throws_ok('select public.get_sports_preferences()','42501',null,'missing JWT cannot read');
select throws_ok($$select public.save_sports_preferences(0,'[]')$$,'42501',null,'missing JWT cannot write');
select pg_temp.login('99999999-9999-4999-8999-999999999999');
select throws_ok('select public.get_sports_preferences()','42501',null,'deleted or invented owner cannot read');
reset role;
update auth.users set is_anonymous=true where id='22222222-2222-4222-8222-222222222222';
select pg_temp.login('22222222-2222-4222-8222-222222222222');
set local role authenticated;
select throws_ok('select public.get_sports_preferences()','42501',null,'database anonymous state overrides JWT claim');
select throws_ok($$select public.save_sports_preferences(1,'[]')$$,'42501',null,'database anonymous state denies writes');
reset role;
update auth.users set email_confirmed_at=null where id='11111111-1111-4111-8111-111111111111';
select pg_temp.login('11111111-1111-4111-8111-111111111111');
set local role authenticated;
select throws_ok('select public.get_sports_preferences()','42501',null,'verification is rechecked on every read');
select throws_ok($$select public.save_sports_preferences(4,'[]')$$,'42501',null,'verification is rechecked on every write');
reset role;

select is((select jsonb_agg(to_jsonb(p)) from public.user_preferences p),(select preferences from sports_unchanged),'theme/display preferences unchanged');
select is((select jsonb_agg(to_jsonb(p)) from public.profiles p),(select profiles from sports_unchanged),'profiles unchanged');
select is((select jsonb_agg(to_jsonb(p)) from public.scripts p),(select scripts from sports_unchanged),'writing unchanged');
select is((select jsonb_agg(to_jsonb(p)) from public.script_lines p),(select cues from sports_unchanged),'cues unchanged');
select pg_temp.login('22222222-2222-4222-8222-222222222222');
update auth.users set is_anonymous=false where id='22222222-2222-4222-8222-222222222222';
set local role authenticated;
select lives_ok($$update public.user_preferences set theme='light'
  where owner_id='22222222-2222-4222-8222-222222222222'$$,'existing theme save stays independent');
select is((public.get_sports_preferences()->>'version')::bigint,1::bigint,'old preference save cannot change sports version');
select is(jsonb_array_length(public.get_sports_preferences()->'focus'),1,'old preference save cannot erase sports selections');
reset role;
select throws_ok($$update public.user_sports_preferences set owner_id='22222222-2222-4222-8222-222222222222'
  where owner_id='11111111-1111-4111-8111-111111111111'$$,'42501',null,'elevated write cannot change ownership');
select throws_ok($$update public.user_sports_preferences set focus='[{}]'$$,'23514',null,'table independently constrains selections');
select throws_ok($$update public.user_sports_preferences set schema_version=2$$,'23514',null,'unknown storage schema denied');
-- Even an accidental future SELECT grant cannot expose rows under deny-all RLS.
grant select on public.user_sports_preferences to authenticated;
set local role authenticated;
select is((select count(*) from public.user_sports_preferences),0::bigint,'RLS denies direct rows even with SELECT grant');
reset role;
select lives_ok($$delete from auth.users where id='11111111-1111-4111-8111-111111111111'$$,'account deletion cascades sports preferences');
select is((select count(*) from public.user_sports_preferences),1::bigint,'account deletion retains other sports preferences');
select * from finish();
rollback;
