-- #900 — Dépôt du contrat signé par l'Artisan titulaire.
-- Un Artisan retenu sur offre n'est pas toujours membre du chantier : create_project_document lui était refusé.
-- L'autorité est ici le contrat en cours de SON attribution ; aucun droit de chantier n'est ajouté. Le document naît privé et
-- en quarantaine ; l'autre partie ne le voit qu'après le dépôt (work_contract_command_v1) et le contrôle du fichier.
begin;

create function dao_private.work_contract_document_v1(p_contract_id uuid, p_original_name text, p_mime_type text, p_size_bytes bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); v_award uuid; v_party text; v_contract public.work_contracts; v_name text; v_path text; v_id uuid;
begin
  if actor is null or not dao_private.account_active(actor) then
    raise exception using errcode='42501', message='active authentication required'; end if;
  select c.award_id into v_award from public.work_contracts c where c.id = p_contract_id;
  if v_award is null then raise exception using errcode='P0002', message='contract not found'; end if;
  v_party := dao_private.work_contract_party(v_award, actor);
  if v_party is null then raise exception using errcode='42501', message='award party required'; end if;
  v_contract := dao_private.work_contract_current(v_award);
  if v_contract.id is distinct from p_contract_id
     or not (dao_private.work_contract_json(v_contract, v_party, dao_private.work_contract_open(v_award))->>'canDeposit')::boolean then
    raise exception using errcode='23514', message='contract is closed', hint='contract_closed'; end if;
  v_name := btrim(coalesce(p_original_name, ''));
  if length(v_name) not between 1 and 255 or p_mime_type is null or p_mime_type not in ('application/pdf','image/jpeg','image/png','image/webp')
     or p_size_bytes is null or p_size_bytes not between 1 and 20971520 then
    raise exception using errcode='22023', message='invalid contract document'; end if;
  v_path := 'project/' || v_contract.project_id::text || '/' || gen_random_uuid()::text || '-contrat.'
    || case p_mime_type when 'application/pdf' then 'pdf' when 'image/jpeg' then 'jpg' when 'image/png' then 'png' else 'webp' end;
  insert into public.documents(project_id, owner_id, object_path, original_name, mime_type, size_bytes)
    values (v_contract.project_id, actor, v_path, v_name, p_mime_type, p_size_bytes) returning id into v_id;
  return jsonb_build_object('documentId', v_id, 'path', v_path);
end; $$;

create function public.work_contract_document_v1(p_contract_id uuid, p_original_name text, p_mime_type text, p_size_bytes bigint) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.work_contract_document_v1($1, $2, $3, $4); $$;
revoke all on function dao_private.work_contract_document_v1(uuid, text, text, bigint), public.work_contract_document_v1(uuid, text, text, bigint) from public, anon, authenticated;
grant execute on function dao_private.work_contract_document_v1(uuid, text, text, bigint), public.work_contract_document_v1(uuid, text, text, bigint) to authenticated;

notify pgrst, 'reload schema';
commit;
