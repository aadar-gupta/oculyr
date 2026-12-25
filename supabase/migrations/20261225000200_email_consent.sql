-- One optional email subscription, independent of profile and workspace saves.
create table private.email_consent (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  opted_in boolean not null default false,
  changed_at timestamptz not null default now()
);
alter table private.email_consent enable row level security;
revoke all on private.email_consent from public,anon,authenticated,service_role;

create function private.initialize_email_consent() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.email_consent(owner_id,opted_in)
    values(new.id,coalesce(new.raw_user_meta_data->'email_opt_in' = 'true'::jsonb,false));
  return new;
end;
$$;
revoke all on function private.initialize_email_consent() from public,anon,authenticated,service_role;
create trigger initialize_email_consent after insert on auth.users
  for each row execute function private.initialize_email_consent();
-- Do not infer consent from pre-existing metadata.
insert into private.email_consent(owner_id) select id from auth.users;

create function public.email_consent(expected_owner uuid, new_choice boolean default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  if actor is null or actor is distinct from expected_owner or not exists (
    select 1 from auth.users where id=actor and email_confirmed_at is not null
      and is_anonymous is false and deleted_at is null
  ) then
    raise exception using errcode='42501',message='Verified account required';
  end if;
  if new_choice is not null then
    update private.email_consent set opted_in=new_choice,changed_at=clock_timestamp()
      where owner_id=actor and opted_in is distinct from new_choice;
  end if;
  return (select opted_in from private.email_consent where owner_id=actor);
end;
$$;
revoke all on function public.email_consent(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.email_consent(uuid,boolean) to authenticated;
