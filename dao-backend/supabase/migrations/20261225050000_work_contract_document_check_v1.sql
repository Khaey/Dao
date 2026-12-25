-- #900 — Contrôle automatique du contrat signé déposé.
-- Le contrôle du dossier technique est fait à la main par un Gestionnaire affecté : sur un chantier sans Gestionnaire, le
-- document déposé restait en quarantaine et l'autre partie ne pouvait jamais l'ouvrir ni le confirmer.
-- Comme pour les devis et les questions techniques, le serveur vérifie la taille et le vrai type du fichier. Ici la décision est
-- réservée au serveur (service_role) et limitée au fichier privé, non versionné, d'une partie dont le contrat accepte un dépôt.
-- Aucune confirmation n'est faite à la place d'une partie.
begin;

create function dao_private.work_contract_document_check_v1(p_contract_id uuid, p_document_id uuid, p_actor uuid, p_step text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_award uuid; v_party text; v_contract public.work_contracts; v_doc public.documents;
begin
  if p_step is null or p_step not in ('read','approve') then raise exception using errcode='22023', message='invalid check step'; end if;
  if p_actor is null or not dao_private.account_active(p_actor) then
    raise exception using errcode='42501', message='active authentication required'; end if;
  select c.award_id into v_award from public.work_contracts c where c.id = p_contract_id;
  if v_award is null then raise exception using errcode='P0002', message='contract not found'; end if;
  v_party := dao_private.work_contract_party(v_award, p_actor);
  if v_party is null then raise exception using errcode='42501', message='award party required'; end if;
  select c.* into v_contract from public.work_contracts c where c.id = p_contract_id;
  select d.* into v_doc from public.documents d where d.id = p_document_id for update;
  if v_doc.id is null or v_doc.owner_id <> p_actor or v_doc.project_id <> v_contract.project_id or v_doc.share_scope <> 'owner_only'
     or exists (select 1 from public.document_revisions r where r.document_id = v_doc.id) then
    raise exception using errcode='42501', message='document is not authorized'; end if;
  if p_step = 'approve' and v_doc.status = 'quarantined' then
    v_contract := dao_private.work_contract_current(v_award);
    if v_contract.id is distinct from p_contract_id
       or not (dao_private.work_contract_json(v_contract, v_party, dao_private.work_contract_open(v_award))->>'canDeposit')::boolean then
      raise exception using errcode='23514', message='contract is closed', hint='contract_closed'; end if;
    update public.documents set status = 'approved' where id = v_doc.id returning * into v_doc;
    insert into public.audit_events(actor_id, action, entity_type, entity_id, metadata)
      values (p_actor, 'work_contract_file_checked', 'document', v_doc.id, jsonb_build_object('project_id', v_doc.project_id, 'contract_id', p_contract_id, 'automatic', true));
  end if;
  return jsonb_build_object('status', v_doc.status, 'path', v_doc.object_path, 'mime', v_doc.mime_type, 'size', v_doc.size_bytes);
end; $$;

create function public.work_contract_document_check_v1(p_contract_id uuid, p_document_id uuid, p_actor uuid, p_step text) returns jsonb
language sql security definer set search_path='' as $$ select dao_private.work_contract_document_check_v1($1, $2, $3, $4); $$;
revoke all on function dao_private.work_contract_document_check_v1(uuid, uuid, uuid, text), public.work_contract_document_check_v1(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.work_contract_document_check_v1(uuid, uuid, uuid, text) to service_role;

notify pgrst, 'reload schema';
commit;
