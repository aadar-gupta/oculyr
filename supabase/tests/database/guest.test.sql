begin;
\ir fixtures.inc
update auth.users set email_confirmed_at=clock_timestamp();
-- Scheduler evidence must already come from the real job (wrapper gate).
-- Prevent concurrent run-history writes from invalidating negative health fixtures.
lock table cron.job_run_details in share row exclusive mode;
create temporary table guest_job as select * from cron.job where jobname='oculyr-handoff-cleanup-v1';
create temporary table guest_run as select * from cron.job_run_details
  where jobid=(select jobid from guest_job) and end_time is not null order by runid desc limit 1;
select ok(public.guest_retention_ready(),'real scheduled cleanup is healthy before guest tests');
select ok(not has_function_privilege('anon','public.guest_handoff(text,uuid,bytea,bytea,jsonb)','execute'),'anonymous cannot impersonate service RPC');
select ok(not has_function_privilege('authenticated','public.guest_handoff(text,uuid,bytea,bytea,jsonb)','execute'),'account cannot impersonate guest service RPC');
select ok(not has_function_privilege('authenticated','public.guest_handoff_budget(text,bytea)','execute'),'guest budgets are service-only');
select ok(not has_function_privilege('anon','public.guest_retention_ready()','execute'),'job details are not an anonymous RPC');
select ok(not has_function_privilege('service_role','private.cleanup_handoffs()','execute'),'HTTP service cannot impersonate the cron execution');

create function pg_temp.guest_text() returns jsonb language sql as $$
  select '{"title":"Guest synthetic fixture","description":"","textType":"song","defaultMode":"bpm",
    "presets":{"bpm":{"bpm":93,"beatsPerCue":0.5,"countdownBeats":0,"startOffsetMs":0},
      "time":{"durationMs":1234.5,"countdownMs":0,"startOffsetMs":0},
      "manual":{"countdownMs":0,"startCueIndex":0}},
    "cues":[{"id":"33333333-3333-4333-8333-333333333333","position":0,"text":"  ",
      "beatOverride":null,"durationOverrideMs":null}]}'::jsonb;
$$;
create temporary table guest_fixture(ticket jsonb,payload jsonb);
insert into guest_fixture(ticket) select public.handoff_create(decode(repeat('31',32),'hex'),decode(repeat('32',32),'hex'));
create function pg_temp.guest_id() returns uuid language sql as $$ select (ticket->>'id')::uuid from guest_fixture; $$;
create function pg_temp.guest_attach() returns jsonb language sql as $$
  select public.guest_handoff('attach',pg_temp.guest_id(),decode(repeat('31',32),'hex'),
    decode(repeat('33',32),'hex'),pg_temp.guest_text());
$$;
select throws_ok($q$select private.guest_snapshot(pg_temp.guest_id(),pg_temp.guest_text()||'{"ownerId":"foreign"}')$q$,
  '22023','Invalid guest text','owner authority cannot enter guest DTO');
select throws_ok($q$select private.guest_snapshot(pg_temp.guest_id(),jsonb_set(pg_temp.guest_text(),'{title}',to_jsonb(E'\t\n'::text)))$q$,
  '22023','Invalid guest text','JS-trim whitespace-only title rejected');
select throws_ok($q$select private.guest_snapshot(pg_temp.guest_id(),jsonb_set(pg_temp.guest_text(),'{title}',to_jsonb(chr(160))))$q$,
  '22023','Invalid guest text','nonbreaking-space-only title rejected');
select throws_ok($q$select private.guest_snapshot(pg_temp.guest_id(),jsonb_set(pg_temp.guest_text(),'{title}',to_jsonb('a'||repeat(' ',200))))$q$,
  '22023','Invalid guest text','title limit measures original writing');
select throws_ok($q$select private.guest_snapshot(pg_temp.guest_id(),jsonb_set(pg_temp.guest_text(),'{presets,bpm,bpm}','"93"'))$q$,
  '22023','Invalid guest text','numeric strings are not coerced');
select throws_ok($q$select private.guest_snapshot(pg_temp.guest_id(),jsonb_set(pg_temp.guest_text(),'{presets,bpm,bpm}','93.5'))$q$,
  '22023','Invalid guest text','fractional BPM rejected');
select throws_ok($q$select private.guest_snapshot(pg_temp.guest_id(),jsonb_set(pg_temp.guest_text(),'{presets,time,durationMs}','999'))$q$,
  '22023','Invalid guest text','inactive timing also validated');
select throws_ok($q$select private.guest_snapshot(pg_temp.guest_id(),jsonb_set(pg_temp.guest_text(),'{presets,bpm,extra}','true'))$q$,
  '22023','Invalid guest text','unknown nested preset rejected');
select throws_ok($q$select private.guest_snapshot(pg_temp.guest_id(),jsonb_set(pg_temp.guest_text(),'{defaultMode}','"time"'))$q$,
  '22023','Invalid guest text','song time mode rejected');
select throws_ok($q$select private.guest_snapshot(pg_temp.guest_id(),jsonb_set(pg_temp.guest_text(),'{cues,0,position}','1'))$q$,
  '22023','Invalid guest text','cue order must be contiguous');
select throws_ok($q$select private.guest_snapshot(pg_temp.guest_id(),jsonb_set(pg_temp.guest_text(),'{cues,0,text}',to_jsonb(repeat('😀',81))))$q$,
  '22023','Invalid guest text','81 astral code points rejected');
select is(char_length(private.guest_snapshot(pg_temp.guest_id(),jsonb_set(pg_temp.guest_text(),'{cues,0,text}',to_jsonb(repeat('😀',80))))->'cues'->0->>'text'),80,'80 astral code points accepted unchanged');
select is(private.guest_snapshot(pg_temp.guest_id(),pg_temp.guest_text())->'script'->>'beats_per_cue','0.5','fractional beats preserved');
select is(private.guest_snapshot(pg_temp.guest_id(),pg_temp.guest_text())->'script'->>'time_duration_ms','1234.5','decimal time preserved');
select is(public.guest_handoff('lookup',null,decode(repeat('31',32),'hex'))->>'id',pg_temp.guest_id()::text,'guest lookup returns locator metadata only');
select is(pg_temp.guest_attach()->>'state','ready','validated guest snapshot attaches');
select ok((select owner_id is null and attachment_kind='guest' and guest_sender_hash is not null
  from private.session_handoffs where id=pg_temp.guest_id()),'guest attachment has no Auth owner');
select is((select count(*) from auth.users),2::bigint,'guest creates no Auth users');
select is((select count(*) from public.scripts),2::bigint,'guest creates no saved scripts');
select is((select count(*) from public.profiles),2::bigint,'guest creates no profile');
select throws_ok($q$select public.handoff_status('11111111-1111-4111-8111-111111111111',pg_temp.guest_id())$q$,
  'P0002','Handoff unavailable','account owner status cannot manage guest row');
select throws_ok($q$select public.guest_handoff('cancel',pg_temp.guest_id(),null,decode(repeat('34',32),'hex'))$q$,
  'P0002','Handoff unavailable','wrong guest digest cannot cancel');
select throws_ok($q$select public.handoff_receive(pg_temp.guest_id(),decode(repeat('33',32),'hex'),'consume')$q$,
  'P0002','Handoff unavailable','management digest never authorizes receiver download');
update guest_fixture set payload=public.handoff_receive(pg_temp.guest_id(),decode(repeat('32',32),'hex'),'consume');
select is((select payload->'cues'->0->>'text' from guest_fixture),'  ','whitespace writing preserved');
select is((select payload->'script'->>'owner_id' from guest_fixture),pg_temp.guest_id()::text,'synthetic owner-shaped metadata is a locator, not an Auth identity');
select is(public.guest_handoff('status',pg_temp.guest_id(),null,decode(repeat('33',32),'hex'))->>'state','consumed','guest reconciles consumed state');
select is(public.guest_handoff('cancel',pg_temp.guest_id(),null,decode(repeat('33',32),'hex'))->>'state','consumed','cancel never falsely recalls consumed text');
select ok((select snapshot is null and code_hash is null and proof_hash is null and guest_sender_hash is not null
  from private.session_handoffs where id=pg_temp.guest_id()),'consume erases content/download authority but preserves bounded management reconciliation');
select throws_ok($q$select public.handoff_receive(pg_temp.guest_id(),decode(repeat('32',32),'hex'),'consume')$q$,
  'P0002','Handoff unavailable','guest consume is single use');

select throws_ok($q$insert into private.session_handoffs(state,snapshot,expires_at)
  values ('ready','{}',clock_timestamp()+interval '1 minute')$q$,'23514',null,'unclassified ready state rejected even with NULL kind');
select throws_ok($q$insert into private.session_handoffs(state,attachment_kind,guest_sender_hash,expires_at)
  values ('waiting','guest',decode(repeat('33',32),'hex'),clock_timestamp()+interval '1 minute')$q$,
  '23514',null,'waiting row cannot acquire guest authority');
select throws_ok($q$update private.session_handoffs set owner_id='11111111-1111-4111-8111-111111111111'
  where id=pg_temp.guest_id()$q$,'42501','Handoff sender is immutable','guest cannot become account ownership');

update guest_fixture set ticket=public.handoff_create(decode(repeat('31',32),'hex'),decode(repeat('32',32),'hex'));
select pg_temp.guest_attach();
select cron.alter_job((select jobid from guest_job),active:=false);
select ok(not public.guest_retention_ready(),'disabled cleanup blocks new guest work');
select is(public.guest_handoff('status',pg_temp.guest_id(),null,decode(repeat('33',32),'hex'))->>'state','ready','management survives cleanup outage');
select is(public.guest_handoff('cancel',pg_temp.guest_id(),null,decode(repeat('33',32),'hex'))->>'state','cancelled','cancellation remains possible while cleanup unhealthy');
update guest_fixture set ticket=public.handoff_create(decode(repeat('31',32),'hex'),decode(repeat('32',32),'hex'));
select throws_ok($q$select pg_temp.guest_attach()$q$,'55000','Guest service unavailable','transactional attach gates scheduler health');
select cron.alter_job((select jobid from guest_job),active:=true);
select ok(public.guest_retention_ready(),'restored exact job with real fresh success permits guests');
select cron.alter_job((select jobid from guest_job),command:='select 1');
select ok(not public.guest_retention_ready(),'wrong scheduled command fails closed');
select cron.alter_job((select jobid from guest_job),command:=(select command from guest_job));
insert into cron.job_run_details(jobid,runid,database,username,command,status,start_time,end_time)
  select jobid,9007199254740000,database,username,command,'failed',clock_timestamp(),clock_timestamp() from guest_job;
select ok(not public.guest_retention_ready(),'newer failed run overrides earlier success');
delete from cron.job_run_details where runid=9007199254740000;
update cron.job_run_details set end_time=clock_timestamp()+interval '1 day' where runid=(select runid from guest_run);
select ok(not public.guest_retention_ready(),'future scheduler evidence rejected');
update cron.job_run_details set start_time=(select start_time from guest_run),end_time=(select end_time from guest_run) where runid=(select runid from guest_run);
update cron.job_run_details set start_time=null where runid=(select runid from guest_run);
select ok(not public.guest_retention_ready(),'NULL scheduler evidence rejected');
update cron.job_run_details set start_time=(select start_time from guest_run) where runid=(select runid from guest_run);

insert into cron.job_run_details(jobid,runid,database,username,command,status)
  select jobid,9007199254740001,database,username,command,'starting' from guest_job;
select ok(public.guest_retention_ready(),'documented pg_cron startup phase is bounded by a genuine fresh prior success');
update cron.job_run_details set status='connecting' where runid=9007199254740001;
select ok(public.guest_retention_ready(),'documented connecting phase does not manufacture a fresh success');
update cron.job_run_details set status='sending' where runid=9007199254740001;
select ok(public.guest_retention_ready(),'documented sending phase is bounded by the same genuine success');
update cron.job_run_details set status='running' where runid=9007199254740001;
select ok(not public.guest_retention_ready(),'running job without start time is malformed');
update cron.job_run_details set status='sending' where runid=9007199254740001;
update cron.job_run_details set start_time=clock_timestamp()-interval '1 hour 1 second',end_time=clock_timestamp()-interval '1 hour'
  where runid=(select runid from guest_run);
select ok(not public.guest_retention_ready(),'a forever-starting job cannot outlive the real-success freshness bound');
update cron.job_run_details set start_time=(select start_time from guest_run),end_time=(select end_time from guest_run)
  where runid=(select runid from guest_run);
delete from cron.job_run_details where runid=9007199254740001;

insert into private.session_handoffs(attachment_kind,guest_sender_hash,state,created_at,expires_at)
  values ('guest',decode(repeat('33',32),'hex'),'expired',clock_timestamp()-interval '6 days 1 hour',clock_timestamp()-interval '6 days 55 minutes');
select ok(not public.guest_retention_ready(),'old locked-or-unprocessed guest backlog disables attachment');
select private.cleanup_handoffs();
select ok(not exists(select 1 from private.session_handoffs where attachment_kind='guest' and created_at<clock_timestamp()-interval '24 hours'),'janitor deletes old guest management authority without request traffic');
select is((select count(*) from public.scripts),2::bigint,'janitor never deletes saved account scripts');
insert into private.session_handoffs(attachment_kind,guest_sender_hash,state,created_at,expires_at)
  select 'guest',decode(repeat('33',32),'hex'),'expired',clock_timestamp()-interval '2 days',clock_timestamp()-interval '2 days'+interval '5 minutes'
    from generate_series(1,601);
select is((private.cleanup_handoffs()->>'removed')::integer,500,'cleanup batch is bounded');
select is((select count(*) from private.session_handoffs where attachment_kind='guest' and created_at<clock_timestamp()-interval '24 hours'),101::bigint,'backlog preserved for subsequent bounded sweep');
select is((private.cleanup_handoffs()->>'removed')::integer,101,'next sweep makes bounded backlog progress');
select is((private.cleanup_handoffs()->>'removed')::integer,0,'repeated cleanup is idempotent');
select is(public.guest_handoff_budget('attach-source',decode(repeat('44',32),'hex')),0,'guest budget is independent');
select public.guest_handoff_budget('attach-source',decode(repeat('44',32),'hex')) from generate_series(1,9);
select ok(public.guest_handoff_budget('attach-source',decode(repeat('44',32),'hex'))>0,'failed guest attempts consume bounded budget');
select throws_ok($q$select public.guest_handoff_budget('arbitrary',decode(repeat('44',32),'hex'))$q$,'22023','Invalid budget','unknown guest budget rejected');
select * from finish();
rollback;
