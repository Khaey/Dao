-- #620 — Assistant BTP (#543) : moteur paramétrable dans Settings et clé IA dans le coffre serveur (#515).
--
-- Décision du propriétaire (12/12/2026) : modèle le moins cher, Claude Haiku 5.5, choisi dans Settings,
-- avec retour possible au moteur à règles.
-- * Réglage global `assistant.ai_model` (enum) : rules | claude-haiku-5-5 (défaut) | claude-sonnet-5-5.
-- * Registre des intégrations : catégorie « ai », connecteur installé « anthropic_claude » (sandbox / DEV).
--   La clé est saisie dans Intégrations & API et reste dans Supabase Vault.
-- * `assistant_ai_runtime_v1()` : lecture SERVEUR uniquement (service_role) du modèle choisi et de la clé.
--   Aucun rôle navigateur (anon, authenticated) ne peut l'appeler.
-- Aucune donnée existante n'est modifiée ; aucun effet juridique ou financier.
begin;

-- 1. Settings : une valeur « enum » globale est valide si elle fait partie des valeurs codées.
create or replace function dao_private.setting_value_valid(d dao_private.setting_definitions, p_value jsonb) returns boolean
language sql immutable set search_path='' as $$
  select coalesce(case d.value_type
    when 'boolean' then jsonb_typeof(p_value)='boolean'
    when 'int' then case when jsonb_typeof(p_value)='number' and (p_value#>>'{}') ~ '^-?[0-9]{1,9}$'
      then (p_value#>>'{}')::integer between d.min_value and d.max_value else false end
    when 'enum_set' then case when jsonb_typeof(p_value)='array' and jsonb_array_length(p_value) >= coalesce(d.min_items,0)
      then (select coalesce(bool_and(jsonb_typeof(e)='string' and (e#>>'{}') = any(d.allowed_values)),true) and count(distinct e)=count(*)
        from jsonb_array_elements(p_value) e) else false end
    when 'enum' then jsonb_typeof(p_value)='string' and (p_value#>>'{}') = any(d.allowed_values)
    else false end,false);
$$;

-- Résolution : les bornes ne s'appliquent qu'aux entiers (une valeur enum est renvoyée telle quelle).
create or replace function dao_private.resolve_setting(p_key text, p_user uuid, p_workspace text, p_project uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare d dao_private.setting_definitions; v jsonb; src text:='default'; o dao_private.setting_overrides;
  required text; req jsonb; condition text; owner jsonb; restricted text; opened text; narrowed jsonb;
begin
  select * into d from dao_private.setting_definitions where key=p_key and not retired;
  if not found then
    raise exception using errcode='22023', message='Paramètre inconnu';
  end if;
  if not dao_private.account_active(p_user) then
    return jsonb_build_object('value',d.default_value,'state','unavailable','source','default','reason','account_inactive');
  end if;
  if not d.implemented then
    return jsonb_build_object('value',d.default_value,'state','unavailable','source','default','reason','not_implemented');
  end if;
  if d.family='federated' then
    v:=dao_private.setting_federated_value(d.key,p_user,p_workspace,p_project);
    return jsonb_build_object('value',coalesce(v,d.default_value),'state','owner_choice',
      'source',case when v is null then 'default' else 'owner' end);
  end if;
  v:=d.default_value;
  select * into o from dao_private.setting_overrides x
    where x.key=d.key and x.scope_type='global' and dao_private.setting_override_live(x);
  if found then
    v:=o.value; src:=case when o.locked then 'global_locked' else 'global' end;
  end if;
  if src <> 'global_locked' then
    select * into o from dao_private.setting_overrides x
      where x.key=d.key and x.scope_type='role' and x.workspace=p_workspace and dao_private.setting_override_live(x);
    if found then v:=o.value; src:='role'; end if;
    if d.family='value' then
      select * into o from dao_private.setting_overrides x
        where x.key=d.key and dao_private.setting_override_live(x) and (x.workspace is null or x.workspace=p_workspace)
          and ((x.scope_type='project' and x.target_project=p_project) or (x.scope_type='account' and x.target_user=p_user))
        order by case x.scope_type when 'project' then 0 else 1 end limit 1;
      if found then v:=o.value; src:=o.scope_type; end if;
      if d.value_type='int' then v:=to_jsonb(greatest(d.min_value,least(d.max_value,(v#>>'{}')::integer))); end if;
    else
      for o in select * from dao_private.setting_overrides x
          where x.key=d.key and dao_private.setting_override_live(x) and (x.workspace is null or x.workspace=p_workspace)
            and ((x.scope_type='project' and p_project is not null and x.target_project=p_project)
              or (x.scope_type='account' and x.target_user=p_user))
          order by case x.scope_type when 'account' then 0 else 1 end loop
        if d.value_type='enum_set' then
          select coalesce(jsonb_agg(e order by ord),'[]'::jsonb) into narrowed
            from jsonb_array_elements(v) with ordinality as t(e,ord) where o.value @> jsonb_build_array(e);
          if narrowed <> v then v:=narrowed; src:=o.scope_type; end if;
        elsif o.value='false'::jsonb then restricted:=coalesce(restricted,o.scope_type);
        elsif v='false'::jsonb then opened:=coalesce(opened,o.scope_type);
        end if;
      end loop;
      if restricted is not null then v:='false'::jsonb; src:=restricted;
      elsif opened is not null then v:='true'::jsonb; src:=opened;
      end if;
    end if;
  end if;
  foreach condition in array d.conditions loop
    if not dao_private.setting_condition_met(condition) then
      return jsonb_build_object('value',v,'state','unavailable','source',src,'reason','not_configured');
    end if;
  end loop;
  foreach required in array d.requires loop
    req:=dao_private.resolve_setting(required,p_user,p_workspace,p_project);
    if req->>'state' <> 'available' then
      return jsonb_build_object('value',v,'state','unavailable','source',src,'reason','depends_on','requires',required);
    end if;
  end loop;
  if d.family='capability' and (v='false'::jsonb or v='[]'::jsonb) then
    return jsonb_build_object('value',v,'state','unavailable','source',src,'reason','restricted');
  end if;
  if d.owner_choice is not null and p_workspace='contractor' then
    owner:=dao_private.setting_federated_value(d.owner_choice,p_user,p_workspace,p_project);
    return jsonb_build_object('value',v,'state','available','source',src,'owner_choice',
      coalesce(owner,(select x.default_value from dao_private.setting_definitions x where x.key=d.owner_choice)));
  end if;
  return jsonb_build_object('value',v,'state','available','source',src);
end;
$$;

-- settings-catalog:begin (generated by `npm run settings:sync`, do not edit)
select dao_private.sync_setting_definitions(5, 'c1200dc748cb7df8cff2c15163eefba8c62e9e36f3737bfef98b79a1fb7366fe', '[{"conditions":[],"default":true,"delegable":true,"effect":"prospective","family":"capability","implemented":true,"key":"client.invite_professionals","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global","role","account","project"],"sensitivity":"normal","source":null,"type":"boolean","values":null,"workspaces":["client"]},{"conditions":[],"default":["public","targeted","invite_only"],"delegable":true,"effect":"prospective","family":"capability","implemented":true,"key":"publication.visibility_modes","less_than":null,"max":null,"min":null,"min_items":1,"owner_choice":null,"requires":[],"scopes":["global","role","account"],"sensitivity":"normal","source":null,"type":"enum_set","values":["public","targeted","invite_only"],"workspaces":["client"]},{"conditions":[],"default":true,"delegable":true,"effect":"prospective","family":"capability","implemented":true,"key":"bids.rfi","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global","role","project"],"sensitivity":"normal","source":null,"type":"boolean","values":null,"workspaces":["client","contractor"]},{"conditions":[],"default":true,"delegable":true,"effect":"prospective","family":"capability","implemented":true,"key":"bids.counter_proposals","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":"pref.contractor.counter_offers_optin","requires":[],"scopes":["global","role","account","project"],"sensitivity":"normal","source":null,"type":"boolean","values":null,"workspaces":["client","contractor"]},{"conditions":[],"default":true,"delegable":false,"effect":"prospective","family":"capability","implemented":true,"key":"bids.multi_lot","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global","role","project"],"sensitivity":"normal","source":null,"type":"boolean","values":null,"workspaces":["contractor"]},{"conditions":[],"default":true,"delegable":false,"effect":"prospective","family":"capability","implemented":true,"key":"moderation.portfolio_edit_review","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global"],"sensitivity":"sensitive","source":null,"type":"boolean","values":null,"workspaces":["contractor"]},{"conditions":[],"default":true,"delegable":true,"effect":"prospective","family":"capability","implemented":true,"key":"bids.quote_pdf","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global","role","account"],"sensitivity":"normal","source":null,"type":"boolean","values":null,"workspaces":["contractor"]},{"conditions":[],"default":true,"delegable":true,"effect":"prospective","family":"capability","implemented":true,"key":"bids.quote_lines","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global","role","account"],"sensitivity":"normal","source":null,"type":"boolean","values":null,"workspaces":["contractor"]},{"conditions":[],"default":true,"delegable":true,"effect":"prospective","family":"capability","implemented":true,"key":"bids.proposed_sub_lots","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global","role","account"],"sensitivity":"normal","source":null,"type":"boolean","values":null,"workspaces":["contractor"]},{"conditions":[],"default":true,"delegable":true,"effect":"prospective","family":"capability","implemented":true,"key":"client.offer_comparison","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global","role","account","project"],"sensitivity":"normal","source":null,"type":"boolean","values":null,"workspaces":["client"]},{"conditions":["contract_runtime_enabled"],"default":true,"delegable":false,"effect":"prospective","family":"capability","implemented":true,"key":"contract.preparation_after_award","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global","role","account"],"sensitivity":"sensitive","source":null,"type":"boolean","values":null,"workspaces":["client"]},{"conditions":[],"default":true,"delegable":false,"effect":"prospective","family":"capability","implemented":true,"key":"contract.precontract_agreement","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global","role","project"],"sensitivity":"sensitive","source":null,"type":"boolean","values":null,"workspaces":["client","contractor"]},{"conditions":[],"default":false,"delegable":false,"effect":"prospective","family":"capability","implemented":true,"key":"takeoffs.client_validation","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global","project"],"sensitivity":"sensitive","source":null,"type":"boolean","values":null,"workspaces":["client"]},{"conditions":[],"default":true,"delegable":false,"effect":"prospective","family":"capability","implemented":true,"key":"client.project_assistant","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global","role","account"],"sensitivity":"normal","source":null,"type":"boolean","values":null,"workspaces":["client"]},{"conditions":[],"default":30,"delegable":false,"effect":"prospective","family":"value","implemented":true,"key":"publication.default_submission_days","less_than":null,"max":90,"min":7,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global"],"sensitivity":"normal","source":null,"type":"int","values":null,"workspaces":["client"]},{"conditions":[],"default":7,"delegable":false,"effect":"prospective","family":"value","implemented":true,"key":"invitations.ttl_days","less_than":null,"max":30,"min":1,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global"],"sensitivity":"normal","source":null,"type":"int","values":null,"workspaces":["client","contractor"]},{"conditions":[],"default":24,"delegable":false,"effect":"prospective","family":"value","implemented":true,"key":"invitations.reminder_hours_before","less_than":{"factor":24,"key":"invitations.ttl_days"},"max":72,"min":1,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global"],"sensitivity":"normal","source":null,"type":"int","values":null,"workspaces":["client","contractor"]},{"conditions":[],"default":20,"delegable":false,"effect":"live","family":"value","implemented":true,"key":"messaging.max_per_minute","less_than":null,"max":60,"min":5,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global"],"sensitivity":"sensitive","source":null,"type":"int","values":null,"workspaces":["client","contractor","staff"]},{"conditions":[],"default":20,"delegable":false,"effect":"prospective","family":"value","implemented":true,"key":"uploads.max_file_mb","less_than":null,"max":20,"min":1,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global"],"sensitivity":"sensitive","source":null,"type":"int","values":null,"workspaces":["client","contractor","staff"]},{"conditions":[],"default":30,"delegable":false,"effect":"prospective","family":"value","implemented":true,"key":"reviews.response_edit_days","less_than":null,"max":90,"min":0,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global"],"sensitivity":"normal","source":null,"type":"int","values":null,"workspaces":["contractor"]},{"conditions":[],"default":"claude-haiku-5-5","delegable":false,"effect":"live","family":"value","implemented":true,"key":"assistant.ai_model","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global"],"sensitivity":"sensitive","source":null,"type":"enum","values":["rules","claude-haiku-5-5","claude-sonnet-5-5"],"workspaces":["staff"]},{"conditions":[],"default":true,"delegable":false,"effect":"prospective","family":"catalog","implemented":true,"key":"catalog.trades.active","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global"],"sensitivity":"sensitive","source":"public.trades.active","type":"boolean","values":null,"workspaces":["staff"]},{"conditions":[],"default":"client","delegable":false,"effect":"live","family":"federated","implemented":true,"key":"pref.workspace","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":[],"sensitivity":"normal","source":"public.profiles.last_workspace","type":"enum","values":["client","contractor"],"workspaces":["client","contractor"]},{"conditions":[],"default":true,"delegable":false,"effect":"live","family":"federated","implemented":true,"key":"pref.notify.invitation_expiring","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":[],"sensitivity":"normal","source":"public.notification_preferences.invitation_expiring","type":"boolean","values":null,"workspaces":["client","contractor"]},{"conditions":[],"default":false,"delegable":false,"effect":"live","family":"federated","implemented":true,"key":"pref.contractor.counter_offers_optin","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":[],"sensitivity":"normal","source":"public.contractor_profiles.allow_counter_offers","type":"boolean","values":null,"workspaces":["contractor"]},{"conditions":[],"default":{"email":false,"exact_address":false,"phone":false,"social_links":false,"website":false,"whatsapp":false},"delegable":false,"effect":"live","family":"federated","implemented":true,"key":"pref.contractor.contact_visibility","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":[],"sensitivity":"normal","source":"public.contractor_profile_details.show_*","type":"flags","values":["website","phone","whatsapp","email","social_links","exact_address"],"workspaces":["contractor"]},{"conditions":[],"default":false,"delegable":false,"effect":"live","family":"federated","implemented":true,"key":"project.contract_enabled","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":[],"sensitivity":"normal","source":"public.project_contract_settings.enabled","type":"boolean","values":null,"workspaces":["client"]}]'::jsonb);
-- settings-catalog:end

-- 2. Registre des intégrations : catégorie « Intelligence artificielle ».
alter table dao_private.provider_manifests drop constraint provider_manifests_category_check;
alter table dao_private.provider_manifests add constraint provider_manifests_category_check
  check (category in ('signature','escrow','payment','maps','individual_identity','business_identity','messaging','documents','ai'));
alter table dao_private.provider_policies drop constraint provider_policies_category_check;
alter table dao_private.provider_policies add constraint provider_policies_category_check
  check (category in ('signature','escrow','payment','maps','individual_identity','business_identity','messaging','documents','ai'));

insert into dao_private.provider_manifests(provider_id,manifest_version,label,category,status,adapter_version,countries,capabilities,environments,auth_modes,live_locked,connection_check_supported,fields)
values('anthropic_claude','1','Anthropic Claude','ai','installed','1.0.0',array['TN'],array['ai.text_analysis'],array['sandbox'],array['api_key'],true,false,
  '[{"key":"api_key","label":"Clé API Anthropic","help":"Clé conservée uniquement dans le coffre serveur. Le modèle se choisit dans Règles & délais.","required":true,"type":"text","secret":true}]'::jsonb);

alter function dao_private.admin_integrations_manifest_overview() rename to admin_integrations_manifest_overview_v1;
create function dao_private.admin_integrations_manifest_overview() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare base jsonb;
begin
  base:=dao_private.admin_integrations_manifest_overview_v1();
  return jsonb_set(base,'{categories}',coalesce(base->'categories','[]'::jsonb)||jsonb_build_array(
    jsonb_build_object('key','ai','label','Intelligence artificielle','sensitive',true,'capabilities',jsonb_build_array(
      jsonb_build_object('key','ai.text_analysis','label','Analyse de la description (assistant BTP)')))));
end;
$$;
revoke all on function dao_private.admin_integrations_manifest_overview() from public,anon;
grant execute on function dao_private.admin_integrations_manifest_overview() to authenticated,service_role;

-- 3. Lecture serveur du moteur et de la clé. Ordre : connexion par défaut de la capacité, sinon la
-- connexion Anthropic active la plus récente. Jamais de clé si le moteur choisi est « rules ».
create function public.assistant_ai_runtime_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_model text; v_connection uuid; v_key text;
begin
  select coalesce(
    (select o.value#>>'{}' from dao_private.setting_overrides o
      where o.key='assistant.ai_model' and o.scope_type='global' and dao_private.setting_override_live(o) limit 1),
    (select d.default_value#>>'{}' from dao_private.setting_definitions d
      where d.key='assistant.ai_model' and d.implemented and not d.retired),
    'rules') into v_model;
  if v_model='rules' then
    return jsonb_build_object('model','rules','api_key',null,'reason','rules_selected');
  end if;
  select c.id into v_connection
    from dao_private.provider_connections c
    left join dao_private.provider_policies p on p.connection_id=c.id and p.category='ai' and p.capability='ai.text_analysis'
    where c.provider_id='anthropic_claude' and c.environment='sandbox' and c.country='TN' and c.lifecycle_state<>'suspended'
    order by (p.id is not null) desc, c.updated_at desc, c.id
    limit 1;
  if v_connection is not null then
    select s.decrypted_secret into v_key from vault.decrypted_secrets s
      where s.name='dao-provider/'||v_connection::text||'/api_key' limit 1;
  end if;
  if coalesce(v_key,'')='' then
    return jsonb_build_object('model',v_model,'api_key',null,'reason','not_configured');
  end if;
  return jsonb_build_object('model',v_model,'api_key',v_key,'reason','ready');
end;
$$;
revoke all on function public.assistant_ai_runtime_v1() from public,anon,authenticated;
grant execute on function public.assistant_ai_runtime_v1() to service_role;


commit;
