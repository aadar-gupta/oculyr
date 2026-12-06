create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();
insert into auth.users(id, raw_user_meta_data) values
  ('11111111-1111-4111-8111-111111111111', '{"display_name":"Owner A","role":"admin"}'),
  ('22222222-2222-4222-8222-222222222222', '{"display_name":42}');
insert into public.folders(id, owner_id, name) values
  ('20000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'A folder'),
  ('20000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'B folder');
insert into public.scripts(id, owner_id, folder_id, title, text_type, default_mode) values
  ('10000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
    '20000000-0000-4000-8000-000000000001', 'A script', 'song', 'bpm'),
  ('10000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222',
    '20000000-0000-4000-8000-000000000002', 'B script', 'speech', 'manual');
insert into public.script_lines(id, owner_id, script_id, position, text) values
  ('30000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', '10000000-0000-4000-8000-000000000001', 0, 'Alpha'),
  ('30000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', '10000000-0000-4000-8000-000000000001', 1, ''),
  ('30000000-0000-4000-8000-000000000003', '22222222-2222-4222-8222-222222222222', '10000000-0000-4000-8000-000000000002', 0, 'Other');
insert into public.setlists(id, owner_id, name) values
  ('40000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'A setlist'),
  ('40000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'B setlist');
insert into public.setlist_items(id, owner_id, setlist_id, script_id, position) values
  ('50000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', '40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 0),
  ('50000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', '40000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 0);
insert into public.devices(id, owner_id, name) values
  ('60000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'A glasses'),
  ('60000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'B glasses');
insert into private.device_credentials(device_id, owner_id, credential_hash)
  values ('60000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', decode(repeat('ab',32),'hex'));
insert into private.pairing_requests(code_hash, proof_hash, expires_at)
  values (decode(repeat('cd',32),'hex'), decode(repeat('ef',32),'hex'), now() + interval '10 minutes');

create function pg_temp.login(actor uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(actor::text,''), true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub',actor,'role','authenticated')::text, true);
end;
$$;
create function pg_temp.write_script(patch jsonb, cues jsonb default
  '[{"id":"30000000-0000-4000-8000-000000000001","position":0,"text":"Alpha"},
    {"id":"30000000-0000-4000-8000-000000000002","position":1,"text":""}]')
returns bigint language sql as $$
  select (public.save_script('10000000-0000-4000-8000-000000000001',
    (select version from public.scripts where id = '10000000-0000-4000-8000-000000000001'),
    patch, cues)).version;
$$;
