-- #619 S2 — Usage et échelle du chantier (refonte métier CLAUDE 2).
--
-- Chaque chantier est décrit par trois réglages, sans mode : nature (`project_type`, existante),
-- usage et échelle. Codes fermés et stables, contrat unique partagé avec les gabarits #614 (S4) :
-- voir dao-backend/src/project-profile/contract.ts, qui reprend exactement les mêmes listes.
--   * L'existant reçoit `unspecified` (« Non précisé »).
--   * Modifiable tant que le chantier et sa version courante sont en brouillon (mêmes droits que
--     update_project_draft) ; figé dans la version soumise (freeze_review_snapshot, inchangé) et
--     dans la publication (publication_identity_guard, inchangé), recopié depuis la version publiée.
--   * L'usage et l'échelle ne présélectionnent aucun ouvrage, n'induisent ni quantité, ni prix, ni
--     durée, ne masquent aucune capacité et ne changent aucun droit.
--   * L'assistant BTP (et la reprise du simulateur public, qui passe par lui) garde l'usage et
--     l'échelle sur son brouillon et les recopie sur le chantier au moment de sa création.
-- Aucune fonction existante n'est redéfinie : les RPC historiques restent identiques.
begin;

alter table public.projects
  add column usage_code text not null default 'unspecified',
  add column scale_code text not null default 'unspecified';
alter table public.project_versions
  add column usage_code text not null default 'unspecified',
  add column scale_code text not null default 'unspecified';
alter table public.publications
  add column usage_code text not null default 'unspecified',
  add column scale_code text not null default 'unspecified';
alter table public.project_assistant_drafts
  add column usage_code text not null default 'unspecified',
  add column scale_code text not null default 'unspecified';

do $$
declare t text;
begin
  foreach t in array array['projects','project_versions','publications','project_assistant_drafts'] loop
    execute format($f$alter table public.%I add constraint %I check (usage_code in ('unspecified','housing_individual',
      'housing_collective','health','education','industry','retail','office','logistics','hospitality','infrastructure','other'))$f$,
      t, t || '_usage_code_check');
    execute format($f$alter table public.%I add constraint %I check (scale_code in ('unspecified','small_works','dwelling',
      'building','multi_building'))$f$, t, t || '_scale_code_check');
  end loop;
end $$;

-- Une nouvelle version (correction, révision par le gestionnaire) reprend le profil courant du chantier
-- lorsqu'elle ne le précise pas.
create function dao_private.project_version_profile_default() returns trigger
language plpgsql security definer set search_path='' as $$
declare p public.projects;
begin
  select * into p from public.projects where id = NEW.project_id;
  if NEW.usage_code = 'unspecified' then NEW.usage_code := coalesce(p.usage_code, 'unspecified'); end if;
  if NEW.scale_code = 'unspecified' then NEW.scale_code := coalesce(p.scale_code, 'unspecified'); end if;
  return NEW;
end; $$;
create trigger project_version_profile_default before insert on public.project_versions
  for each row execute function dao_private.project_version_profile_default();

-- La publication fige toujours le profil de la version publiée, quel que soit l'appelant.
create function dao_private.publication_profile_from_version() returns trigger
language plpgsql security definer set search_path='' as $$
declare v public.project_versions;
begin
  select * into v from public.project_versions where id = NEW.project_version_id and project_id = NEW.project_id;
  if v.id is not null then NEW.usage_code := v.usage_code; NEW.scale_code := v.scale_code; end if;
  return NEW;
end; $$;
create trigger publication_profile_from_version before insert on public.publications
  for each row execute function dao_private.publication_profile_from_version();

create function dao_private.require_project_profile_codes(p_usage text, p_scale text) returns void
language plpgsql immutable set search_path='' as $$
begin
  if p_usage is null or p_usage not in ('unspecified','housing_individual','housing_collective','health','education','industry',
       'retail','office','logistics','hospitality','infrastructure','other')
     or p_scale is null or p_scale not in ('unspecified','small_works','dwelling','building','multi_building') then
    raise exception using errcode='22023', message='invalid project usage or scale';
  end if;
end; $$;

create function dao_private.set_project_profile_v1(p_project_id uuid, p_usage text, p_scale text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_version public.project_versions;
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid()) or not dao_private.can_prepare_project(p_project_id) then
    raise exception using errcode='42501', message='project ownership required';
  end if;
  perform dao_private.require_project_profile_codes(p_usage, p_scale);
  if not exists(select 1 from public.projects p where p.id = p_project_id and p.status = 'draft') then
    raise exception using errcode='23514', message='project must be draft';
  end if;
  select * into v_version from public.project_versions
    where project_id = p_project_id and status = 'draft' order by version_no desc limit 1;
  if v_version.id is null then raise exception using errcode='23503', message='draft project version required'; end if;
  update public.projects set usage_code = p_usage, scale_code = p_scale where id = p_project_id;
  update public.project_versions set usage_code = p_usage, scale_code = p_scale where id = v_version.id;
  return jsonb_build_object('projectId', p_project_id, 'projectVersionId', v_version.id, 'usageCode', p_usage, 'scaleCode', p_scale);
end; $$;

create function dao_private.set_project_assistant_draft_profile_v1(p_draft_id uuid, p_usage text, p_scale text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v public.project_assistant_drafts;
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501', message='active authentication required';
  end if;
  perform dao_private.require_project_profile_codes(p_usage, p_scale);
  select * into v from public.project_assistant_drafts where id = p_draft_id and owner_id = auth.uid() for update;
  if v.id is null then raise exception using errcode='P0002', message='assistant draft not found'; end if;
  if v.status <> 'draft' then raise exception using errcode='23514', message='assistant draft is closed'; end if;
  update public.project_assistant_drafts set usage_code = p_usage, scale_code = p_scale, updated_at = now()
    where id = v.id returning * into v;
  return jsonb_build_object('draftId', v.id, 'revision', v.revision, 'usageCode', v.usage_code, 'scaleCode', v.scale_code);
end; $$;

-- Création du chantier depuis l'assistant : le profil du brouillon est recopié sur le chantier et sa
-- version brouillon, sans redéfinir create_project_from_assistant_draft_v1.
create function dao_private.assistant_draft_profile_to_project() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if NEW.status = 'created' and OLD.status <> 'created' and NEW.created_project_id is not null
     and (NEW.usage_code <> 'unspecified' or NEW.scale_code <> 'unspecified') then
    update public.projects set usage_code = NEW.usage_code, scale_code = NEW.scale_code
      where id = NEW.created_project_id and status = 'draft';
    update public.project_versions set usage_code = NEW.usage_code, scale_code = NEW.scale_code
      where project_id = NEW.created_project_id and status = 'draft';
  end if;
  return NEW;
end; $$;
create trigger assistant_draft_profile_to_project after update of status on public.project_assistant_drafts
  for each row execute function dao_private.assistant_draft_profile_to_project();

create function public.set_project_profile_v1(p_project_id uuid, p_usage text, p_scale text) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.set_project_profile_v1($1, $2, $3); $$;
create function public.set_project_assistant_draft_profile_v1(p_draft_id uuid, p_usage text, p_scale text) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.set_project_assistant_draft_profile_v1($1, $2, $3); $$;

revoke all on function dao_private.project_version_profile_default(), dao_private.publication_profile_from_version(),
  dao_private.assistant_draft_profile_to_project(), dao_private.require_project_profile_codes(text, text)
  from public, anon, authenticated;
revoke all on function dao_private.set_project_profile_v1(uuid, text, text),
  dao_private.set_project_assistant_draft_profile_v1(uuid, text, text) from public, anon, authenticated;
grant execute on function dao_private.set_project_profile_v1(uuid, text, text),
  dao_private.set_project_assistant_draft_profile_v1(uuid, text, text) to authenticated, service_role;
revoke all on function public.set_project_profile_v1(uuid, text, text),
  public.set_project_assistant_draft_profile_v1(uuid, text, text) from public, anon;
grant execute on function public.set_project_profile_v1(uuid, text, text),
  public.set_project_assistant_draft_profile_v1(uuid, text, text) to authenticated, service_role;

commit;
