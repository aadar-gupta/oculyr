begin;
\ir fixtures.inc
update auth.users set email_confirmed_at=clock_timestamp();
select ok(not has_function_privilege('anon','public.glasses_search(bytea,text,text,uuid,boolean,uuid)','execute'),'anonymous cannot invoke search RPC');
select ok(not has_function_privilege('authenticated','public.glasses_search(bytea,text,text,uuid,boolean,uuid)','execute'),'account cannot impersonate glasses search service');
select ok(has_function_privilege('service_role','public.glasses_search(bytea,text,text,uuid,boolean,uuid)','execute'),'search RPC is executable by service');
select ok((select prosecdef and proconfig @> array['search_path=""'] from pg_proc
  where oid='public.glasses_search(bytea,text,text,uuid,boolean,uuid)'::regprocedure),'definer search has empty search path');
select has_index('public','scripts','scripts_owner_search','owner/keyset index exists');
insert into private.glasses_connections(owner_id,name,credential_hash) values
  ('11111111-1111-4111-8111-111111111111','Search fixture',decode(repeat('71',32),'hex'));
insert into public.scripts(id,owner_id,folder_id,title,text_type,description)
  select ('40000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
    '11111111-1111-4111-8111-111111111111',
    case when n%2=0 then '20000000-0000-4000-8000-000000000001'::uuid else null end,
    case when n<3 then 'Search sample' else 'Search sample '||n end,
    case when n%2=0 then 'song' else 'speech' end,'Description-only hidden needle'
  from generate_series(1,8) as series(n);
insert into public.scripts(owner_id,folder_id,title,description) values
  ('22222222-2222-4222-8222-222222222222','20000000-0000-4000-8000-000000000002','Search sample foreign','Private other owner'),
  ('11111111-1111-4111-8111-111111111111',null,'100%_\ Literal','No wildcard expansion'),
  ('11111111-1111-4111-8111-111111111111',null,'界😀 First LIGHT','Unicode'),
  ('11111111-1111-4111-8111-111111111111',null,'e'||U&'\0301','No normalization');
create temporary table search_before as select jsonb_agg(to_jsonb(s) order by id) as rows from public.scripts s;
create function pg_temp.find_title(q text,kind text default null,folder uuid default null,
  root_only boolean default false,after_id uuid default null) returns jsonb language sql as $$
  select public.glasses_search(decode(repeat('71',32),'hex'),q,kind,folder,root_only,after_id);
$$;
create temporary table search_page as select pg_temp.find_title('SEARCH SAMPLE') as page;
select is((select jsonb_array_length(page->'items') from search_page),5,'first page contains at most five matches');
select is((select page->>'nextCursor' from search_page),'40000000-0000-4000-8000-000000000005','cursor is fifth visible identity');
select is((select page->>'ownerId' from search_page),'11111111-1111-4111-8111-111111111111','transport is owner bound');
select is((select page->'query'->>'query' from search_page),'SEARCH SAMPLE','literal query echoed unchanged');
select is((select page->'items'->0->>'title' from search_page),'Search sample','first duplicate title retained');
select is((select page->'items'->1->>'title' from search_page),'Search sample','second duplicate title not silently dropped');
select is((select array_agg(key order by key)::text from search_page,jsonb_object_keys(page->'items'->0) key),
  '{folderId,folderName,id,textType,title}','candidates omit descriptions, cues, versions and authorization');
select is((select page->'items'->1->>'folderName' from search_page),'A folder','owner folder context disambiguates titles');
select is(jsonb_array_length(pg_temp.find_title('SEARCH SAMPLE',after_id:=
  (select (page->>'nextCursor')::uuid from search_page))->'items'),3,'remaining three owner matches are reachable');
select ok(pg_temp.find_title('SEARCH SAMPLE',after_id:='40000000-0000-4000-8000-000000000005')->'nextCursor'='null'::jsonb,'last page is terminal');
select is(jsonb_array_length(pg_temp.find_title('Search sample',kind:='song')->'items'),4,'Song filter applied server-side');
select is(jsonb_array_length(pg_temp.find_title('Search sample',kind:='speech')->'items'),4,'Speech filter applied server-side');
select is(jsonb_array_length(pg_temp.find_title('Search sample',folder:='20000000-0000-4000-8000-000000000001')->'items'),4,'explicit owner folder filter');
select is(jsonb_array_length(pg_temp.find_title('Search sample',root_only:=true)->'items'),4,'explicit unfoldered-only filter');
select is(jsonb_array_length(pg_temp.find_title('Description-only hidden needle')->'items'),0,'descriptions are never searched');
select is(jsonb_array_length(pg_temp.find_title('Alpha')->'items'),0,'cue writing is never searched');
select is(jsonb_array_length(pg_temp.find_title('foreign')->'items'),0,'foreign titles are never visible');
select is(jsonb_array_length(pg_temp.find_title('%_\')->'items'),1,'percent underscore and backslash are literal');
select is(jsonb_array_length(pg_temp.find_title('界😀 first light')->'items'),1,'Unicode and ASCII case-insensitive matching');
select is(jsonb_array_length(pg_temp.find_title(U&'\00E9')->'items'),0,'composed query does not normalize saved decomposed title');
select is(jsonb_array_length(pg_temp.find_title('x'' OR true--')->'items'),0,'SQL-looking query is data');
select is(pg_temp.find_title(' sample ')->'query'->>'query',' sample ','intentional query spaces preserved');
select is(jsonb_array_length(pg_temp.find_title(repeat('😀',200))->'items'),0,'200 Unicode query code points accepted');
select throws_ok($q$select pg_temp.find_title(repeat('😀',201))$q$,'22023','Invalid glasses search','201 Unicode query code points rejected');
select throws_ok($q$select pg_temp.find_title(null)$q$,'22023','Invalid glasses search','null query rejected');
select throws_ok($q$select pg_temp.find_title('')$q$,'22023','Invalid glasses search','empty query rejected');
select throws_ok($q$select pg_temp.find_title(chr(160))$q$,'22023','Invalid glasses search','Unicode blank rejected');
select throws_ok($q$select pg_temp.find_title(E'A\nB')$q$,'22023','Invalid glasses search','control characters rejected');
select throws_ok($q$select pg_temp.find_title('Search',kind:='timer')$q$,'22023','Invalid glasses search','unknown classification rejected');
select throws_ok($q$select pg_temp.find_title('Search',root_only:=null)$q$,'22023','Invalid glasses search','null unfoldered flag rejected');
select throws_ok($q$select pg_temp.find_title('Search',folder:='20000000-0000-4000-8000-000000000001',root_only:=true)$q$,
  '22023','Invalid glasses search','contradictory folder scope rejected');
select throws_ok($q$select pg_temp.find_title('Search',folder:='20000000-0000-4000-8000-000000000002')$q$,
  'P0002','Folder unavailable','foreign folder rejected even if there would be no matches');
select throws_ok($q$select pg_temp.find_title('Search',folder:='99999999-9999-4999-8999-999999999999')$q$,
  'P0002','Folder unavailable','missing folder is indistinguishable');
select throws_ok($q$select public.glasses_search(decode(repeat('ab',32),'hex'),'Search')$q$,
  '28000','Glasses authorization required','legacy credential cannot search');
select throws_ok($q$select public.glasses_search(null,'Search')$q$,
  '28000','Glasses authorization required','null credential cannot search');
select is((select jsonb_agg(to_jsonb(s) order by id) from public.scripts s),(select rows from search_before),'search never rewrites saved records');
update auth.users set email_confirmed_at=null where id='11111111-1111-4111-8111-111111111111';
select throws_ok($q$select pg_temp.find_title('Search')$q$,'42501','Verified account required','current verification required on every search');
update auth.users set email_confirmed_at=clock_timestamp(),is_anonymous=true where id='11111111-1111-4111-8111-111111111111';
select throws_ok($q$select pg_temp.find_title('Search')$q$,'42501','Verified account required','anonymous account cannot search');
update auth.users set is_anonymous=false where id='11111111-1111-4111-8111-111111111111';

-- Representative local sparse-match plan/latency; no forced planner settings.
insert into public.scripts(owner_id,title)
  select '11111111-1111-4111-8111-111111111111',
    case when n%2000=0 then 'Sparse performance needle' else 'Synthetic baseline '||n end
  from generate_series(1,10000) as series(n);
analyze public.scripts;
create function pg_temp.search_plan() returns jsonb language plpgsql as $$
declare result jsonb;
begin
  execute $plan$explain (analyze,buffers,format json)
    select id from public.scripts
    where owner_id='11111111-1111-4111-8111-111111111111'
      and strpos(lower(title),'sparse performance needle')>0
    order by id limit 6$plan$ into result;
  return result;
end;
$$;
create temporary table search_explain as select pg_temp.search_plan() as plan;
select ok((select plan::text like '%scripts_owner_search%' from search_explain),'representative 10k-title keyset uses owner/search index');
select diag('Local 10k-title sparse search execution_ms='||(select plan->0->>'Execution Time' from search_explain));
select is(jsonb_array_length(pg_temp.find_title('Sparse performance needle')->'items'),5,'sparse matches are found beyond the first listing page');
update private.glasses_connections set revoked_at=clock_timestamp(),credential_hash=null
  where credential_hash=decode(repeat('71',32),'hex');
select throws_ok($q$select pg_temp.find_title('Search')$q$,'28000','Glasses authorization required','revocation denies subsequent search');
select * from finish();
rollback;
