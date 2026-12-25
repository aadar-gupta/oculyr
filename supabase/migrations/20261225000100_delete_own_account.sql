-- The argument is a stale-account guard. Only the signed subject can be deleted.
-- Require a live, newly password-authenticated session, not a refreshed old JWT.
create function public.delete_own_account(expected_owner uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null or actor is distinct from expected_owner
    or not coalesce(auth.jwt()->'amr' @> '[{"method":"password"}]'::jsonb, false)
    or not exists (
      select 1 from auth.sessions s
      where s.user_id = actor and s.id = (auth.jwt()->>'session_id')::uuid
        and s.created_at between now() - interval '2 minutes' and now()
        and (s.not_after is null or s.not_after > now())
    ) then
    raise exception using errcode = '42501', message = 'Fresh password authentication required';
  end if;

  -- Existing owner foreign keys cascade through both public and private data.
  delete from auth.users u where u.id = actor and u.email_confirmed_at is not null
    and u.is_anonymous is false and u.deleted_at is null
    and (u.banned_until is null or u.banned_until <= now());
  if not found then
    raise exception using errcode = '42501', message = 'Verified account required';
  end if;
  return true;
end;
$$;
revoke all on function public.delete_own_account(uuid) from public, anon, authenticated, service_role;
grant execute on function public.delete_own_account(uuid) to authenticated;
