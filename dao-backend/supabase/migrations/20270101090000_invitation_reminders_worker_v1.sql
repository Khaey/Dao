-- Rappel « Invitation bientôt expirée » : le moteur et son délai réglable existent déjà, mais seul le pg_cron de DEV l'appelait.
-- Le serveur l'appelle désormais chaque heure, comme les autres rappels. Une invitation n'est rappelée qu'une fois, même si les deux l'appellent.
begin;

create function public.send_invitation_reminders() returns integer
language plpgsql security definer set search_path='' as $$
declare result jsonb; sent integer := 0;
begin
  -- Au plus 500 rappels par passage ; le reste part à l'heure suivante.
  for i in 1..5 loop
    result := dao_private.generate_invitation_expiry_reminders(100);
    sent := sent + (result->>'generated')::integer;
    exit when not (result->>'has_more')::boolean or (result->>'generated')::integer = 0;
  end loop;
  return sent;
end; $$;
revoke all on function public.send_invitation_reminders() from public, anon, authenticated;
grant execute on function public.send_invitation_reminders() to service_role;

notify pgrst, 'reload schema';
commit;
