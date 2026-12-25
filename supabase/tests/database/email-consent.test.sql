begin;
\ir fixtures.inc
insert into auth.users(id,raw_user_meta_data) values
 ('33333333-3333-4333-8333-333333333333','{"email_opt_in":true}'),
 ('44444444-4444-4444-8444-444444444444','{"email_opt_in":"true"}');
select is((select count(*) from private.email_consent where opted_in),1::bigint,'only explicit boolean true opts in');
select ok(not has_function_privilege('anon','public.email_consent(uuid,boolean)','execute'),'no anonymous access');
set local role authenticated;
select pg_temp.login('11111111-1111-4111-8111-111111111111');
select throws_ok('select public.email_consent(auth.uid(),true)','42501',null,'unverified denied');
reset role;
update auth.users set email_confirmed_at=now();
set local role authenticated;
select is(public.email_consent(auth.uid()),false,'default off');
select throws_ok($q$select public.email_consent('22222222-2222-4222-8222-222222222222',true)$q$,'42501',null,'cannot change another account');
select is(public.email_consent(auth.uid(),true),true,'opt in');
select is(public.email_consent(auth.uid(),false),false,'opt out');
select pg_temp.login('33333333-3333-4333-8333-333333333333');
select is(public.email_consent(auth.uid()),true,'signup choice preserved');
reset role;
select * from finish();
rollback;
