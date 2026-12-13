-- #619 E3 — Quantité saisie directement, dans le moteur de métrés existant (`btp_takeoffs`).
--
-- Décision d'Ahmed (13/12/2026) : une quantité peut être saisie sans métré détaillé, avec la provenance « saisie ».
-- Le même moteur, les mêmes révisions append-only, la même validation (`takeoffs.client_validation`), le même gel après
-- attribution et le même budget : une révision « saisie » est une révision calculée dont la justification porte
-- `entry = 'direct'` et `provenance = 'saisie'`. Aucune dimension, aucun prix, aucun montant n'est créé ; la quantité
-- est dans l'unité du modèle publié de l'ouvrage (lecture seule du modèle : seule son unité de sortie sert).
-- Réservé aux ouvrages du référentiel qui ont un modèle publié (la liaison métré/modèle reste obligatoire) ;
-- un ouvrage libre se quantifie par une modification de périmètre ou reste sans quantité.
begin;

create function dao_private.btp_takeoff_enter_quantity_v1(p_input jsonb, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid(); v_hash text; prior dao_private.btp_takeoff_command_receipts; result jsonb;
  v_project uuid; v_item public.project_work_items; v_takeoff public.btp_takeoffs; template record;
  v_takeoff_id uuid; v_expected integer; v_revision integer; v_scope text; v_label text; v_value numeric; v_unit text;
  v_reference text; justification jsonb; formula jsonb;
begin
  if actor is null or not dao_private.account_active(actor) or p_input is null or jsonb_typeof(p_input) <> 'object'
     or coalesce(p_idempotency_key, '') !~ '^[A-Za-z0-9._:-]{8,100}$'
     or exists (select 1 from jsonb_object_keys(p_input) k where k <> all(array['projectId','workItemId','takeoffId','expectedRevision','scopeKey','label','quantity','reference'])) then
    raise exception using errcode='22023', message='invalid quantity entry';
  end if;
  v_hash := encode(sha256(convert_to('enter_quantity:' || p_input::text, 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtextextended(actor::text || ':btp-takeoff:' || p_idempotency_key, 0));
  select * into prior from dao_private.btp_takeoff_command_receipts where actor_id = actor and idempotency_key = p_idempotency_key;
  if found then
    if prior.action <> 'enter_quantity' or prior.payload_sha256 <> v_hash then raise exception using errcode='22023', message='idempotency key already used'; end if;
    return prior.result;
  end if;
  begin
    v_project := (p_input->>'projectId')::uuid; v_takeoff_id := nullif(p_input->>'takeoffId', '')::uuid;
    v_expected := nullif(p_input->>'expectedRevision', '')::integer;
  exception when others then raise exception using errcode='22023', message='invalid project, takeoff or revision'; end;
  if not (dao_private.owner(v_project) or dao_private.manages_project(v_project)) then
    raise exception using errcode='42501', message='project takeoff write access required'; end if;
  v_scope := coalesce(p_input->>'scopeKey', 'saisie'); v_label := btrim(coalesce(p_input->>'label', ''));
  v_reference := nullif(btrim(coalesce(p_input->>'reference', '')), '');
  if v_scope !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$' or length(v_label) not between 1 and 160
     or (v_reference is not null and length(v_reference) > 300)
     or jsonb_typeof(p_input->'quantity') is distinct from 'object'
     or exists (select 1 from jsonb_object_keys(p_input->'quantity') k where k <> all(array['value','unit']))
     or coalesce(p_input->'quantity'->>'value', '') !~ '^(0|[1-9][0-9]{0,8})(\.[0-9]{1,6})?$' then
    raise exception using errcode='22023', message='invalid quantity entry'; end if;
  v_value := (p_input->'quantity'->>'value')::numeric; v_unit := p_input->'quantity'->>'unit';
  if v_value <= 0 then raise exception using errcode='22023', message='quantity must be positive'; end if;

  if v_takeoff_id is null then
    begin select * into v_item from public.project_work_items i where i.id = (p_input->>'workItemId')::uuid and i.project_id = v_project;
    exception when others then raise exception using errcode='22023', message='invalid work item'; end;
    if v_item.id is null or v_item.status <> 'active' then raise exception using errcode='P0002', message='project work item not found'; end if;
    if v_item.work_id is null then raise exception using errcode='22023', message='direct quantity needs a catalogue work', hint='quantity_requires_catalogue_work'; end if;
  else
    select * into v_takeoff from public.btp_takeoffs t where t.id = v_takeoff_id and t.project_id = v_project for update;
    if not found then raise exception using errcode='P0002', message='takeoff not found'; end if;
    if v_expected is null or v_expected <> v_takeoff.current_revision then raise exception using errcode='40001', message='takeoff revision changed'; end if;
    select * into v_item from public.project_work_items i where i.id = v_takeoff.project_work_item_id;
    if v_item.id is null or v_item.work_id is null then raise exception using errcode='22023', message='takeoff is not linked to a catalogue work item'; end if;
  end if;
  select m.id, m.catalog_version_id, m.output_unit_code, m.rounding_scale into template
  from public.btp_measurement_templates m join public.btp_works w on w.id = m.work_id and w.catalog_version_id = m.catalog_version_id
    join public.btp_catalog_versions v on v.id = m.catalog_version_id
  where m.work_id = v_item.work_id and m.catalog_version_id = v_item.catalog_version_id and m.active and w.active and v.status = 'published' limit 1;
  if not found then raise exception using errcode='P0002', message='published measurement template not found', hint='work_item_model_unavailable'; end if;
  if v_unit is distinct from template.output_unit_code then
    raise exception using errcode='22023', message='quantity unit must be the work unit', hint='quantity_unit_mismatch'; end if;
  v_value := round(v_value, template.rounding_scale);
  if v_value <= 0 then raise exception using errcode='22023', message='quantity rounds to zero'; end if;

  if v_takeoff_id is null then
    insert into public.btp_takeoffs(project_id, catalog_version_id, work_id, template_id, scope_key, label, created_by, project_work_item_id)
    values (v_project, template.catalog_version_id, v_item.work_id, template.id, v_scope, v_label, actor, v_item.id) returning * into v_takeoff;
  end if;
  v_revision := v_takeoff.current_revision + 1;
  formula := jsonb_build_object('engineVersion', 'dao-takeoff-entry-v1', 'entry', 'direct', 'templateId', template.id,
    'catalogVersionId', template.catalog_version_id, 'outputUnitCode', template.output_unit_code);
  justification := jsonb_build_object('status', 'calculated', 'entry', 'direct', 'provenance', 'saisie',
    'result', jsonb_build_object('value', v_value, 'unit', template.output_unit_code, 'roundingScale', template.rounding_scale),
    'enteredBy', actor, 'reference', v_reference, 'catalogVersionId', template.catalog_version_id, 'templateId', template.id,
    'workId', v_item.work_id, 'engineVersion', 'dao-takeoff-entry-v1');
  insert into public.btp_takeoff_revisions(takeoff_id, revision, calculation_status, canonical_inputs, formula_snapshot, justification, input_sha256, result_sha256, created_by)
  values (v_takeoff.id, v_revision, 'calculated', '{}'::jsonb, formula, justification,
    encode(sha256(convert_to((p_input->'quantity')::text, 'UTF8')), 'hex'), encode(sha256(convert_to(justification::text, 'UTF8')), 'hex'), actor);
  if v_takeoff.status = 'validated' then
    insert into public.btp_takeoff_events(takeoff_id, revision, event_type, actor_id, note)
    values (v_takeoff.id, v_revision, 'validation_invalidated', actor, 'Nouvelle quantité saisie ; résultat validé précédent conservé dans l’historique.');
  end if;
  update public.btp_takeoffs set current_revision = v_revision, status = 'draft', label = v_label, updated_at = now() where id = v_takeoff.id;
  insert into public.btp_takeoff_events(takeoff_id, revision, event_type, actor_id) values (v_takeoff.id, v_revision, 'calculated', actor);
  result := dao_private.btp_takeoff_payload(v_takeoff.id);
  insert into dao_private.btp_takeoff_command_receipts(actor_id, idempotency_key, action, payload_sha256, result)
  values (actor, p_idempotency_key, 'enter_quantity', v_hash, result);
  return result;
end; $$;

create function public.btp_takeoff_enter_quantity_v1(p_input jsonb, p_idempotency_key text) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.btp_takeoff_enter_quantity_v1($1, $2); $$;

revoke all on function dao_private.btp_takeoff_enter_quantity_v1(jsonb, text) from public, anon, authenticated;
grant execute on function dao_private.btp_takeoff_enter_quantity_v1(jsonb, text) to authenticated, service_role;
revoke all on function public.btp_takeoff_enter_quantity_v1(jsonb, text) from public, anon;
grant execute on function public.btp_takeoff_enter_quantity_v1(jsonb, text) to authenticated, service_role;

commit;
