-- Metadata-only owner reconciliation; existing cancel behavior and budgets are unchanged.
create function public.handoff_status(p_owner uuid,p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r private.session_handoffs;
begin
  perform private.connect_actor(p_owner);
  select * into r from private.session_handoffs where id=p_id and owner_id=p_owner for update;
  if not found then raise exception using errcode='P0002',message='Handoff unavailable'; end if;
  -- Recheck after obtaining the lock, including races with consume/cancel.
  if r.state='ready' and r.expires_at<=clock_timestamp() then
    update private.session_handoffs set state='expired',snapshot=null,code_hash=null,proof_hash=null where id=r.id;
    r.state := 'expired';
  end if;
  perform private.connect_actor(p_owner);
  return jsonb_build_object('id',r.id,'expiresAt',r.expires_at,'state',r.state);
end;
$$;
revoke all on function public.handoff_status(uuid,uuid) from public, anon, authenticated;
grant execute on function public.handoff_status(uuid,uuid) to service_role;
