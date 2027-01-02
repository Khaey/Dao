DO $schema_contract$
DECLARE
  expected_versions text[] := ARRAY[
    '20260920171021','20260920171039','20260920171048','20260920171056',
    '20260920172706','20260921010858','20260921013047','20260921013710',
    '20260921084730','20260921091400','20260921094726','20260921094727',
    '20260921094728','20260922133633','20260922142354','20260922142355',
    '20260922160410','20260922192016','20260922192148','20260922202247',
    '20260926092748','20260927102942','20260930084047','20260930163650','20260930165307',
    '20261003015740','20261003030134','20261004120000','20261006203956','20261007182403','20261009103053','20261009180000','20261012220000','20261013014522','20261013211500','20261014183000','20261014194000','20261014230755','20261015010000','20261017140000','20261017190000','20261018000000','20261018020000','20261018030000','20261018040000','20261018050000','20261018060000','20261018070000','20261018071000','20261018072000','20261018080000','20261019012000','20261019020000','20261019104500','20261019130000','20261019140000','20261019160000','20261019170000','20261019180000','20261019190000','20261019200000','20261019210000','20261020010000','20261020020000','20261020030000','20261020050000','20261020060000','20261020070000','20261020080000','20261021010000','20261021020000','20261021030000','20261021040000','20261022230233','20261023010000','20261024060000','20261024080000','20261024090000','20261024100000','20261024110000','20261024120000','20261024130000','20261025030744','20261025043812','20261025100000','20261025120000','20261025140000','20261025160000','20261025180000','20261025200000','20261025210000','20261025220000','20261025230000','20261025233000','20261026010000','20261027020000'
  ];
  expected_tables text[] := ARRAY[
    'account_states','review_assignments','request_sub_lots','request_sub_lot_versions','publication_lot_withdrawals','notification_outbox','oce_sync_mappings','oce_sync_wbs','oce_sync_activities','oce_sync_dependencies','oce_sync_journal','oce_lot_plans','staff_invitation_requests','ai_proposals','ai_runs','audit_events','award_cancellations','award_items','awards','bid_item_results',
    'native_execution_activities','native_execution_activity_revisions','native_execution_activity_commands','native_execution_activity_proposals','native_execution_activity_proposal_acceptances','native_installment_scope_proposals','native_installment_scope_acceptances',
    'bid_documents','bid_group_items','bid_groups','bid_items','bid_quote_lines','bid_sub_lot_links','bid_sub_lots','project_plan_contexts','project_plan_link_decisions','project_plan_manual_link_removals','project_plan_manual_links','project_plan_results','bid_versions','bids',
    'command_receipts','contract_acceptances','contract_amendment_acceptances','contract_amendment_events','contract_amendment_versions','contract_amendments','contract_archives','contract_events','contract_items','contract_parties','contract_versions','precontract_agreements','precontract_agreement_versions','precontract_agreement_acceptances','precontract_agreement_events','precontract_installment_events',
    'contractor_profiles','contractor_service_areas','contractor_trades','contractor_profile_details','contractor_files',
    'contractor_reviews','contractor_review_responses','contractor_review_reports',
    'contracts','conversation_participants','conversations','delegations',
    'document_grants','documents','document_families','document_revisions','document_family_lots','document_dossier_events','governorates','localities','messages',
    'notifications','notification_preferences','portfolio_assets','portfolio_projects','profile_contacts','technical_questions','technical_clarifications','technical_rfi_reads','technical_rfi_receipts','technical_rfi_documents',
    'profiles','project_contract_settings','project_members','project_invitations','project_private_details','project_request_versions',
    'btp_catalog_versions','btp_units','btp_lots','btp_sub_lots','btp_works','btp_rules','btp_work_dependencies','btp_measurement_templates','btp_price_books','btp_work_prices',
    'btp_takeoffs','btp_takeoff_revisions','btp_takeoff_events',
    'project_requests','project_reviews','project_version_requests','trade_proposals',
    'project_versions','projects','publication_recipients',
    'publication_requests','publications','site_client_observations','site_log_events','site_log_evidence','site_technical_inspections','site_technical_inspection_events','site_technical_reserves','site_technical_reserve_events','site_technical_evidence','site_work_situations','site_work_situation_events','support_command_receipts','support_events','support_messages','support_reads','support_tickets','trades','user_roles'
  ];
  actual_versions text[];
  actual_tables text[];
  missing_name text;
  state record;
  provider_secret_definition text;
  private_release_definition text;
  private_assignment_definition text;
  provider_secret_signature constant text := 'public.provider_secret_put(text,text)';
BEGIN
  expected_versions := expected_versions || ARRAY['20261027013511'];
  expected_versions := expected_versions || ARRAY['20261027031408'];
  expected_versions := expected_versions || ARRAY['20261028000000'];
  expected_versions := expected_versions || ARRAY['20261028100000','20261028120000'];
  expected_versions := expected_versions || ARRAY['20261103152820'];
  expected_versions := expected_versions || ARRAY['20261103170000','20261103203956'];
  expected_versions := expected_versions || ARRAY['20261103210000'];
  expected_versions := expected_versions || ARRAY['20261103230000'];
  expected_versions := expected_versions || ARRAY['20261104020000','20261104130000','20261105000000','20261105010000'];
  expected_versions := expected_versions || ARRAY['20261106000000','20261107000000','20261107010000','20261107020000','20261107030000'];
  expected_versions := expected_versions || ARRAY['20261107040000'];
  expected_versions := expected_versions || ARRAY['20261115120000'];
  expected_versions := expected_versions || ARRAY['20261209190000'];
  expected_versions := expected_versions || ARRAY['20261212235000'];
  expected_versions := expected_versions || ARRAY['20261213000000'];
  expected_versions := expected_versions || ARRAY['20261213010000'];
  expected_versions := expected_versions || ARRAY['20261213020000'];
  expected_versions := expected_versions || ARRAY['20261213030000'];
  expected_versions := expected_versions || ARRAY['20261213040000'];
  expected_versions := expected_versions || ARRAY['20261213050000'];
  expected_versions := expected_versions || ARRAY['20261213055000'];
  expected_versions := expected_versions || ARRAY['20261213056000'];
  expected_versions := expected_versions || ARRAY['20261213090000'];
  expected_versions := expected_versions || ARRAY['20261213060000'];
  expected_versions := expected_versions || ARRAY['20261213080000'];
  expected_versions := expected_versions || ARRAY['20261213081000'];
  expected_versions := expected_versions || ARRAY['20261213082000'];
  expected_versions := expected_versions || ARRAY['20261213083000'];
  expected_versions := expected_versions || ARRAY['20261213110000'];
  expected_versions := expected_versions || ARRAY['20261213120000'];
  expected_versions := expected_versions || ARRAY['20261213150000'];
  expected_versions := expected_versions || ARRAY['20261213140000'];
  expected_versions := expected_versions || ARRAY['20261213161500'];
  expected_versions := expected_versions || ARRAY['20261213200000'];
  expected_versions := expected_versions || ARRAY['20261213170000'];
  expected_versions := expected_versions || ARRAY['20261213180000'];
  expected_versions := expected_versions || ARRAY['20261213220000'];
  expected_versions := expected_versions || ARRAY['20261215120000'];
  expected_versions := expected_versions || ARRAY['20261215180000'];
  expected_versions := expected_versions || ARRAY['20261213202000'];
  expected_tables := expected_tables || ARRAY['site_quantity_evidence_links'];
  expected_versions := expected_versions || ARRAY['20261213160000'];
  expected_versions := expected_versions || ARRAY['20261213201000'];
  expected_versions := expected_versions || ARRAY['20261213084000'];
  expected_versions := expected_versions || ARRAY['20261213084500'];
  expected_versions := expected_versions || ARRAY['20261213085000'];
  expected_versions := expected_versions || ARRAY['20261213230000'];
  expected_versions := expected_versions || ARRAY['20261213231000'];
  expected_versions := expected_versions || ARRAY['20261213210000'];
  expected_versions := expected_versions || ARRAY['20261213211000'];
  expected_versions := expected_versions || ARRAY['20261213090500'];
  expected_versions := expected_versions || ARRAY['20261213091000'];
  expected_versions := expected_versions || ARRAY['20261213213000'];
  expected_versions := expected_versions || ARRAY['20261213214000'];
  expected_versions := expected_versions || ARRAY['20261215070000'];
  expected_versions := expected_versions || ARRAY['20261215080000'];
  expected_versions := expected_versions || ARRAY['20261215090000'];
  expected_versions := expected_versions || ARRAY['20261221030000'];
  expected_versions := expected_versions || ARRAY['20261221180000'];
  expected_versions := expected_versions || ARRAY['20261222063500','20261222074500'];
  expected_versions := expected_versions || ARRAY['20261222151549'];
  expected_versions := expected_versions || ARRAY['20261222190000','20261222191000'];
  expected_versions := expected_versions || ARRAY['20261224010000','20261224011000','20261224090000','20261224110000','20261224130000','20261225010000','20261225030000','20261225050000','20261225060000','20261225070000','20261227010000','20261227030000','20261227035000','20261227040000','20261227050000','20261228090000','20261228100000'];
  expected_tables := expected_tables || ARRAY['lot_receptions','lot_reception_events','project_closure_events','project_reception_rules'];
  expected_versions := expected_versions || ARRAY['20261229010000'];
  expected_tables := expected_tables || ARRAY['material_choices','material_choice_options','material_choice_events'];
  expected_versions := expected_versions || ARRAY['20261230010000'];
  expected_tables := expected_tables || ARRAY['site_observation_replies'];
  expected_versions := expected_versions || ARRAY['20261231010000','20261231020000'];
  expected_versions := expected_versions || ARRAY['20261231030000','20261231040000','20261231050000','20261231060000'];
  expected_versions := expected_versions || ARRAY['20261231090000','20270101020000'];
  expected_versions := expected_versions || ARRAY['20270101070000','20270101080000'];
  expected_tables := expected_tables || ARRAY['payment_holders','lot_held_deposits','lot_held_events'];
  expected_tables := expected_tables || ARRAY['lot_payment_checks'];
  expected_versions := expected_versions || ARRAY['20261231080000'];
  expected_versions := expected_versions || ARRAY['20270101030000','20270101040000','20270101160000','20270102020000'];
  expected_versions := expected_versions || ARRAY['20261231070000'];
  expected_versions := expected_versions || ARRAY['20270101050000'];
  expected_versions := expected_versions || ARRAY['20270101060000'];
  expected_versions := expected_versions || ARRAY['20270101090000'];
  expected_tables := expected_tables || ARRAY['dao_contract_signers'];
  expected_versions := expected_versions || ARRAY['20270101100000'];
  expected_versions := expected_versions || ARRAY['20270101120000'];
  -- #1014 : compte Architecte / Bureau d'études, sans accès automatique à un chantier.
  expected_versions := expected_versions || ARRAY['20270101150000'];
  expected_versions := expected_versions || ARRAY['20270101140000'];
  expected_tables := expected_tables || ARRAY['market_price_settings','market_price_decisions'];
  -- #1014, étape 2 : contrôle des travaux par l'architecte ajouté par le Client.
  expected_versions := expected_versions || ARRAY['20270101170000'];
  -- #1014, étape 3 : prix de l'architecte et paiements notés.
  expected_versions := expected_versions || ARRAY['20270101180000'];
  -- #1014 : avis de l'architecte sur les offres.
  expected_versions := expected_versions || ARRAY['20270101200000'];
  -- #1012 : refus d'un professionnel pour les prix tirés des devis.
  expected_versions := expected_versions || ARRAY['20270101210000'];
  -- #1014 : une mission de plus pour un architecte déjà présent.
  expected_versions := expected_versions || ARRAY['20270101220000'];
  -- #1012 : date de départ des prix tirés des devis.
  expected_versions := expected_versions || ARRAY['20270101230000'];
  expected_versions := expected_versions || ARRAY['20270102000000','20270102010000'];
  -- #1014 : prix demandé au bureau d'études de D.A.O.
  expected_versions := expected_versions || ARRAY['20270102040000'];
  expected_versions := expected_versions || ARRAY['20270102050000'];
  -- #1012 : analyse des devis pour le Client, fermée par défaut.
  expected_versions := expected_versions || ARRAY['20270102060000'];
  expected_versions := expected_versions || ARRAY['20270102070000'];
  expected_versions := expected_versions || ARRAY['20270102080000'];
  -- Avenant à un contrat signé (#1083).
  expected_versions := expected_versions || ARRAY['20270102083000'];
  expected_versions := expected_versions || ARRAY['20270102090000'];
  -- #1088 : compte Fournisseur / Loueur, éteint par défaut.
  expected_versions := expected_versions || ARRAY['20270102100000'];
  expected_versions := expected_versions || ARRAY['20270102110000'];
  -- #1088 : demandes de prix, commandes, livraisons et paiements notés.
  expected_versions := expected_versions || ARRAY['20270102120000'];
  -- Paramètres de chaque profil.
  expected_versions := expected_versions || ARRAY['20270102130000'];
  -- #979 D16 : état enregistré à la clôture.
  expected_versions := expected_versions || ARRAY['20270102131500'];
  -- #1088 : suivi des locations.
  expected_versions := expected_versions || ARRAY['20270102140000'];
  -- #1114 : private existing-team foundation, feature OFF by default.
  expected_versions := expected_versions || ARRAY['20270102140100','20270102140200','20270102140300','20270102140400','20270102140500','20270102150000','20270102160000','20270102170300'];
  -- #1153 : historique et ajout de lots privés.
  expected_versions := expected_versions || ARRAY['20270102170200'];
  -- #1124 : le pourcentage officiel dépend de l’accord explicite sur la version courante.

  -- #1149 : rattachement tardif et idempotent de photos au même événement privé.
  expected_versions := expected_versions || ARRAY['20270102170500'];
  -- #1148 : négociation directe.
  expected_versions := expected_versions || ARRAY['20270102170100'];
  expected_tables := expected_tables || ARRAY['work_contracts','work_contract_events'];
  expected_tables := expected_tables || ARRAY['lot_payment_requests','lot_payment_request_events'];
  expected_tables := expected_tables || ARRAY['lot_payments','lot_payment_events','lot_payment_documents'];
  expected_tables := expected_tables || ARRAY['btp_price_sources','btp_price_items','btp_price_item_revisions','btp_price_events','btp_estimates','btp_estimate_revisions','btp_estimate_events'];
  expected_tables := expected_tables || ARRAY['project_assistant_drafts','project_assistant_draft_revisions','project_assistant_scope_links'];
  expected_tables := expected_tables || ARRAY['project_work_items','project_work_item_events'];
  expected_tables := expected_tables || ARRAY['project_locations','project_location_levels','project_location_events','project_location_links','project_location_link_events'];
  expected_tables := expected_tables || ARRAY['btp_sim_sources','btp_sim_rates','btp_sim_rate_revisions','btp_sim_rate_events'];
  expected_tables := expected_tables || ARRAY['lot_scope_changes','lot_scope_versions','lot_scope_change_events','lot_scope_change_price_events'];
  expected_tables := expected_tables || ARRAY['engineering_professionals','engineering_qualifications','engineering_qualification_events'];
  expected_tables := expected_tables || ARRAY['schedule_delay_causes'];
  expected_tables := expected_tables || ARRAY['project_report_shares'];
  expected_tables := expected_tables || ARRAY['engineering_mandates','engineering_mandate_events'];
  expected_tables := expected_tables || ARRAY['engineering_studies','engineering_study_events'];
  expected_tables := expected_tables || ARRAY['engineering_study_deliverables'];
  expected_tables := expected_tables || ARRAY['engineering_expert_missions','engineering_expert_events'];
  expected_tables := expected_tables || ARRAY['engineering_checklist_templates','engineering_checklist_points'];
  expected_tables := expected_tables || ARRAY['engineering_inspections','engineering_inspection_findings','engineering_inspection_events','engineering_inspection_evidence'];
  expected_tables := expected_tables || ARRAY['engineering_inspection_reserve_links'];
  SELECT coalesce(array_agg(version ORDER BY version), ARRAY[]::text[])
    INTO actual_versions
    FROM supabase_migrations.schema_migrations;
  IF cardinality(actual_versions) <> cardinality(expected_versions)
     OR cardinality(actual_versions) <> (SELECT count(DISTINCT version) FROM supabase_migrations.schema_migrations)
     OR EXISTS (SELECT expected_version FROM unnest(expected_versions) AS expected(expected_version)
                EXCEPT SELECT version FROM supabase_migrations.schema_migrations)
     OR EXISTS (SELECT version FROM supabase_migrations.schema_migrations
                EXCEPT SELECT expected_version FROM unnest(expected_versions) AS expected(expected_version)) THEN
    RAISE EXCEPTION 'schema contract: migration history differs; expected %, got %', expected_versions, actual_versions;
  END IF;

  SELECT coalesce(array_agg(c.relname ORDER BY c.relname), ARRAY[]::text[])
    INTO actual_tables
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p');
  IF EXISTS (SELECT expected_table FROM unnest(expected_tables) AS expected(expected_table)
             EXCEPT SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
             WHERE n.nspname='public' AND c.relkind IN ('r','p'))
     OR EXISTS (SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                WHERE n.nspname='public' AND c.relkind IN ('r','p')
                EXCEPT SELECT expected_table FROM unnest(expected_tables) AS expected(expected_table)) THEN
    RAISE EXCEPTION 'schema contract: public DAO tables differ; expected %, got %', expected_tables, actual_tables;
  END IF;
  SELECT array_agg(c.relname ORDER BY c.relname) INTO actual_tables
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p')
      AND (NOT c.relrowsecurity OR c.relforcerowsecurity);
  IF actual_tables IS NOT NULL THEN
    RAISE EXCEPTION 'schema contract: RLS must be enabled without FORCE RLS on every DAO table; offenders %', actual_tables;
  END IF;

  SELECT p.prorettype::regtype::text AS returns,
         p.prosecdef AS security_definer,
         p.proconfig AS config,
         p.proacl::text AS acl,
         pg_get_userbyid(p.proowner) AS owner,
         p.prosrc AS source
    INTO state
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname='rls_auto_enable'
      AND pg_get_function_identity_arguments(p.oid)='';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'schema contract: public.rls_auto_enable() is missing';
  END IF;
  IF state.returns <> 'event_trigger' OR NOT state.security_definer
     OR state.owner <> 'postgres'
     OR state.config IS DISTINCT FROM ARRAY['search_path=pg_catalog']::text[]
     OR state.acl::text <> '{postgres=X/postgres}'
     OR position('pg_event_trigger_ddl_commands()' in state.source)=0
     OR position('alter table if exists %s enable row level security' in state.source)=0 THEN
    RAISE EXCEPTION 'schema contract: public.rls_auto_enable() definition, owner, search_path, SECURITY DEFINER, or ACL differs from DEV';
  END IF;

  SELECT e.evtevent,e.evtenabled,e.evttags,
         pg_get_userbyid(e.evtowner) AS owner,
         n.nspname AS function_schema,p.proname AS function_name
    INTO state
    FROM pg_event_trigger e
    JOIN pg_proc p ON p.oid=e.evtfoid
    JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE e.evtname='ensure_rls';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'schema contract: event trigger ensure_rls is missing';
  END IF;
  IF state.evtevent <> 'ddl_command_end' OR state.evtenabled <> 'O'
     OR state.evttags IS DISTINCT FROM ARRAY['CREATE TABLE','CREATE TABLE AS','SELECT INTO']::text[]
     OR state.owner <> 'postgres' OR state.function_schema <> 'public'
     OR state.function_name <> 'rls_auto_enable' THEN
    RAISE EXCEPTION 'schema contract: ensure_rls event, tags, enabled state, owner, or target differs from DEV';
  END IF;

  FOR missing_name IN
    SELECT required.signature
    FROM unnest(ARRAY[
      'public.create_project_draft(text,numeric,date,bigint,uuid,uuid,uuid)',
      'public.initialize_my_account(text,text,text,text)',
      'public.initialize_my_engineering_account(text,text,text,text[])',
      'public.update_my_engineering_profile(text,text[])',
      'public.my_engineering_sites_v1()',
      'public.supplier_open_v1()',
      'public.initialize_my_supplier_account(text,text,text,text[])',
      'public.my_supplier_profile_v1()',
      'public.update_my_supplier_profile_v1(text,text[])',
      'public.my_supplier_depot_v1(jsonb)',
      'public.supply_suppliers_v1(uuid,text,uuid)',
      'public.supply_request_v1(jsonb)',
      'public.supply_invite_v1(uuid,text)',
      'public.supply_claim_v1(text)',
      'public.supply_quote_v1(jsonb)',
      'public.supply_keep_v1(uuid,uuid,boolean)',
      'public.supply_order_v1(uuid,text)',
      'public.supply_delivery_v1(uuid,date,jsonb,text)',
      'public.supply_issue_v1(uuid,text,text,text)',
      'public.supply_issue_answer_v1(uuid,text,text)',
      'public.supply_payment_v1(uuid,bigint,date,text,text)',
      'public.supply_payment_answer_v1(uuid,text)',
      'public.supply_buyer_v1(uuid)',
      'public.supply_supplier_v1()',
      'public.supply_rental_v1(uuid,text,text,date,text,bigint)',
      'public.supply_rental_answer_v1(uuid,text,text)',
      'public.supply_extend_v1(uuid,date)',
      'public.supply_extend_answer_v1(uuid,text)',
      'public.supply_photo_v1(uuid,text,text,text,bigint,text)',
      'public.supply_photos_v1(uuid)',
      'public.engineering_fee_offer_v1(uuid,text,bigint,jsonb)',
      'public.engineering_fee_answer_v1(uuid,boolean)',
      'public.engineering_fee_payment_v1(uuid,integer,bigint,date,text,text)',
      'public.engineering_fee_payment_answer_v1(uuid,text,text)',
      'public.engineering_fees_v1(uuid)',
      'public.engineering_dao_office_v1(jsonb)',
      'public.engineering_dao_request_v1(uuid)',
      'public.engineering_offers_v1()',
      'public.engineering_offer_opinion_submit_v1(jsonb,text)',
      'public.offer_opinions_v1(uuid)',
      'public.technical_controls_v1(uuid)',
      'public.submit_technical_control_v1(jsonb,text)',
      'public.engineering_invite_v1(uuid,text,uuid,text[],boolean)',
      'public.engineering_team_v1(uuid)',
      'public.engineering_invitation_cancel_v1(uuid)',
      'public.engineering_claim_invitations_v1()',
      'dao_private.initialize_registration_account(text,text,text,text)',
      'public.create_collaborative_project(text,text,text,uuid,uuid,uuid,text,text,uuid)',
      'public.issue_project_invitation(uuid,text,text,boolean)',
      'public.issue_project_invitation(uuid,text,text,text,boolean)',
      'public.issue_project_invitation(uuid,text,text,text,uuid,boolean)',
      'public.create_client_existing_team_project(text,text,uuid,uuid,uuid,text,text,jsonb,uuid)',
      'public.preview_project_invitation(text)',
      'public.project_invitation_registration_context(text)',
      'public.respond_project_invitation(text,boolean)',
      'public.update_project_tracking(uuid,text,text)',
      'public.prepare_contract_foundation(uuid,uuid,uuid,text,uuid)',
      'public.configure_contract_runtime(uuid,text,boolean,text)',
      'public.set_project_contract_enabled(uuid,boolean,text)',
      'public.project_contract_configuration(uuid)',
      'public.start_contract_acceptance(uuid,uuid,text,boolean,uuid)',
      'public.record_contract_acceptance(uuid,uuid,uuid,text,text,text,jsonb,timestamp with time zone,uuid)',
      'public.validate_contract_acceptance(uuid,uuid,text,uuid)',
      'public.cancel_contract_draft(uuid,uuid,text,uuid)',
      'public.propose_contract_amendment(uuid,uuid,text,bigint,date,integer,text,uuid)',
      'public.record_contract_amendment_acceptance(uuid,uuid,uuid,text,text,text,jsonb,timestamp with time zone,uuid)',
      'public.validate_contract_amendment(uuid,uuid,text,uuid)',
      'public.reject_contract_amendment(uuid,uuid,text,uuid)',
      'public.cancel_contract_amendment(uuid,uuid,text,uuid)',
      'public.project_team(uuid)',
      'public.add_project_request(uuid,uuid,text,text)',
      'public.withdraw_project_request(uuid)',
      'public.publish_project(uuid,text,uuid[],uuid[],timestamptz)',
      'public.create_bid_draft(uuid)',
      'public.submit_bid_version(uuid)',
      'public.award_request_atomic(text,uuid,uuid,uuid,uuid,uuid,bigint)',
      'public.award_bid_item_atomic(text,uuid)',
      'public.award_bid_group_atomic(text,uuid)',
      'public.cancel_award_item_atomic(text,uuid,text,text)',
      'public.publication_lot_availability(uuid)',
      'public.publication_verified_contractors(uuid)',
      'public.configure_bid_package(uuid,boolean,uuid[])',
      'public.set_my_workspace(text)',
      'public.update_my_contractor_profile(text,text,text,text,integer,text,date,uuid[])',
      'public.my_project_invitations()',
      'public.respond_my_project_invitation(uuid,boolean)',
      'public.my_bid_summaries()',
      'public.withdraw_bid_version(uuid)',
      'public.open_project_conversation(uuid,uuid)',
      'public.open_project_member_conversation(uuid,uuid)',
      'public.list_my_conversations()',
      'public.list_conversation_messages(uuid,timestamptz,integer)',
      'public.list_conversation_messages_page(uuid,timestamptz,uuid,integer)',
      'public.send_conversation_message(uuid,text,uuid)',
      'public.mark_conversation_read(uuid)',
      'public.mark_conversation_messages_read(uuid,uuid[])',
      'public.my_notifications(integer,timestamptz,uuid,boolean)',
      'public.my_unread_notification_count()',
      'public.mark_my_notification_read(uuid)',
      'public.my_notification_preferences()',
      'public.update_my_notification_preferences(boolean)',
      'public.mark_my_visible_notifications_read(integer)',
      'public.my_notifications_s2(integer,timestamptz,uuid,boolean,boolean)',
      'public.my_support_summary()',
      'public.create_support_ticket(text,text,text,uuid,text,text,text)',
      'public.list_my_support_tickets(integer,timestamptz,uuid)',
      'public.get_support_ticket(uuid)',
      'public.reply_support_ticket(uuid,text,text)',
      'public.mark_support_ticket_read(uuid)',
      'public.support_queue(integer,timestamptz,uuid,text,text)',
      'public.assign_support_ticket_to_me(uuid)',
      'public.set_support_ticket_status(uuid,text,text)',
      'public.create_rfi_question(uuid,text,text)',
      'public.list_rfi_questions(integer,timestamp with time zone,uuid,uuid)',
      'public.publish_rfi_clarification(uuid,text,boolean,text)',
      'public.mark_rfi_read(uuid)',
      'public.create_rfi_document(uuid,uuid,text,text,text,bigint)',
      'public.approve_rfi_document(uuid)',
      'public.delete_rfi_document(uuid)',
      'public.record_site_progress(uuid,text,integer,text,uuid[],text)',
      'public.record_site_intervention(uuid,date,text,integer,uuid[],text)',
      'public.record_site_progress_v2(uuid,uuid,text,integer,text,uuid[],text)',
      'public.record_site_intervention_v2(uuid,uuid,date,text,integer,uuid,bigint,text,uuid[],text)',
      'public.create_site_milestone(uuid,text,date,text,text,text)',
      'public.update_site_milestone(uuid,date,text,text,text)',
      'public.record_site_observation(uuid,text,text,text)',
      'public.site_execution_snapshot(uuid,timestamp with time zone,uuid,integer)',
      'public.site_execution_snapshot_v2(uuid,timestamp with time zone,uuid,integer)',
      'public.native_execution_plan_v1(uuid,uuid,integer)',
      'public.native_execution_activity_write(uuid,uuid,text,uuid,text,text,text,integer,date,date,integer,integer,text)',
      'public.native_execution_prepare_activity_change(uuid,text,uuid,uuid,text,text,text,integer,date,date,integer,integer,text)',
      'public.native_execution_accept_activity_change(uuid,text,text)',
      'public.record_native_activity_event_v1(uuid,uuid,text,text,integer,date,text,date,text,uuid,bigint,text,uuid[],text)',
      'public.native_execution_prepare_installment_scope(uuid,integer,text,uuid,uuid,uuid,date,date,text)',
      'public.native_execution_accept_installment_scope(uuid,text,text)',
      'public.btp_takeoff_snapshot_v1(uuid,uuid)',
      'public.btp_takeoff_template_v1(uuid,uuid)',
      'public.btp_takeoff_command_v1(text,jsonb,text)',
      'public.my_effective_settings(text,uuid)',
      'public.admin_setting_command(text,jsonb)',
      'public.admin_set_trade_active(uuid,boolean,text)',
      'public.admin_settings_overview()',
      'public.admin_settings_history(text,integer,timestamp with time zone,uuid)',
      'public.admin_preview_settings(uuid,text,uuid)',
      'public.admin_delegation_command(text,jsonb)',
      'public.admin_settings_delegations()',
      'public.my_settings_delegation()',
      'public.manager_setting_command(text,jsonb)',
      'public.manager_preview_settings(uuid,text,uuid)',
      'dao_private.withdraw_project_request(uuid)',
      'dao_private.publish_project(uuid,text,uuid[],uuid[],timestamptz)'
    ]) AS required(signature)
    WHERE to_regprocedure(required.signature) IS NULL
  LOOP
    RAISE EXCEPTION 'schema contract: critical RPC/function % is missing', missing_name;
  END LOOP;
  IF has_table_privilege('authenticated','public.user_roles','INSERT')
     OR has_table_privilege('authenticated','public.contractor_profiles','INSERT') THEN
    RAISE EXCEPTION 'schema contract: authenticated must not insert roles or contractor profiles directly';
  END IF;
  IF has_table_privilege('authenticated','public.project_members','INSERT')
     OR has_table_privilege('authenticated','public.project_members','UPDATE')
     OR has_table_privilege('authenticated','public.project_members','DELETE')
     OR has_table_privilege('authenticated','public.project_invitations','INSERT')
     OR has_table_privilege('authenticated','public.project_invitations','UPDATE')
     OR has_table_privilege('authenticated','public.project_invitations','DELETE')
     OR has_column_privilege('authenticated','public.project_invitations','token_hash','SELECT') THEN
    RAISE EXCEPTION 'schema contract: project participation writes and token hashes must stay RPC-only';
  END IF;
  IF has_table_privilege('authenticated','public.messages','INSERT')
     OR has_table_privilege('authenticated','public.messages','UPDATE')
     OR has_table_privilege('authenticated','public.messages','DELETE')
     OR has_table_privilege('authenticated','public.notifications','UPDATE') THEN
    RAISE EXCEPTION 'schema contract: messaging writes must stay RPC-only';
  END IF;
  IF has_table_privilege('authenticated','public.project_contract_settings','INSERT')
     OR has_table_privilege('authenticated','public.project_contract_settings','UPDATE')
     OR has_table_privilege('authenticated','public.project_contract_settings','DELETE')
     OR has_table_privilege('anon','public.project_contract_settings','SELECT') THEN
    RAISE EXCEPTION 'schema contract: project contract configuration writes must stay RPC-only';
  END IF;
  IF has_table_privilege('authenticated','public.notification_preferences','SELECT')
     OR has_table_privilege('authenticated','public.notification_preferences','INSERT')
     OR has_table_privilege('authenticated','public.notification_preferences','UPDATE')
     OR has_table_privilege('anon','public.notification_preferences','SELECT') THEN
    RAISE EXCEPTION 'schema contract: notification preferences must stay RPC-only';
  END IF;
  IF has_table_privilege('authenticated','public.support_tickets','INSERT')
     OR has_table_privilege('authenticated','public.support_tickets','UPDATE')
     OR has_table_privilege('authenticated','public.support_messages','INSERT')
     OR has_table_privilege('authenticated','public.support_messages','UPDATE')
     OR has_table_privilege('authenticated','public.support_events','SELECT')
     OR has_table_privilege('anon','public.support_tickets','SELECT') THEN
    RAISE EXCEPTION 'schema contract: support data must stay behind JWT-scoped RPCs';
  END IF;
  IF has_table_privilege('authenticated','public.site_log_events','INSERT')
     OR has_table_privilege('authenticated','public.site_log_events','UPDATE')
     OR has_table_privilege('authenticated','public.site_log_evidence','INSERT')
     OR has_table_privilege('authenticated','public.site_client_observations','INSERT')
     OR has_table_privilege('authenticated','public.site_technical_inspections','INSERT')
     OR has_table_privilege('authenticated','public.site_technical_inspections','UPDATE')
     OR has_table_privilege('authenticated','public.site_technical_inspections','DELETE')
     OR has_table_privilege('authenticated','public.site_technical_inspection_events','INSERT')
     OR has_table_privilege('authenticated','public.site_technical_reserves','INSERT')
     OR has_table_privilege('authenticated','public.site_technical_reserves','UPDATE')
     OR has_table_privilege('authenticated','public.site_technical_reserve_events','DELETE')
     OR has_table_privilege('authenticated','public.site_technical_evidence','INSERT')
     OR has_table_privilege('anon','public.site_technical_reserves','SELECT')
     OR has_column_privilege('authenticated','public.site_log_events','command_payload','SELECT')
     OR has_column_privilege('authenticated','public.site_log_events','idempotency_key','SELECT') THEN
    RAISE EXCEPTION 'schema contract: site execution writes and idempotency payloads must stay RPC-only';
  END IF;
  IF has_column_privilege('authenticated','public.site_technical_inspections','command_payload','SELECT')
     OR has_column_privilege('authenticated','public.site_technical_inspections','idempotency_key','SELECT')
     OR has_column_privilege('authenticated','public.site_technical_reserve_events','command_payload','SELECT') THEN
    RAISE EXCEPTION 'schema contract: technical quality payloads and attachment/authorization helpers must stay private';
  END IF;
  IF has_table_privilege('authenticated','public.site_work_situations','INSERT')
     OR has_table_privilege('authenticated','public.site_work_situations','UPDATE')
     OR has_table_privilege('authenticated','public.site_work_situations','DELETE')
     OR has_column_privilege('authenticated','public.site_work_situations','lines','SELECT')
     OR has_column_privilege('authenticated','public.site_work_situations','command_payload','SELECT')
     OR has_table_privilege('authenticated','public.site_work_situation_events','INSERT')
     OR has_table_privilege('authenticated','public.site_work_situation_events','UPDATE')
     OR has_column_privilege('authenticated','public.site_work_situation_events','command_payload','SELECT')
     OR has_table_privilege('anon','public.site_work_situations','SELECT') THEN
    RAISE EXCEPTION 'schema contract: work situation writes and payloads must stay behind scoped RPCs';
  END IF;
  IF has_table_privilege('authenticated','public.native_execution_activities','SELECT')
     OR has_table_privilege('authenticated','public.native_execution_activities','INSERT')
     OR has_table_privilege('authenticated','public.native_execution_activities','UPDATE')
     OR has_table_privilege('authenticated','public.native_execution_activity_revisions','SELECT')
     OR has_table_privilege('authenticated','public.native_execution_activity_commands','SELECT')
     OR has_table_privilege('authenticated','public.native_execution_activity_proposals','SELECT')
     OR has_table_privilege('authenticated','public.native_execution_activity_proposal_acceptances','SELECT')
     OR has_table_privilege('anon','public.native_execution_activities','SELECT') THEN
    RAISE EXCEPTION 'schema contract: native activities and history must stay behind JWT-scoped RPCs';
  END IF;
  IF NOT EXISTS(select 1 from information_schema.columns where table_schema='public'
      and table_name='site_log_events' and column_name='native_activity_id')
     OR has_table_privilege('authenticated','public.site_log_events','SELECT') THEN
    RAISE EXCEPTION 'schema contract: native activity journal link missing or journal table exposed';
  END IF;
  IF has_table_privilege('authenticated','public.native_installment_scope_proposals','SELECT')
     OR has_table_privilege('authenticated','public.native_installment_scope_acceptances','SELECT')
     OR has_table_privilege('anon','public.native_installment_scope_proposals','SELECT') THEN
    RAISE EXCEPTION 'schema contract: installment scope history must stay behind JWT-scoped RPCs';
  END IF;
  -- #836 : une seule liste de prix estimés, lue par le moteur d'estimation, la façade du simulateur et, une fois ouverte, l'analyse des devis du Client #1012 (la garde ARCH-01 ne voit pas les fonctions).
  FOR missing_name IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname IN ('public','dao_private') AND (position('btp_dao_price_list_v' IN p.prosrc)>0 OR position('btp_dao_work_estimates_v' IN p.prosrc)>0)
      AND p.oid NOT IN ('dao_private.btp_estimate_compute(uuid,jsonb)'::regprocedure,'public.btp_sim_catalog_v1()'::regprocedure,'public.offer_analysis_v1(uuid)'::regprocedure) LOOP
    RAISE EXCEPTION 'schema contract: % must not read the D.A.O. price list',missing_name;
  END LOOP;
  IF to_regprocedure('dao_private.btp_dao_work_estimates_v1()') IS NOT NULL
     OR has_function_privilege('anon','public.offer_analysis_v1(uuid)','EXECUTE')
     OR has_function_privilege('anon','public.btp_dao_price_admin_v1(text,jsonb)','EXECUTE')
     OR has_function_privilege('anon','public.btp_admin_import_works(jsonb,text)','EXECUTE')
     OR has_function_privilege('authenticated','dao_private.btp_dao_price_write_v1(uuid,text,integer,text,text,bigint,bigint,bigint,text,text,text)','EXECUTE')
     OR has_function_privilege('authenticated','dao_private.btp_dao_price_list_v1()','EXECUTE') THEN
    RAISE EXCEPTION 'schema contract: D.A.O. price list must stay single and admin-only';
  END IF;
  -- #1012 : le prix du marché reste réservé à l'Admin, par RPC, sans lecture directe des calculs ni des décisions.
  IF has_function_privilege('anon','public.market_price_admin_v1(text,jsonb)','EXECUTE')
     OR has_function_privilege('anon','public.my_market_prices_choice()','EXECUTE')
     OR has_function_privilege('anon','public.set_my_market_prices_choice(boolean)','EXECUTE')
     OR has_function_privilege('authenticated','dao_private.market_price_quotes_v1()','EXECUTE')
     OR has_function_privilege('authenticated','dao_private.market_price_rows_v1()','EXECUTE')
     OR has_table_privilege('authenticated','public.market_price_settings','SELECT')
     OR has_table_privilege('authenticated','public.market_price_decisions','SELECT') THEN
    RAISE EXCEPTION 'schema contract: market prices must stay admin-only';
  END IF;
  -- #551 : tarifs et estimations écrits uniquement par RPC, jamais lisibles par anon.
  FOR missing_name IN SELECT unnest(ARRAY['btp_price_sources','btp_price_items','btp_price_item_revisions','btp_price_events','btp_estimates','btp_estimate_revisions','btp_estimate_events']) LOOP
    IF has_table_privilege('authenticated','public.'||missing_name,'INSERT')
       OR has_table_privilege('authenticated','public.'||missing_name,'UPDATE')
       OR has_table_privilege('authenticated','public.'||missing_name,'DELETE')
       OR has_table_privilege('anon','public.'||missing_name,'SELECT') THEN
      RAISE EXCEPTION 'schema contract: % must stay RPC-only and closed to anon',missing_name;
    END IF;
  END LOOP;
  FOR missing_name IN SELECT unnest(ARRAY[
    'public.btp_price_command_v1(text,jsonb,text)',
    'public.btp_price_typed_command_v1(text,jsonb,text)',
    'public.btp_public_price_review_v1(text,jsonb,text)',
    'public.btp_price_list_v1(uuid)',
    'public.btp_estimate_command_v1(text,jsonb,text)',
    'public.btp_estimate_snapshot_v1(uuid)'
  ]) LOOP
    IF has_function_privilege('anon',missing_name,'EXECUTE')
       OR NOT has_function_privilege('authenticated',missing_name,'EXECUTE') THEN
      RAISE EXCEPTION 'schema contract: price/estimate RPC grant mismatch: %',missing_name;
    END IF;
  END LOOP;
  IF has_function_privilege('anon','dao_private.btp_price_typed_command_v1(text,jsonb,text)','EXECUTE')
     OR NOT has_function_privilege('authenticated','dao_private.btp_price_typed_command_v1(text,jsonb,text)','EXECUTE') THEN
    RAISE EXCEPTION 'schema contract: typed tariff internal RPC grant mismatch';
  END IF;
  IF has_function_privilege('anon','public.btp_public_price_review_v1(text,jsonb,text)','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.btp_public_price_review_v1(text,jsonb,text)','EXECUTE')
  THEN RAISE EXCEPTION 'schema contract: T8 authenticated-only review writer'; END IF;
  IF has_function_privilege('anon','dao_private.btp_public_qualified_benchmark_v1()','EXECUTE')
    OR has_function_privilege('authenticated','dao_private.btp_public_qualified_benchmark_v1()','EXECUTE')
    OR has_table_privilege('anon','dao_private.btp_public_price_approvals','SELECT')
    OR has_table_privilege('authenticated','dao_private.btp_public_price_approvals','INSERT') THEN
    RAISE EXCEPTION 'schema contract: private/public price approval projection leaked';
  END IF;
  IF has_table_privilege('authenticated','public.btp_takeoffs','INSERT')
     OR has_table_privilege('authenticated','public.btp_takeoffs','UPDATE')
     OR has_table_privilege('authenticated','public.btp_takeoffs','DELETE')
     OR has_table_privilege('authenticated','public.btp_takeoff_revisions','INSERT')
     OR has_table_privilege('authenticated','public.btp_takeoff_revisions','UPDATE')
     OR has_table_privilege('authenticated','public.btp_takeoff_revisions','DELETE')
     OR has_table_privilege('authenticated','public.btp_takeoff_events','INSERT')
     OR has_table_privilege('authenticated','public.btp_takeoff_events','UPDATE')
     OR has_table_privilege('authenticated','public.btp_takeoff_events','DELETE')
     OR has_table_privilege('anon','public.btp_takeoffs','SELECT') THEN
    RAISE EXCEPTION 'schema contract: takeoff writes must stay RPC-only and anonymous reads closed';
  END IF;
  -- #577 : occurrences d'ouvrage du chantier lues et écrites uniquement par RPC JWT.
  FOR missing_name IN SELECT unnest(ARRAY['material_choices','material_choice_options','material_choice_events','project_work_items','project_work_item_events','lot_scope_changes','lot_scope_versions','lot_scope_change_events','lot_scope_change_price_events','lot_payments','lot_payment_events','lot_payment_documents','lot_payment_requests','lot_payment_request_events','lot_payment_checks','payment_holders','lot_held_deposits','lot_held_events','work_contracts','work_contract_events','lot_receptions','lot_reception_events','project_closure_events','project_reception_rules','project_locations','project_location_levels','project_location_events','project_location_links','project_location_link_events','schedule_delay_causes']) LOOP
    IF has_table_privilege('authenticated','public.'||missing_name,'SELECT')
       OR has_table_privilege('authenticated','public.'||missing_name,'INSERT')
       OR has_table_privilege('authenticated','public.'||missing_name,'UPDATE')
       OR has_table_privilege('authenticated','public.'||missing_name,'DELETE')
       OR has_table_privilege('anon','public.'||missing_name,'SELECT') THEN
      RAISE EXCEPTION 'schema contract: % must stay RPC-only',missing_name;
    END IF;
  END LOOP;
  FOR missing_name IN SELECT unnest(ARRAY[
    'public.project_work_items_snapshot_v1(uuid)',
    'public.project_work_items_summary_v1(uuid)',
    'public.project_work_items_page_v1(uuid,jsonb)',
    'public.project_work_item_v1(uuid)',
    'public.project_locations_v1(uuid,jsonb)',
    'public.project_location_history_v1(uuid)',
    'public.project_location_command_v1(text,jsonb,text)',
    'public.project_location_links_v1(uuid,jsonb)',
    'public.project_location_link_command_v1(jsonb,text)',
    'public.project_work_item_history_v1(uuid)',
    'public.project_work_item_command_v1(text,jsonb,text)',
    'public.project_work_item_bulk_v1(text,jsonb,text)',
    'public.btp_takeoff_enter_quantity_v1(jsonb,text)',
    'public.lot_scope_changes_snapshot_v1(uuid)',
    'public.lot_scope_change_command_v1(text,jsonb,text)',
    'public.schedule_delays_v1(uuid)',
    'public.schedule_delay_cause_command_v1(jsonb,text)',
    'public.lot_scope_change_price_command_v1(text,jsonb,text)',
    'public.lot_payments_snapshot_v1(uuid)',
    'public.lot_payment_command_v1(text,jsonb,text)',
    'public.lot_payment_request_command_v1(text,jsonb,text)',
    'public.lot_payment_check_command_v1(text,jsonb,text)',
    'public.lot_payment_checks_v1(uuid)',
    'public.lot_held_command_v1(text,jsonb,text)',
    'public.held_payments_v1(uuid)',
    'public.payment_holder_v1(jsonb)',
    'public.subscription_mine_v1()',
    'public.subscription_menu_v1()',
    'public.subscription_command_v1(text,jsonb,text)',
    'public.subscription_admin_v1()',
    'public.subscription_admin_command_v1(text,jsonb,text)',
    'public.commission_v1(uuid)',
    'public.commission_admin_v1()',
    'public.commission_command_v1(text,jsonb,text)',
    'public.project_payment_status_v1(uuid)',
    'public.work_contracts_v1(uuid)',
    'public.work_contract_command_v1(text,jsonb,text)',
    'public.work_contract_document_v1(uuid,text,text,bigint)',
    'public.dao_signer_v1(jsonb)',
    'public.work_contract_dao_command_v1(text,jsonb,text)',
    'public.work_contracts_dao_v1()',
    'public.lot_receptions_v1(uuid)',
    'public.lot_reception_command_v1(text,jsonb,text)',
    'public.lot_reception_document_v1(uuid,text,text,bigint)',
    'public.material_choices_v1(uuid)',
    'public.material_choice_command_v1(text,jsonb,text)',
    'public.material_photo_upload_v1(uuid,text,bigint,text)',
    'public.site_photo_upload_v1(uuid,text,bigint,text)',
    'public.site_photo_entry_v1(uuid,text,text,integer,uuid[],text)',
    'public.site_photo_attach_v1(uuid,uuid[],text)',
    'public.site_observation_reply_v1(uuid,text)',
    'public.site_photo_journal_v1(uuid,uuid,timestamptz,uuid,integer)',
    'public.push_subscribe_v1(text,text,text,text)',
    'public.push_unsubscribe_v1(text)',
    'public.push_preferences_v1()',
    'public.push_preferences_update_v1(text[],boolean)',
    'public.project_today_v1(uuid)',
    'public.project_budget_v1(uuid)',
    'public.project_report_share_command_v1(jsonb)'
  ]) LOOP
    IF has_function_privilege('anon',missing_name,'EXECUTE')
       OR NOT has_function_privilege('authenticated',missing_name,'EXECUTE') THEN
      RAISE EXCEPTION 'schema contract: work item RPC grant mismatch: %',missing_name;
    END IF;
  END LOOP;
  -- #900 : le contrôle du fichier d'un contrat est réservé au serveur.
  IF has_function_privilege('anon','public.work_contract_document_check_v1(uuid,uuid,uuid,text)','EXECUTE')
     OR has_function_privilege('authenticated','public.work_contract_document_check_v1(uuid,uuid,uuid,text)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.work_contract_document_check_v1(uuid,uuid,uuid,text)','EXECUTE') THEN
    RAISE EXCEPTION 'schema contract: contract file check must stay server only';
  END IF;
  IF has_function_privilege('anon','public.lot_reception_document_check_v1(uuid,uuid,uuid,text)','EXECUTE')
     OR has_function_privilege('authenticated','public.lot_reception_document_check_v1(uuid,uuid,uuid,text)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.lot_reception_document_check_v1(uuid,uuid,uuid,text)','EXECUTE') THEN
    RAISE EXCEPTION 'schema contract: reception file check must stay server only';
  END IF;
  -- #936 : le contrôle d'une photo de matériau est réservé au serveur.
  IF has_function_privilege('anon','public.material_photo_check_v1(uuid,uuid,text)','EXECUTE')
     OR has_function_privilege('authenticated','public.material_photo_check_v1(uuid,uuid,text)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.material_photo_check_v1(uuid,uuid,text)','EXECUTE') THEN
    RAISE EXCEPTION 'schema contract: material photo check must stay server only';
  END IF;
  IF has_function_privilege('anon','dao_private.site_photo_attach_v1(uuid,uuid[],text)','EXECUTE')
     OR has_function_privilege('authenticated','dao_private.site_photo_attach_v1(uuid,uuid[],text)','EXECUTE') THEN
    RAISE EXCEPTION 'schema contract: private photo attachment helper must stay internal';
  END IF;
  -- #926 : le contrôle d'une photo et l'envoi des alertes sont réservés au serveur.
  FOR missing_name IN SELECT unnest(ARRAY['public.site_photo_check_v1(uuid,uuid,text)','public.push_identity_v1(text,text)','public.push_claim_v1(integer)','public.push_forget_v1(uuid[])','public.send_answer_reminders()']) LOOP
    IF has_function_privilege('anon',missing_name,'EXECUTE') OR has_function_privilege('authenticated',missing_name,'EXECUTE')
       OR NOT has_function_privilege('service_role',missing_name,'EXECUTE') THEN
      RAISE EXCEPTION 'schema contract: % must stay server only',missing_name;
    END IF;
  END LOOP;
  -- #619 S2 : usage et échelle du chantier modifiables uniquement par RPC JWT ; recopie interne.
  FOR missing_name IN SELECT unnest(ARRAY[
    'public.set_project_profile_v1(uuid,text,text)',
    'public.set_project_assistant_draft_profile_v1(uuid,text,text)'
  ]) LOOP
    IF has_function_privilege('anon',missing_name,'EXECUTE')
       OR NOT has_function_privilege('authenticated',missing_name,'EXECUTE') THEN
      RAISE EXCEPTION 'schema contract: project profile RPC grant mismatch: %',missing_name;
    END IF;
  END LOOP;
  IF has_function_privilege('authenticated','dao_private.assistant_draft_profile_to_project()','EXECUTE')
     OR has_function_privilege('authenticated','dao_private.publication_profile_from_version()','EXECUTE')
     OR has_function_privilege('authenticated','dao_private.project_version_profile_default()','EXECUTE')
     OR has_table_privilege('authenticated','public.projects','UPDATE')
     OR has_table_privilege('authenticated','public.project_versions','UPDATE')
     OR has_table_privilege('authenticated','public.publications','UPDATE') THEN
    RAISE EXCEPTION 'schema contract: project profile copies must stay internal';
  END IF;
  -- C9 (#619) : circuit court des interventions privées, RPC JWT uniquement.
  FOR missing_name IN SELECT unnest(ARRAY[
    'public.submit_direct_offer_v1(text,uuid,bigint,integer,text,text)',
    'public.direct_offers_v1(uuid)'
  ]) LOOP
    IF has_function_privilege('anon',missing_name,'EXECUTE')
       OR NOT has_function_privilege('authenticated',missing_name,'EXECUTE') THEN
      RAISE EXCEPTION 'schema contract: direct offer RPC grant mismatch: %',missing_name;
    END IF;
  END LOOP;
  -- C3 (#619) : boîte Décisions, lecture seule, RPC JWT uniquement.
  FOR missing_name IN SELECT unnest(ARRAY['public.project_decisions_v1(uuid,integer)']) LOOP
    IF has_function_privilege('anon',missing_name,'EXECUTE')
       OR NOT has_function_privilege('authenticated',missing_name,'EXECUTE') THEN
      RAISE EXCEPTION 'schema contract: project decisions RPC grant mismatch: %',missing_name;
    END IF;
  END LOOP;
  IF has_function_privilege('anon','dao_private.submit_direct_offer_v1(text,uuid,bigint,integer,text,text)','EXECUTE')
     OR has_function_privilege('authenticated','dao_private.direct_offer_lot_state(uuid,uuid)','EXECUTE')
     OR has_function_privilege('authenticated','dao_private.direct_offer_award_guard()','EXECUTE')
     OR has_table_privilege('authenticated','public.bids','INSERT')
     OR has_table_privilege('anon','public.bids','SELECT') THEN
    RAISE EXCEPTION 'schema contract: direct offer internals must stay closed';
  END IF;
  IF has_function_privilege('authenticated','dao_private.import_assistant_work_items_v1(uuid)','EXECUTE')
     OR has_function_privilege('authenticated','dao_private.link_legacy_takeoffs_v1(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'schema contract: work item backfill functions must stay internal';
  END IF;
  FOR missing_name IN SELECT unnest(ARRAY[
    'public.btp_takeoff_snapshot_v1(uuid,uuid)',
    'public.btp_takeoff_template_v1(uuid,uuid)',
    'public.btp_takeoff_command_v1(text,jsonb,text)'
  ]) LOOP
    IF has_function_privilege('anon',missing_name,'EXECUTE')
       OR NOT has_function_privilege('authenticated',missing_name,'EXECUTE') THEN
      RAISE EXCEPTION 'schema contract: takeoff RPC grant mismatch: %',missing_name;
    END IF;
  END LOOP;
  FOR missing_name IN SELECT unnest(ARRAY[
    'public.native_execution_plan_v1(uuid,uuid,integer)',
    'public.native_execution_dependencies_v1(uuid)',
    'public.native_execution_activity_write(uuid,uuid,text,uuid,text,text,text,integer,date,date,integer,integer,text)',
    'public.native_execution_prepare_activity_change(uuid,text,uuid,uuid,text,text,text,integer,date,date,integer,integer,text)',
    'public.native_execution_accept_activity_change(uuid,text,text)',
    'public.record_native_activity_event_v1(uuid,uuid,text,text,integer,date,text,date,text,uuid,bigint,text,uuid[],text)',
    'public.native_execution_prepare_installment_scope(uuid,integer,text,uuid,uuid,uuid,date,date,text)',
    'public.native_execution_accept_installment_scope(uuid,text,text)',
    'public.native_technical_inspections_v1(uuid,uuid,timestamptz,uuid,integer)',
    'public.native_technical_reserves_v1(uuid,uuid,uuid,timestamptz,uuid,integer)',
    'public.native_technical_inspection_events_v1(uuid,timestamptz,uuid,integer)',
    'public.native_technical_reserve_events_v1(uuid,timestamptz,uuid,integer)',
    'public.request_native_technical_inspection_v1(uuid,text,uuid[],text)',
    'public.record_native_technical_inspection_event_v1(uuid,text,text,uuid[],integer,text)',
    'public.create_native_technical_reserve_v1(uuid,uuid,text,text,text,text,text,uuid,uuid,date,uuid[],text)',
    'public.record_native_technical_reserve_event_v1(uuid,text,text,uuid[],integer,text)',
    'public.native_work_situations_v1(uuid,uuid,timestamptz,uuid,integer)',
    'public.native_work_situation_events_v1(uuid,timestamptz,uuid,integer)',
    'public.native_work_situation_command_v1(text,uuid,uuid,uuid,date,date,jsonb,jsonb,text,integer,text)'
  ]) LOOP
    IF has_function_privilege('anon',missing_name,'EXECUTE')
      OR NOT has_function_privilege('authenticated',missing_name,'EXECUTE') THEN
      RAISE EXCEPTION 'schema contract: native tracking RPC grant mismatch: %',missing_name;
    END IF;
  END LOOP;
  IF has_function_privilege('authenticated','dao_private.native_activity_save_revision(uuid,text,uuid)','EXECUTE')
     OR has_function_privilege('authenticated','dao_private.native_execution_activity_overlay(uuid,jsonb)','EXECUTE')
     OR has_function_privilege('authenticated','dao_private.native_activity_engagement_guard()','EXECUTE')
     OR has_function_privilege('authenticated','dao_private.native_execution_dependencies_v1(uuid)','EXECUTE')
     OR has_function_privilege('authenticated','dao_private.native_dependency_endpoint_award_item(uuid,text)','EXECUTE')
     OR NOT EXISTS(select 1 from pg_trigger where tgname='native_execution_activity_engagement_guard' and not tgisinternal) THEN
    RAISE EXCEPTION 'schema contract: internal native activity helpers must not be callable directly';
  END IF;
  FOR missing_name IN SELECT unnest(ARRAY[
    'public.record_site_progress_v2(uuid,uuid,text,integer,text,uuid[],text)',
    'public.record_site_intervention_v2(uuid,uuid,date,text,integer,uuid,bigint,text,uuid[],text)',
    'public.site_execution_snapshot_v2(uuid,timestamp with time zone,uuid,integer)'
  ]) LOOP
    IF has_function_privilege('anon',missing_name,'EXECUTE')
      OR NOT has_function_privilege('authenticated',missing_name,'EXECUTE') THEN
      RAISE EXCEPTION 'schema contract: site execution V2 RPC grant mismatch: %',missing_name;
    END IF;
  END LOOP;
  FOR missing_name IN SELECT unnest(ARRAY[
    'dao_private.record_site_progress_v2(uuid,uuid,text,integer,text,uuid[],text)',
    'dao_private.record_site_intervention_v2(uuid,uuid,date,text,integer,uuid,bigint,text,uuid[],text)',
    'dao_private.site_execution_snapshot_v2(uuid,timestamp with time zone,uuid,integer)'
  ]) LOOP
    IF has_function_privilege('anon',missing_name,'EXECUTE')
      OR NOT has_function_privilege('authenticated',missing_name,'EXECUTE') THEN
      RAISE EXCEPTION 'schema contract: site execution V2 internal grant mismatch: %',missing_name;
    END IF;
  END LOOP;
  IF has_function_privilege('anon','public.my_support_summary()','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.my_support_summary()','EXECUTE')
     OR has_function_privilege('authenticated','dao_private.my_support_summary()','EXECUTE') THEN
    RAISE EXCEPTION 'schema contract: support RPC facade grants differ';
  END IF;
  IF has_table_privilege('authenticated','public.technical_questions','INSERT')
     OR has_table_privilege('authenticated','public.technical_clarifications','INSERT')
     OR has_table_privilege('authenticated','public.technical_rfi_receipts','SELECT')
     OR has_table_privilege('anon','public.technical_questions','SELECT')
     OR has_function_privilege('anon','public.create_rfi_question(uuid,text,text)','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.create_rfi_question(uuid,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'schema contract: RFI tables or RPC grants differ';
  END IF;
  IF has_function_privilege('authenticated','dao_private.dry_run_invitation_expiry_reminders(integer,timestamptz)','EXECUTE')
     OR has_function_privilege('authenticated','dao_private.generate_invitation_expiry_reminders(integer,timestamptz)','EXECUTE')
     OR has_function_privilege('service_role','dao_private.dry_run_invitation_expiry_reminders(integer,timestamptz)','EXECUTE')
     OR has_function_privilege('service_role','dao_private.generate_invitation_expiry_reminders(integer,timestamptz)','EXECUTE') THEN
    RAISE EXCEPTION 'schema contract: reminder engine must stay private and unscheduled';
  END IF;
  IF to_regclass('public.project_invitations_pending_expiry_s2') IS NULL THEN
    RAISE EXCEPTION 'schema contract: pending invitation expiry index missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='projects' AND column_name='client_id' AND is_nullable='YES')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='projects' AND column_name='initiator_id' AND is_nullable='NO')
     OR position('client_id=auth.uid()' IN replace(pg_get_functiondef('dao_private.owner(uuid)'::regprocedure),' ',''))=0 THEN
    RAISE EXCEPTION 'schema contract: client confirmation, initiator or strict owner semantics differ';
  END IF;
  IF has_function_privilege('authenticated','public.initialize_my_account(text,text)','EXECUTE')
     OR has_function_privilege('anon','public.initialize_my_account(text,text,text,text)','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.initialize_my_account(text,text,text,text)','EXECUTE')
     OR NOT has_function_privilege('authenticated','dao_private.initialize_registration_account(text,text,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'schema contract: public registration RPC grants do not match the explicit authenticated allowlist';
  END IF;
  IF has_function_privilege('authenticated','public.award_request_atomic(text,uuid,uuid,uuid,uuid,uuid,bigint)','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.award_bid_item_atomic(text,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'schema contract: browser award grants must expose only the derived-input command';
  END IF;
  FOR missing_name IN SELECT unnest(ARRAY['public.award_bid_group_atomic(text,uuid)','public.cancel_award_item_atomic(text,uuid,text,text)','public.publication_lot_availability(uuid)','public.configure_bid_package(uuid,boolean,uuid[])']) LOOP
    IF has_function_privilege('anon',missing_name,'EXECUTE') OR NOT has_function_privilege('authenticated',missing_name,'EXECUTE') THEN RAISE EXCEPTION 'P2.1 RPC grant mismatch: %',missing_name; END IF;
  END LOOP;
  IF has_table_privilege('authenticated','public.bid_item_results','INSERT') OR has_table_privilege('authenticated','public.award_cancellations','INSERT') OR has_column_privilege('authenticated','public.bid_item_results','source_award_item_id','SELECT') THEN RAISE EXCEPTION 'P2.1 history writes or competing source award exposed'; END IF;
  FOR missing_name IN SELECT unnest(ARRAY[
    'public.create_collaborative_project(text,text,text,uuid,uuid,uuid,text,text,uuid)',
    'public.issue_project_invitation(uuid,text,text,boolean)',
    'public.issue_project_invitation(uuid,text,text,text,boolean)',
    'public.issue_project_invitation(uuid,text,text,text,uuid,boolean)',
    'public.create_client_existing_team_project(text,text,uuid,uuid,uuid,text,text,jsonb,uuid)',
    'public.respond_project_invitation(text,boolean)',
    'public.revoke_project_invitation(uuid)',
    'public.update_project_member(uuid,boolean,boolean)',
    'public.update_project_tracking(uuid,text,text)',
    'public.assign_project_request_member(uuid,uuid)',
    'public.set_project_document_sharing(uuid,text)',
    'public.project_team(uuid)'
  ]) LOOP
    IF has_function_privilege('anon',missing_name,'EXECUTE')
       OR NOT has_function_privilege('authenticated',missing_name,'EXECUTE') THEN
      RAISE EXCEPTION 'schema contract: collaboration RPC % must require authenticated execution', missing_name;
    END IF;
  END LOOP;
  FOR missing_name IN SELECT unnest(ARRAY[
    'public.propose_contract_amendment(uuid,uuid,text,bigint,date,integer,text,uuid)',
    'public.record_contract_amendment_acceptance(uuid,uuid,uuid,text,text,text,jsonb,timestamp with time zone,uuid)',
    'public.validate_contract_amendment(uuid,uuid,text,uuid)',
    'public.reject_contract_amendment(uuid,uuid,text,uuid)',
    'public.cancel_contract_amendment(uuid,uuid,text,uuid)'
  ]) LOOP
    IF has_function_privilege('anon',missing_name,'EXECUTE')
       OR has_function_privilege('authenticated',missing_name,'EXECUTE')
       OR NOT has_function_privilege('service_role',missing_name,'EXECUTE') THEN
      RAISE EXCEPTION 'P2.2-C RPC grant mismatch: %',missing_name;
    END IF;
  END LOOP;
  FOR missing_name IN SELECT unnest(ARRAY[
    'public.open_project_conversation(uuid,uuid)',
    'public.open_project_member_conversation(uuid,uuid)',
    'public.list_my_conversations()',
    'public.list_conversation_messages(uuid,timestamptz,integer)',
    'public.list_conversation_messages_page(uuid,timestamptz,uuid,integer)',
    'public.send_conversation_message(uuid,text,uuid)',
    'public.mark_conversation_read(uuid)',
    'public.mark_conversation_messages_read(uuid,uuid[])'
  ]) LOOP
    IF has_function_privilege('anon',missing_name,'EXECUTE') OR NOT has_function_privilege('authenticated',missing_name,'EXECUTE') THEN
      RAISE EXCEPTION 'messaging RPC grant mismatch: %',missing_name;
    END IF;
  END LOOP;
  -- OCE sync mapping (#58 lot 2): closed tables, service_role-only RPCs.
  FOR missing_name IN SELECT unnest(ARRAY['oce_sync_mappings','oce_sync_wbs','oce_sync_activities','oce_sync_dependencies','oce_sync_journal']) LOOP
    IF has_table_privilege('anon','public.'||missing_name,'SELECT') OR has_table_privilege('authenticated','public.'||missing_name,'SELECT')
       OR has_table_privilege('authenticated','public.'||missing_name,'INSERT') OR has_table_privilege('authenticated','public.'||missing_name,'UPDATE')
       OR has_table_privilege('authenticated','public.'||missing_name,'DELETE') THEN
      RAISE EXCEPTION 'schema contract: OCE sync tables must stay closed: %',missing_name;
    END IF;
  END LOOP;
  FOR missing_name IN SELECT unnest(ARRAY[
    'public.oce_request_mapping(uuid,uuid)','public.oce_set_admission(uuid,boolean)','public.oce_begin_sync(uuid,text,text,text)',
    'public.oce_finish_sync(uuid,boolean,text,text)','public.oce_object_changed(uuid,text,text,text,text)','public.oce_record_object(uuid,text,text,text,text)'
  ]) LOOP
    IF has_function_privilege('anon',missing_name,'EXECUTE') OR has_function_privilege('authenticated',missing_name,'EXECUTE')
       OR NOT has_function_privilege('service_role',missing_name,'EXECUTE') THEN
      RAISE EXCEPTION 'OCE sync RPC grant mismatch: %',missing_name;
    END IF;
  END LOOP;
  -- OCE summary access (#58): authenticated-only boolean check, never anon.
  IF has_function_privilege('anon','public.oce_summary_access(uuid,uuid)','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.oce_summary_access(uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'OCE summary access grant mismatch';
  END IF;
  -- OCE lot plan (#301): closed table; authenticated RPCs for the plan, service_role-only RPC for the synchroniser.
  IF has_table_privilege('anon','public.oce_lot_plans','SELECT') OR has_table_privilege('authenticated','public.oce_lot_plans','SELECT')
     OR has_table_privilege('authenticated','public.oce_lot_plans','INSERT') OR has_table_privilege('authenticated','public.oce_lot_plans','UPDATE') THEN
    RAISE EXCEPTION 'schema contract: oce_lot_plans must stay closed';
  END IF;
  FOR missing_name IN SELECT unnest(ARRAY['public.oce_save_lot_plan(uuid,uuid,date,date,boolean)','public.oce_get_lot_plan(uuid,uuid)','public.oce_resync_access(uuid,uuid)']) LOOP
    IF has_function_privilege('anon',missing_name,'EXECUTE') OR NOT has_function_privilege('authenticated',missing_name,'EXECUTE') THEN
      RAISE EXCEPTION 'OCE lot plan RPC grant mismatch: %',missing_name;
    END IF;
  END LOOP;
  IF has_function_privilege('anon','public.oce_lot_plan_for_sync(uuid,uuid)','EXECUTE') OR has_function_privilege('authenticated','public.oce_lot_plan_for_sync(uuid,uuid)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.oce_lot_plan_for_sync(uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'OCE lot plan sync RPC must be service_role only';
  END IF;
  IF has_function_privilege('anon','public.oce_mark_synced(uuid,integer)','EXECUTE') OR has_function_privilege('authenticated','public.oce_mark_synced(uuid,integer)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.oce_mark_synced(uuid,integer)','EXECUTE') THEN
    RAISE EXCEPTION 'OCE mark-synced RPC must be service_role only';
  END IF;
  IF to_regprocedure('public.oce_mark_synced(uuid)') IS NOT NULL OR to_regprocedure('dao_private.oce_mark_synced(uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'unused OCE mark-synced(uuid) overload must be removed';
  END IF;
  -- Verified Client reviews (#213 R1): closed tables, authenticated-only RPCs, internal helpers not exposed.
  IF has_table_privilege('authenticated','public.contractor_reviews','SELECT')
     OR has_table_privilege('authenticated','public.contractor_reviews','INSERT')
     OR has_table_privilege('authenticated','public.contractor_reviews','UPDATE')
     OR has_table_privilege('authenticated','public.contractor_reviews','DELETE')
     OR has_table_privilege('anon','public.contractor_reviews','SELECT')
     OR has_table_privilege('authenticated','public.contractor_review_responses','SELECT')
     OR has_table_privilege('authenticated','public.contractor_review_responses','INSERT')
     OR has_table_privilege('authenticated','public.contractor_review_responses','UPDATE')
     OR has_table_privilege('authenticated','public.contractor_review_reports','SELECT')
     OR has_table_privilege('authenticated','public.contractor_review_reports','INSERT')
     OR has_table_privilege('authenticated','public.contractor_review_reports','UPDATE') THEN
    RAISE EXCEPTION 'schema contract: review tables must stay RPC-only';
  END IF;
  FOR missing_name IN SELECT unnest(ARRAY[
    'public.my_review_opportunities()',
    'public.submit_contractor_review(uuid,uuid,jsonb)',
    'public.withdraw_contractor_review(uuid)',
    'public.respond_to_contractor_review(uuid,text)',
    'public.report_contractor_review(uuid,text,text)',
    'public.moderate_contractor_review(uuid,text,text)',
    'public.professional_reviews(uuid,integer,integer)',
    'public.my_received_reviews()',
    'public.review_moderation_queue()',
    'public.review_moderation_page(text,integer,integer)'
  ]) LOOP
    IF has_function_privilege('anon',missing_name,'EXECUTE') OR NOT has_function_privilege('authenticated',missing_name,'EXECUTE') THEN
      RAISE EXCEPTION 'review RPC grant mismatch: %',missing_name;
    END IF;
  END LOOP;
  FOR missing_name IN SELECT unnest(ARRAY[
    'dao_private.review_pair(uuid,uuid,uuid)',
    'dao_private.review_work_recorded(uuid,uuid)',
    'dao_private.badge_pieces_missing(uuid)',
    'dao_private.professional_on_web(uuid)',
    'dao_private.web_professional_card(uuid)',
    'dao_private.current_insurance(uuid)',
    'public.web_professional_photo(uuid)',
    'public.send_insurance_reminders()',
    'public.send_payment_reminders()',
    'public.send_invitation_reminders()',
    'public.send_subscription_reminders()',
    'dao_private.subscription_limit(uuid,text)',
    'dao_private.subscription_json(uuid,text)',
    'dao_private.commission_json(uuid,text)',
    'dao_private.commission_signature_ready(uuid)',
    'dao_private.can_read_contractor_reviews(uuid)',
    'dao_private.review_author_label(uuid)',
    'dao_private.contains_contact(text)',
    'dao_private.review_public_json(public.contractor_reviews)',
    'dao_private.review_audit(text,uuid,jsonb)'
  ]) LOOP
    IF has_function_privilege('anon',missing_name,'EXECUTE') OR has_function_privilege('authenticated',missing_name,'EXECUTE') THEN
      RAISE EXCEPTION 'review internal helper must not be executable by clients: %',missing_name;
    END IF;
  END LOOP;
  FOR missing_name IN SELECT unnest(ARRAY[
    'public.set_my_workspace(text)',
    'public.update_my_contractor_profile(text,text,text,text,integer,text,date,uuid[])',
    'public.my_project_invitations()',
    'public.respond_my_project_invitation(uuid,boolean)',
    'public.my_bid_summaries()',
    'public.withdraw_bid_version(uuid)'
  ]) LOOP
    IF has_function_privilege('anon',missing_name,'EXECUTE') OR NOT has_function_privilege('authenticated',missing_name,'EXECUTE') THEN
      RAISE EXCEPTION 'artisan workflow RPC grant mismatch: %',missing_name;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='profiles' AND column_name='last_workspace')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='bid_versions' AND column_name='withdrawn_at')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='bid_versions' AND column_name='withdrawn_by') THEN
    RAISE EXCEPTION 'artisan workflow persistence columns are missing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='project_invitations' AND column_name='principal_request_id'
  ) THEN
    RAISE EXCEPTION 'schema contract: contractor invitations require principal_request_id support';
  END IF;
  IF NOT has_function_privilege('anon','public.preview_project_invitation(text)','EXECUTE') THEN
    RAISE EXCEPTION 'schema contract: token preview must be available before sign-in';
  END IF;
  IF NOT has_function_privilege('anon','public.project_invitation_registration_context(text)','EXECUTE') THEN
    RAISE EXCEPTION 'schema contract: invitation registration context must be available before sign-in';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='contractor_profiles'
      AND column_name='contractor_type' AND (is_nullable<>'YES' OR column_default IS NOT NULL)
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='contractor_profiles'
      AND column_name='contractor_type' AND is_nullable='YES' AND column_default IS NULL
  ) THEN
    RAISE EXCEPTION 'schema contract: contractor_type must remain unset until explicit profile completion';
  END IF;
  IF has_function_privilege('anon','public.rls_auto_enable()','EXECUTE')
     OR has_function_privilege('authenticated','public.rls_auto_enable()','EXECUTE')
     OR has_function_privilege('service_role','public.rls_auto_enable()','EXECUTE')
     OR NOT has_function_privilege('postgres','public.rls_auto_enable()','EXECUTE') THEN
    RAISE EXCEPTION 'schema contract: rls_auto_enable ACL must grant EXECUTE only to postgres';
  END IF;

  FOR state IN
    SELECT * FROM (VALUES
      ('public','projects','read_allowed'),
      ('public','bid_versions','read_allowed'),
      ('public','bid_items','read_allowed'),
      ('public','publications','read_allowed'),
      ('storage','objects','dao_no_direct_read'),
      ('storage','objects','dao_no_direct_insert'),
      ('storage','objects','dao_no_direct_update'),
      ('storage','objects','dao_no_direct_delete')
    ) AS required(schema_name,table_name,policy_name)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies p
      WHERE p.schemaname=state.schema_name AND p.tablename=state.table_name
        AND p.policyname=state.policy_name) THEN
      RAISE EXCEPTION 'schema contract: critical policy %.%.% is missing', state.schema_name,state.table_name,state.policy_name;
    END IF;
  END LOOP;

  FOR state IN
    SELECT * FROM (VALUES
      ('bid_versions','submitted_version_immutable'),
      ('bid_documents','immutable_bid_document'),
      ('bid_group_items','immutable_bid_group_items'),
      ('bid_groups','immutable_bid_groups'),
      ('bid_items','immutable_bid_items'),
      ('bid_item_results','immutable_bid_item_results'),
      ('award_cancellations','immutable_award_cancellations'),
      ('award_items','protect_award_item')
    ) AS required(table_name,trigger_name)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
      JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname=state.table_name
        AND t.tgname=state.trigger_name AND NOT t.tgisinternal AND t.tgenabled='O') THEN
      RAISE EXCEPTION 'schema contract: enabled immutability trigger %.% is missing', state.table_name,state.trigger_name;
    END IF;
  END LOOP;

  IF NOT EXISTS (SELECT 1 FROM storage.buckets b
      WHERE b.id='dao-private' AND b.name='dao-private' AND NOT b.public
        AND b.file_size_limit=20971520
        AND b.allowed_mime_types @> ARRAY['application/pdf','image/jpeg','image/png','image/webp','image/vnd.dwg']::text[]
        AND cardinality(b.allowed_mime_types)=5)
     OR NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname='storage' AND c.relname='objects' AND c.relrowsecurity) THEN
    RAISE EXCEPTION 'schema contract: private dao-private Storage bucket configuration or objects RLS is missing';
  END IF;

  IF (SELECT count(*) FROM public.trades
      WHERE active AND (code,name_fr) IN (
        ('general_contractor','Entreprise générale'),
        ('plumbing','Plomberie'),
        ('electrical','Électricité')
      )) <> 3 THEN
    RAISE EXCEPTION 'schema contract: canonical trade catalog rows are missing or incorrect';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.governorates WHERE code='E2E_TEST')
     OR NOT EXISTS (SELECT 1 FROM public.delegations WHERE code='E2E_TEST_DELEGATION')
     OR NOT EXISTS (SELECT 1 FROM public.localities l JOIN public.delegations d ON d.id=l.delegation_id
       WHERE d.code='E2E_TEST_DELEGATION' AND l.name_fr='Localité E2E') THEN
    RAISE EXCEPTION 'schema contract: synthetic E2E territory seed is missing';
  END IF;

  -- P9-A1: tables stay closed; authenticated callers use only the bounded RPC contract.
  FOR missing_name IN SELECT unnest(ARRAY[
    'precontract_agreements','precontract_agreement_versions',
    'precontract_agreement_acceptances','precontract_agreement_events',
    'precontract_installment_events'
  ]) LOOP
    IF has_table_privilege('anon','public.'||missing_name,'SELECT')
      OR has_table_privilege('authenticated','public.'||missing_name,'SELECT')
      OR has_table_privilege('authenticated','public.'||missing_name,'INSERT')
      OR has_table_privilege('authenticated','public.'||missing_name,'UPDATE')
      OR has_table_privilege('authenticated','public.'||missing_name,'DELETE')
      OR NOT EXISTS(
        SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND c.relname=missing_name AND c.relrowsecurity
      ) THEN
      RAISE EXCEPTION 'precontract agreement table exposure mismatch: %',missing_name;
    END IF;
  END LOOP;
  FOR missing_name IN SELECT unnest(ARRAY[
    'public.propose_precontract_agreement(uuid,uuid,jsonb,uuid)',
    'public.accept_precontract_agreement(uuid,uuid,uuid)',
    'public.reject_precontract_agreement(uuid,uuid,text,uuid)',
    'public.precontract_agreement_snapshot(uuid)',
    'public.precontract_installment_snapshot(uuid)',
    'public.record_precontract_installment_event(uuid,uuid,integer,text,text,uuid)'
  ]) LOOP
    IF has_function_privilege('anon',missing_name,'EXECUTE')
      OR NOT has_function_privilege('authenticated',missing_name,'EXECUTE') THEN
      RAISE EXCEPTION 'precontract agreement RPC grant mismatch: %',missing_name;
    END IF;
  END LOOP;
  FOR missing_name IN SELECT unnest(ARRAY[
    'dao_private.precontract_party_for_award(uuid,uuid)',
    'dao_private.precontract_award_reference(uuid)',
    'dao_private.precontract_normalize_terms(uuid,jsonb)',
    'dao_private.propose_precontract_agreement(uuid,uuid,jsonb,uuid)',
    'dao_private.accept_precontract_agreement(uuid,uuid,uuid)',
    'dao_private.reject_precontract_agreement(uuid,uuid,text,uuid)',
    'dao_private.precontract_agreement_snapshot(uuid)',
    'dao_private.precontract_latest_agreed_version(uuid)',
    'dao_private.precontract_installment_snapshot(uuid)',
    'dao_private.record_precontract_installment_event(uuid,uuid,integer,text,text,uuid)'
  ]) LOOP
    IF has_function_privilege('anon',missing_name,'EXECUTE')
      OR has_function_privilege('authenticated',missing_name,'EXECUTE') THEN
      RAISE EXCEPTION 'precontract internal helper exposed: %',missing_name;
    END IF;
  END LOOP;
  FOR state IN
    SELECT * FROM (VALUES
      ('precontract_agreements','controlled_precontract_agreement_update'),
      ('precontract_agreements','immutable_precontract_agreements'),
      ('precontract_agreement_versions','immutable_precontract_versions'),
      ('precontract_agreement_acceptances','immutable_precontract_acceptances'),
      ('precontract_agreement_events','immutable_precontract_events'),
      ('precontract_installment_events','immutable_precontract_installment_events')
    ) AS required(table_name,trigger_name)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
      JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname=state.table_name
        AND t.tgname=state.trigger_name AND NOT t.tgisinternal AND t.tgenabled='O'
    ) THEN
      RAISE EXCEPTION 'precontract immutability trigger missing: %.%',state.table_name,state.trigger_name;
    END IF;
  END LOOP;

  FOR missing_name IN SELECT unnest(ARRAY[
    'public.native_request_sub_lots_v1(uuid)',
    'public.replace_client_request_sub_lots_v1(uuid,uuid,jsonb)'
  ]) LOOP
    IF has_function_privilege('anon',missing_name,'EXECUTE')
      OR NOT has_function_privilege('authenticated',missing_name,'EXECUTE') THEN
      RAISE EXCEPTION 'client official sub-lot API grant mismatch: %',missing_name;
    END IF;
  END LOOP;
  FOR missing_name IN SELECT unnest(ARRAY[
    'dao_private.native_request_sub_lots_v1(uuid)',
    'dao_private.replace_client_request_sub_lots_v1(uuid,uuid,jsonb)'
  ]) LOOP
    IF has_function_privilege('anon',missing_name,'EXECUTE')
      OR has_function_privilege('authenticated',missing_name,'EXECUTE') THEN
      RAISE EXCEPTION 'client official sub-lot internal helper exposed: %',missing_name;
    END IF;
  END LOOP;

  -- #555 Vault contract: the reduced PGlite fixture can skip if the bridge is absent.
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public'
      AND p.proname='provider_secret_put'
      AND pg_get_function_identity_arguments(p.oid)='p_name text, p_value text'
  ) THEN
    SELECT pg_get_functiondef(provider_secret_signature::regprocedure) INTO provider_secret_definition;
    IF position('where name=p_name for update' IN lower(provider_secret_definition)) = 0 THEN
      RAISE EXCEPTION 'provider_secret_put must lock an existing Vault row before rotation';
    END IF;
    IF has_function_privilege('anon', provider_secret_signature, 'EXECUTE')
      OR has_function_privilege('authenticated', provider_secret_signature, 'EXECUTE')
      OR NOT has_function_privilege('service_role', provider_secret_signature, 'EXECUTE') THEN
      RAISE EXCEPTION 'provider_secret_put execution grants exceed the service-role contract';
    END IF;
  ELSE
    RAISE NOTICE 'provider_secret_put contract skipped: Vault bridge is excluded from the PGlite fixture';
  END IF;

  -- #1153: replacement release is independent of cancelling the original award.
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger t
    JOIN pg_class c ON c.oid=t.tgrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname='site_log_events'
      AND t.tgname='reject_interrupted_site_entry_v1' AND NOT t.tgisinternal
  ) THEN
    RAISE EXCEPTION 'private intervention stop-write trigger is missing';
  END IF;
  IF has_function_privilege('anon','dao_private.reject_interrupted_site_entry_v1()','EXECUTE')
    OR has_function_privilege('authenticated','dao_private.reject_interrupted_site_entry_v1()','EXECUTE') THEN
    RAISE EXCEPTION 'private intervention trigger helper is directly executable';
  END IF;
  SELECT p.prosrc INTO private_release_definition
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='dao_private' AND p.proname='release_private_replacement_v1'
      AND pg_get_function_identity_arguments(p.oid)='p_proposal uuid';
  IF NOT FOUND OR position('i.active' IN private_release_definition)>0 THEN
    RAISE EXCEPTION 'replacement must preserve the original active award';
  END IF;
  IF position('for update' IN lower(private_release_definition))=0
    OR position('replacement_overlap' IN private_release_definition)=0 THEN
    RAISE EXCEPTION 'replacement release must lock the original award and reject an exact duplicate scope';
  END IF;
  SELECT p.prosrc INTO private_assignment_definition
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='dao_private' AND p.proname='guard_existing_team_v2_assignment'
      AND pg_get_function_identity_arguments(p.oid)='';
  IF NOT FOUND OR position('m.status=''revoked''' IN private_assignment_definition)=0 THEN
    RAISE EXCEPTION 'revoked participant detachment must preserve the award assignment history';
  END IF;

  RAISE NOTICE 'schema contract passed: migrations, RLS, event trigger, RPCs, immutability, Storage, trades, and E2E seed';
END
$schema_contract$;

-- #515 real sandbox check contract.
