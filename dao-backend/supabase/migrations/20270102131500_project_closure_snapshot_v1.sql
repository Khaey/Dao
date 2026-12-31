create or replace function dao_private.project_closure_json(p_project_id uuid, p_actor uuid, p_observer boolean) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_last public.project_closure_events; v_owner boolean := dao_private.owner(p_project_id); v_open boolean; v_remaining jsonb;
begin
  select * into v_last from public.project_closure_events where project_id = p_project_id order by seq desc limit 1;
  select p.status <> 'archived' into v_open from public.projects p where p.id = p_project_id;
  if v_owner or p_observer then v_remaining := dao_private.project_closure_remaining(p_project_id); end if;
  -- Un Artisan sait que le chantier est clôturé, sans rien apprendre des autres lots.
  return jsonb_build_object('closed', coalesce(v_last.event_type = 'closed', false), 'at', v_last.created_at,
    'reason', case when v_remaining is not null then v_last.reason end, 'remaining', v_remaining,
    'remainingAtClosure', case when (v_owner or p_observer) and v_last.event_type = 'closed' then v_last.remaining end,
    'canSetRule', v_owner and v_open,
    'canClose', v_owner and v_open and coalesce(v_last.event_type <> 'closed', true) and (v_remaining->>'lots')::int > 0,
    'canReopen', v_owner and v_open and coalesce(v_last.event_type = 'closed', false));
end; $$;
