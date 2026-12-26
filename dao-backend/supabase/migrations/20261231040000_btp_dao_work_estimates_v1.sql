-- #836 — Prix estimés D.A.O. par ouvrage, proposés à défaut de tarif vérifié (décision d'Ahmed, 26/12/2026).
-- Ce ne sont NI des tarifs relevés NI des prix vérifiés : ils restent hors du registre btp_price_*, et un tarif
-- vérifié du registre (ou une hypothèse privée demandée) passe toujours avant eux.
-- Montants HT en millimes, produits par `python3 scripts/btp_work_estimates.py --sql` (méthode et sources dans le script).
-- Ne jamais modifier cette version après fusion : de nouveaux montants demandent une fonction _v2.
create function dao_private.btp_dao_work_estimates_v1()
returns table(work_code text, unit_code text, amount_min_minor bigint, amount_max_minor bigint, conditions_fr text)
language sql immutable set search_path='' as $$
  values
    ('btp_work_earthworks','m3',18000::bigint,31000::bigint,'Terrain ordinaire, évacuation proche'),
    ('btp_work_foundations','m3',600000,900000,'Béton, acier et coffrage compris'),
    ('btp_work_structure','m3',860000,1300000,'Béton, acier et coffrage compris'),
    ('btp_work_masonry','m2',40000,60000,'Brique ou bloc, sans enduit'),
    ('btp_work_waterproofing','m2',37000,56000,'Membrane bitumineuse, sans isolation'),
    ('btp_work_roof_waterproofing_surface','m2',37000,56000,'Membrane bitumineuse, sans isolation'),
    ('btp_work_tiling','m2',48000,90000,'Carrelage courant, pose et colle comprises'),
    ('btp_work_painting','m2',11000,19000,'Support sain, deux couches'),
    ('btp_work_facade_render','m2',24000,39000,'Enduit ciment, échafaudage simple'),
    ('btp_work_floor_screed_surface','m2',18000,26000,'Environ 5 cm'),
    ('btp_work_electrical_point_count','unit',48000,72000,'Prise, interrupteur ou point lumineux, câblage compris'),
    ('btp_work_opening_count','unit',560000,840000,'Porte intérieure ou fenêtre d’environ 1,5 m²'),
    ('btp_work_external_insulation','m2',70000,105000,'Isolant et enduit de finition'),
    ('btp_work_water_network','m',28000,42000,'Tube courant, pose et raccords compris'),
    ('btp_work_verified_pipe_route','m',28000,42000,'Tube courant, pose et raccords compris'),
    ('btp_work_sanitary_fixture_count','unit',600000,900000,'Un appareil courant (WC, lavabo ou douche), robinetterie comprise'),
    ('btp_work_demolition_surface','m2',14000,22000,'Cloison ou revêtement, évacuation comprise'),
    ('btp_work_terrace','m2',105000,155000,'Dallage en béton et carrelage'),
    ('btp_work_garden','m2',20000,30000,'Terre végétale, gazon et plantations simples'),
    ('btp_work_garage','unit',13000000,19000000,'Une voiture, environ 18 m², porte comprise'),
    ('btp_work_pool','unit',36500000,57500000,'Bassin en béton de 8 x 4 m, filtration comprise'),
    ('btp_work_kitchen','package',8000000,12000000,'Environ 4 m linéaires, hors électroménager'),
    ('btp_work_architectural_plans','package',5500000,8500000,'Maison jusqu’à 200 m², plans et permis, sans suivi du chantier'),
    ('btp_work_soil_study','package',2000000,3000000,'Maison individuelle, deux sondages')
$$;
revoke all on function dao_private.btp_dao_work_estimates_v1() from public, anon, authenticated;

-- L'estimation d'un chantier peut compléter ses lignes sans tarif, uniquement sur demande (`includeDaoEstimates`).
do $$
declare d text; n text; pair text[];
begin
  d := pg_get_functiondef('dao_private.btp_estimate_compute(uuid,jsonb)'::regprocedure);
  foreach pair slice 1 in array array[
    [$a$v_wi record; v_req uuid;$a$, $b$v_dao boolean; v_est record; v_dao_lines int:=0; v_wi record; v_req uuid;$b$],
    [$a$'includePrivateAssumptions','includeAssistantScope','includeValidatedTakeoffs','lines','note')$a$,
     $b$'includePrivateAssumptions','includeDaoEstimates','includeAssistantScope','includeValidatedTakeoffs','lines','note')$b$],
    [$a$array['includePrivateAssumptions','includeAssistantScope','includeValidatedTakeoffs'] loop$a$,
     $b$array['includePrivateAssumptions','includeDaoEstimates','includeAssistantScope','includeValidatedTakeoffs'] loop$b$],
    [$a$  if v_mode='simulation' and v_private then$a$,
     $b$  v_dao:=coalesce((p_input->>'includeDaoEstimates')::boolean,false);
  if v_mode='simulation' and v_dao then raise exception using errcode='22023',message='simulation never mixes D.A.O. estimates'; end if;
  if v_mode='simulation' and v_private then$b$],
    [$a$      v_codes:=v_codes||coalesce(v_reason,'price_missing');$a$,
     $b$      select e.* into v_est from dao_private.btp_dao_work_estimates_v1() e where v_dao and e.work_code=v_work.code and e.unit_code=v_work.unit_code;
      if v_est.work_code is not null then
        if v_qty is not null then v_dao_lines:=v_dao_lines+1; end if;
        v_has_composite:=true; v_warn:=v_warn||'dao_estimate_price'::text;
        -- Un tarif vérifié existe mais ne s'applique pas : son motif reste visible.
        if v_reason is not null then v_warn:=v_warn||v_reason; end if;
        v_cands:=jsonb_build_array(jsonb_build_object('itemId','dao-estimate:'||v_est.work_code,'revision',1,'priceKind','dao_estimate','component','composite',
          'zone','national','amountMinMinor',v_est.amount_min_minor,'amountMaxMinor',v_est.amount_max_minor,'taxBasis','HT','vatRateBp',1900,
          'includes',jsonb_build_array('supply','installation'),'observedOn','2026-12-26','validFrom','2026-12-26','validTo',null,
          'sourceLocator','Estimation D.A.O.','conditions',v_est.conditions_fr,'source',null,
          'totalHtMinMinor',dao_private.btp_estimate_amount(v_qty_micro,v_est.amount_min_minor,'HT',1900,'HT'),
          'totalHtMaxMinor',dao_private.btp_estimate_amount(v_qty_micro,v_est.amount_max_minor,'HT',1900,'HT'),
          'totalTtcMinMinor',dao_private.btp_estimate_amount(v_qty_micro,v_est.amount_min_minor,'HT',1900,'TTC'),
          'totalTtcMaxMinor',dao_private.btp_estimate_amount(v_qty_micro,v_est.amount_max_minor,'HT',1900,'TTC')));
      else
        v_codes:=v_codes||coalesce(v_reason,'price_missing');
      end if;$b$],
    [$a$'includePrivateAssumptions',v_private,'includeAssistantScope',v_scope,$a$,
     $b$'includePrivateAssumptions',v_private,'includeDaoEstimates',v_dao,'includeAssistantScope',v_scope,$b$],
    [$a$      case when v_private then 'private_assumptions_requested' end,$a$,
     $b$      case when v_private then 'private_assumptions_requested' end,
      case when v_dao_lines>0 then 'dao_estimates_used' end,$b$],
    -- Dans les totaux : l'historique, la référence retenue et le budget du chantier reprennent ce repère.
    [$a$    'totals',v_totals,'byLot'$a$, $b$    'totals',v_totals||jsonb_build_object('daoEstimatedLines',v_dao_lines),'byLot'$b$],
    [$a$mode référence : uniquement des données réelles.')$a$,
     $b$mode référence : uniquement des données réelles.',
      'Sur demande seulement, un prix estimé par D.A.O. complète une ligne sans tarif vérifié ; il est toujours signalé.')$b$]
  ] loop
    n := replace(d, pair[1], pair[2]);
    if n = d then raise exception 'btp_estimate_compute: anchor not found: %', left(pair[1], 60); end if;
    d := n;
  end loop;
  execute d;
end $$;
