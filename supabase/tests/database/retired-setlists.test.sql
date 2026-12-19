begin;
\ir fixtures.inc

select is(to_regclass('public.setlists'),null::regclass,'Retired parent collection is absent');
select is(to_regclass('public.setlist_items'),null::regclass,'Retired item collection is absent');
select is(to_regprocedure('public.save_setlist(uuid,bigint,text,jsonb)'),null::regprocedure,'Retired save RPC is absent');
select is(to_regprocedure('public.delete_setlist(uuid,bigint)'),null::regprocedure,'Retired delete RPC is absent');
select is(to_regprocedure('private.touch_referencing_setlists()'),null::regprocedure,'Retired invalidation helper is absent');
select is((select count(*) from pg_trigger where tgrelid='public.scripts'::regclass
  and tgname='invalidate_setlists'),0::bigint,'Script deletion has no retired trigger');
select is((select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r'),7::bigint,'Only current public application tables remain, including sports preferences');

select pg_temp.login('11111111-1111-4111-8111-111111111111');
set local role authenticated;
select lives_ok($$select public.delete_script('10000000-0000-4000-8000-000000000001',0)$$,
  'Deleting a script succeeds without obsolete dependencies');
select is((select count(*) from public.script_lines),0::bigint,'Own cues cascade normally');
select is((select count(*) from public.folders),1::bigint,'Folder is preserved');
reset role;
select is((select count(*) from public.scripts),1::bigint,'Other owner script is preserved');
select is((select count(*) from public.script_lines),1::bigint,'Other owner cues are preserved');
select is((select count(*) from public.profiles),2::bigint,'Profiles are preserved');
select is((select count(*) from public.user_preferences),2::bigint,'Preferences are preserved');
select is((select count(*) from public.devices),2::bigint,'Device metadata is preserved');
select is((select count(*) from private.device_credentials),1::bigint,'Device credentials are preserved');
select * from finish();
rollback;
