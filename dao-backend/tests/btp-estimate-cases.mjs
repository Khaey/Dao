// #551 — base de prix sourcés et estimation déterministe (PGlite, JWT simulé par claim SQL).
// Tous les tarifs ci-dessous sont FICTIFS (source `test_fixture`) ou étiquetés réels de test local :
// aucun n'est un prix de marché.
import { randomUUID } from 'node:crypto';

export async function btpEstimateCases(db, test, { U, P, Q, gov, as }) {
  const eq = (a, b) => { if (a !== b) throw Error(`Expected ${b}, received ${a}`); };
  const rejects = async (fn, code) => { try { await fn(); } catch (e) { eq(e.code, code); return; } throw Error('Unexpected success'); };
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const price = (action, input, key) => one('select public.btp_price_command_v1($1,$2::jsonb,$3)', [action, JSON.stringify(input), key]);
  const estimate = (action, input, key = null) => one('select public.btp_estimate_command_v1($1,$2::jsonb,$3)', [action, JSON.stringify(input), key]);
  const work = async code => (await db.query("select w.id,w.unit_code from public.btp_works w join public.btp_catalog_versions v on v.id=w.catalog_version_id and v.status='published' where w.code=$1", [code])).rows[0];
  const { verifyEstimateResult } = await import('../dist/src/btp-estimate/engine.js');

  // Un relecteur D.A.O. (staff) saisit, un Admin différent vérifie.
  U.reviewer551 = randomUUID();
  await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())', [U.reviewer551, 'reviewer551@example.invalid']);
  await db.query("insert into public.user_roles(user_id,role) values($1,'dao_reviewer')", [U.reviewer551]);
  const otherGov = (await db.query("insert into public.governorates(code,name_fr,name_ar) values('TEST_OTHER_551','Autre territoire synthétique','اختبار') returning id")).rows[0].id;
  const tiling = await work('btp_work_tiling');
  const painting = await work('btp_work_painting');
  const masonry = await work('btp_work_masonry');
  const today = new Date().toISOString().slice(0, 10);
  const past = '2020-01-01';
  let fixture, real, tilingItem;

  await test('btp estimate: anonymous, Artisan and foreign Client are refused', async () => {
    await db.exec('set role anon');
    try { await rejects(() => db.query("select public.btp_estimate_snapshot_v1($1)", [P]), '42501'); } finally { await db.exec('reset role'); }
    await as('proA', () => rejects(() => db.query('select public.btp_estimate_snapshot_v1($1)', [P]), '42501'));
    await as('clientB', () => rejects(() => estimate('preview', { projectId: P }), '42501'));
    await as('clientB', () => rejects(() => db.query('select public.btp_price_list_v1($1)', [P]), '42501'));
  });

  await test('btp prices: only an Admin registers sources; real sources need an HTTPS URI and licence', async () => {
    await as('clientA', () => rejects(() => price('register_source', { code: 'x-src', name: 'Forgée', publisher: 'X', sourceKind: 'market_survey', dataNature: 'real', uri: 'https://example.invalid', licenseNote: 'Aucune' }, 'src-denied-01'), '42501'));
    await as('admin', () => rejects(() => price('register_source', { code: 'no-uri', name: 'Sans URI', publisher: 'X', sourceKind: 'official_publication', dataNature: 'real', licenseNote: 'Licence ouverte' }, 'src-nouri-01'), '23514'));
    await as('admin', () => rejects(() => price('register_source', { code: 'fake-real', name: 'Fictif réel', publisher: 'X', sourceKind: 'test_fixture', dataNature: 'real', licenseNote: 'Test local' }, 'src-mixed-01'), '23514'));
    fixture = (await as('admin', () => price('register_source', { code: 'test-551-fictif', name: 'Jeu de test FICTIF #551', publisher: 'D.A.O. tests', sourceKind: 'test_fixture', dataNature: 'fictitious_test', licenseNote: 'Données fictives de test, aucune valeur de marché' }, 'src-fixture-01'))).source;
    real = (await as('admin', () => price('register_source', { code: 'test-551-real-local', name: 'Source réelle simulée (PGlite)', publisher: 'Éditeur local', sourceKind: 'official_publication', dataNature: 'real', uri: 'https://example.invalid/bareme', licenseNote: 'Fixture locale uniquement' }, 'src-real-01'))).source;
    eq(fixture.data_nature, 'fictitious_test');
  });

  await test('btp prices: Client cannot record an observed price; author cannot verify own price', async () => {
    await as('clientA', () => rejects(() => price('record', { sourceId: fixture.id, workId: tiling.id, amountMinMinor: 25000, taxBasis: 'HT', vatRateBp: 1900, observedOn: past, validFrom: past, sourceLocator: 'Tableau T1' }, 'rec-denied-01'), '42501'));
    tilingItem = (await as('reviewer551', () => price('record', { sourceId: fixture.id, workId: tiling.id, component: 'composite', amountMinMinor: 25000, taxBasis: 'HT', vatRateBp: 1900, includes: ['supply', 'installation'], observedOn: past, validFrom: past, sourceLocator: 'Tableau T1, ligne 3' }, 'rec-tiling-01'))).item;
    eq(tilingItem.status, 'pending'); eq(tilingItem.unitCode, tiling.unit_code);
    await as('reviewer551', () => rejects(() => price('verify', { itemId: tilingItem.id, expectedRevision: 1 }, 'ver-self-01'), '42501'));
    await as('clientA', async () => eq((await one('select public.btp_price_list_v1()')).items.some(i => i.id === tilingItem.id), false));
    const verified = (await as('admin', () => price('verify', { itemId: tilingItem.id, expectedRevision: 1, note: 'Contrôlé' }, 'ver-tiling-01'))).item;
    eq(verified.status, 'verified'); eq(verified.verifiedRevision, 1);
    await as('clientA', async () => eq((await one('select public.btp_price_list_v1()')).items.find(i => i.id === tilingItem.id).verified.amountMinMinor, 25000));
  });

  await test('btp prices: history is append-only and no direct write grant exists', async () => {
    await as('admin', () => rejects(() => db.query("update public.btp_price_items set status='verified'"), '42501'));
    await rejects(() => db.query('update public.btp_price_item_revisions set amount_min_minor=1 where item_id=$1', [tilingItem.id]), '23514');
    await rejects(() => db.query('delete from public.btp_price_events where item_id=$1', [tilingItem.id]), '23514');
  });

  await test('btp estimate: villa without quantities stays unavailable, nothing invented', () => as('clientA', async () => {
    const r = (await estimate('preview', { projectId: P, lines: [{ workId: tiling.id }, { workId: masonry.id }] })).result;
    eq(r.coverage.status, 'unavailable'); eq(r.totals.htMinMinor, null); eq(r.totals.scope, 'none');
    eq(r.missing.length, 2); eq(r.lines.every(l => l.status === 'missing' && l.quantity === null), true);
    // Le seul tarif carrelage est fictif : il n'existe pas en mode référence.
    eq(r.lines.find(l => l.workId === tiling.id).missing.includes('price_missing'), true);
    eq(r.warnings.includes('incomplete_estimate_total_is_not_a_budget'), true);
  }));

  await test('btp estimate: simulation computes exact millimes with explicit VAT and is marked fictitious', () => as('clientA', async () => {
    const r = (await estimate('preview', { projectId: P, mode: 'simulation', lines: [{ workId: tiling.id, quantity: { value: '12.345' }, source: { kind: 'declared', reference: 'Plan client A-1' } }] })).result;
    const line = r.lines[0];
    eq(r.coverage.status, 'complete'); eq(line.status, 'priced');
    eq(line.totals.htMinMinor, 308625); eq(line.totals.ttcMinMinor, 367264); // 12,345 × 25,000 = 308,625 ; × 1,19 = 367,26375
    eq(r.totals.htMinMinor, 308625); eq(r.warnings.includes('simulation_fictitious_test_data'), true);
    eq(line.candidates[0].source.dataNature, 'fictitious_test'); eq(line.warnings.includes('declared_quantity_not_validated'), true);
    eq(verifyEstimateResult(r).ok, true);
  }));

  await test('btp estimate: unit conversion is never implicit and inputs are strictly validated', () => as('clientA', async () => {
    await rejects(() => estimate('preview', { projectId: P, mode: 'simulation', lines: [{ workId: tiling.id, quantity: { value: '10', unit: 'm3' }, source: { kind: 'declared', reference: 'Plan' } }] }), '22023');
    await rejects(() => estimate('preview', { projectId: P, lines: [{ workId: tiling.id, quantity: { value: '-1' }, source: { kind: 'declared', reference: 'Plan' } }] }), '22023');
    await rejects(() => estimate('preview', { projectId: P, lines: [{ workId: randomUUID() }] }), '22023');
    await rejects(() => estimate('preview', { projectId: P, mode: 'simulation', includePrivateAssumptions: true }), '22023');
    await rejects(() => estimate('preview', { projectId: P, forgedTotal: 1 }), '22023');
  }));

  await test('btp estimate: regional price wins, other governorate and expired prices are excluded', async () => {
    const add = async (input, key) => {
      const item = (await as('reviewer551', () => price('record', { sourceId: fixture.id, observedOn: past, validFrom: past, sourceLocator: 'Tableau T2', taxBasis: 'HT', vatRateBp: 1900, ...input }, key))).item;
      await as('admin', () => price('verify', { itemId: item.id, expectedRevision: 1 }, key + '-v'));
      return item;
    };
    await add({ workId: painting.id, amountMinMinor: 10000 }, 'paint-national-01');
    await add({ workId: painting.id, amountMinMinor: 12000, governorateId: gov }, 'paint-regional-01');
    await add({ workId: painting.id, amountMinMinor: 1, governorateId: otherGov }, 'paint-other-01');
    await add({ workId: masonry.id, amountMinMinor: 50000, validTo: '2020-12-31' }, 'mason-expired-01');
    await as('clientA', async () => {
      const r = (await estimate('preview', { projectId: P, mode: 'simulation', lines: [
        { workId: painting.id, quantity: { value: '2' }, source: { kind: 'declared', reference: 'Relevé' } },
        { workId: masonry.id, quantity: { value: '3' }, source: { kind: 'declared', reference: 'Relevé' } }] })).result;
      const paint = r.lines.find(l => l.workId === painting.id); const mason = r.lines.find(l => l.workId === masonry.id);
      eq(paint.candidates.length, 1); eq(paint.candidates[0].zone, 'governorate'); eq(paint.totals.htMinMinor, 24000);
      eq(mason.status, 'missing'); eq(mason.missing.includes('price_out_of_validity_period'), true);
      eq(r.coverage.status, 'partial'); eq(r.totals.scope, 'priced_lines_only'); eq(r.totals.htMinMinor, 24000);
      eq(verifyEstimateResult(r).ok, true);
    });
  });

  await test('btp estimate: equal sources give a range; components-only lines stay partial; TTC without rate gives no HT', async () => {
    const add = async (input, key) => {
      const item = (await as('reviewer551', () => price('record', { sourceId: fixture.id, observedOn: '2024-06-01', validFrom: '2024-06-01', sourceLocator: 'Tableau T3', ...input }, key))).item;
      await as('admin', () => price('verify', { itemId: item.id, expectedRevision: 1 }, key + '-v'));
    };
    const waterproofing = await work('btp_work_waterproofing');
    const terrace = await work('btp_work_terrace');
    await add({ workId: waterproofing.id, amountMinMinor: 8000, taxBasis: 'HT', vatRateBp: 1900 }, 'wp-a-01-551');
    await add({ workId: waterproofing.id, amountMinMinor: 9000, amountMaxMinor: 9500, taxBasis: 'HT', vatRateBp: 1900 }, 'wp-b-01-551');
    await add({ workId: terrace.id, component: 'material', amountMinMinor: 30000, taxBasis: 'TTC' }, 'tr-mat-01-551');
    await as('clientA', async () => {
      const r = (await estimate('preview', { projectId: P, mode: 'simulation', referenceDate: today, lines: [
        { workId: waterproofing.id, quantity: { value: '10' }, source: { kind: 'declared', reference: 'Plan' } },
        { workId: terrace.id, quantity: { value: '4' }, source: { kind: 'declared', reference: 'Plan' } }] })).result;
      const wp = r.lines.find(l => l.workId === waterproofing.id); const tr = r.lines.find(l => l.workId === terrace.id);
      eq(wp.totals.htMinMinor, 80000); eq(wp.totals.htMaxMinor, 95000); eq(wp.warnings.includes('several_sources_range'), true);
      eq(tr.status, 'priced_components'); eq(tr.totals.htMinMinor, null); eq(tr.totals.ttcMinMinor, 120000);
      eq(r.coverage.status, 'partial'); eq(r.totals.htMinMinor, null); eq(r.totals.linesWithoutHt, 1);
      eq(verifyEstimateResult(r).ok, true);
    });
  });

  await test('btp estimate: private assumptions are opt-in, project-scoped and invisible to others', async () => {
    const item = (await as('clientA', () => price('record', { priceKind: 'private_assumption', projectId: P, workId: masonry.id, amountMinMinor: 40000, taxBasis: 'HT', observedOn: today, validFrom: today, sourceLocator: 'Devis reçu par le client' }, 'priv-01-551'))).item;
    eq(item.status, 'declared'); eq(item.verifiedRevision, null);
    await as('clientB', () => rejects(() => price('record', { priceKind: 'private_assumption', projectId: P, workId: masonry.id, amountMinMinor: 1, taxBasis: 'HT', observedOn: today, validFrom: today, sourceLocator: 'Intrusion' }, 'priv-denied-01'), '42501'));
    await as('proA', async () => eq((await db.query('select id from public.btp_price_items where id=$1', [item.id])).rows.length, 0));
    await as('clientA', async () => {
      const line = { workId: masonry.id, quantity: { value: '2' }, source: { kind: 'declared', reference: 'Plan' } };
      const without = (await estimate('preview', { projectId: P, lines: [line] })).result;
      eq(without.lines[0].status, 'missing');
      const withPrivate = (await estimate('preview', { projectId: P, includePrivateAssumptions: true, lines: [line] })).result;
      eq(withPrivate.lines[0].candidates[0].priceKind, 'private_assumption'); eq(withPrivate.lines[0].totals.htMinMinor, 80000);
      eq(withPrivate.lines[0].totals.ttcMinMinor, null);
    });
    await as('admin', () => rejects(() => price('verify', { itemId: item.id, expectedRevision: 1 }, 'priv-verify-01'), '22023'));
  });

  await test('btp estimate: D.A.O. estimates are opt-in, always flagged and never replace a verified or private price', async () => {
    const catalog = (await db.query('select * from dao_private.btp_dao_price_list_v1()')).rows;
    const works = (await db.query("select w.code,w.unit_code from public.btp_works w join public.btp_catalog_versions v on v.id=w.catalog_version_id and v.status='published'")).rows;
    eq(new Set(catalog.map(e => e.work_code)).size, catalog.length);
    eq(catalog.every(e => Number(e.amount_min_minor) > 0 && Number(e.amount_max_minor) > Number(e.amount_min_minor)), true);
    // Une unité différente du référentiel rendrait le prix muet : tout ouvrage publié du même code doit concorder.
    eq(catalog.filter(e => works.some(w => w.code === e.work_code && w.unit_code !== e.unit_code)).length, 0);
    eq(catalog.length, 36); eq(catalog.filter(e => e.work_code.startsWith('btp_work_')).length, 24);
    const painting836 = catalog.find(e => e.work_code === 'btp_work_painting');
    // Baisse générale de 30 % (27/12/2026) : une révision de plus par prix, l'ancienne gardée, rien de baissé deux fois.
    const { readFile } = await import('node:fs/promises');
    const lowering = await readFile(new URL('../supabase/migrations/20270101030000_btp_dao_prices_minus_30_v1.sql', import.meta.url), 'utf8');
    const history = async () => (await db.query(`select r.code,string_agg(v.value_min||'/'||v.value_avg||'/'||v.value_max,' > ' order by v.revision) h from public.btp_sim_rates r
      join public.btp_sim_rate_revisions v on v.rate_id=r.id where r.measure='work_price' group by r.code`)).rows;
    const lowered = await history(); const of = code => lowered.find(x => x.code === code).h;
    eq(of('btp_work_painting'), '11000/14000/19000 > 7500/10000/13500');
    eq(of('btp_work_structure'), '860000/1075000/1300000 > 600000/750000/900000');
    eq(of('btp_work_pool'), '36500000/48000000/57500000 > 25550000/33600000/40250000');
    eq(lowered.length, 36); eq(lowered.filter(x => x.h.split(' > ').length === 1).length, 8); eq(lowered.filter(x => x.h.split(' > ').length === 2).length, 19);
    // Puis sept prix relevés d'après des devis tunisiens : troisième révision, sans toucher aux autres.
    eq(lowered.filter(x => x.h.split(' > ').length === 3).length, 8);
    eq(of('btp_work_masonry').split(' > ').at(-1), '36000/45000/54000'); eq(of('dao_price_inner_plaster').split(' > ').at(-1), '16000/19000/23000');
    eq((await one("select count(*)::int from public.btp_sim_rate_events where event_type='revised' and note='Baisse générale de 30 % (27/12/2026)'")), 28);
    const field = await readFile(new URL('../supabase/migrations/20270101040000_btp_dao_prices_field_quotes_v1.sql', import.meta.url), 'utf8');
    const named = await readFile(new URL('../supabase/migrations/20270101160000_btp_dao_prices_named_items_v1.sql', import.meta.url), 'utf8');
    await db.exec(lowering); await db.exec(field); await db.exec(named); eq(JSON.stringify(await history()), JSON.stringify(lowered));
    // « Divers » détaillé : huit prix en plus, « Divers » inchangé. Tableau électrique importé par l'Admin : corrigé une fois, sauf s'il a été modifié.
    eq(of('dao_price_misc'), '80000/100000/120000 > 55000/70000/85000 > 55000/70000/85000'); eq(of('dao_price_metal_frame'), '142500/178500/214000');
    for (const [start, end] of [[900000, '750000/900000/1100000 > 300000/450000/700000'], [800000, '750000/800000/1100000']]) {
      await db.exec('begin');
      try {
        await db.query(`with r as (insert into public.btp_sim_rates(code,measure,project_kind,scope,variant,basis,label_fr,work_codes,position,status,current_revision,verified_revision,verified_at)
          values('btp_work_tableau_electrique','work_price','price_list','work','all','unit','Tableau électrique',array['btp_work_tableau_electrique'],5000,'verified',1,1,now()) returning id)
          insert into public.btp_sim_rate_revisions(rate_id,revision,value_min,value_avg,value_max,source_id,source_locator,note)
          select r.id,1,750000,$1::bigint,1100000,s.id,'Import Excel du référentiel','Un logement' from r,public.btp_sim_sources s where s.code='liste-prix-dao'`, [start]);
        await db.exec(named); await db.exec(named);
        eq((await history()).find(x => x.code === 'btp_work_tableau_electrique').h, end);
      } finally { await db.exec('rollback'); }
    }
    // Devis d'un chantier réel (29/12/2026) : sans les ouvrages importés, seuls carrelage et porte changent ; avec eux, quatorze ouvrages dans une version publiée de plus.
    const quotes = await readFile(new URL('../supabase/migrations/20270102020000_btp_quotes_works_v1.sql', import.meta.url), 'utf8');
    eq(of('btp_work_tiling').split(' > ').at(-1), '65000/80000/105000'); eq(of('dao_price_inner_door').split(' > ').at(-1), '500000/650000/900000');
    await db.exec(quotes); eq(JSON.stringify(await history()), JSON.stringify(lowered)); eq(await one("select count(*)::int from public.btp_works where code='btp_work_wc_exterieur'"), 0);
    await db.exec('begin');
    try {
      const published = () => db.query("select v.code,(select count(*)::int from public.btp_works w where w.catalog_version_id=v.id) n from public.btp_catalog_versions v where v.country_code='TN' and v.status='published'").then(r => r.rows[0]);
      await as('admin', async () => {
        const sub = await one("select s.id from public.btp_sub_lots s join public.btp_catalog_versions v on v.id=s.catalog_version_id and v.status='published' where s.code='btp_sub_outdoor'");
        const works = [{ code: 'btp_work_mur_de_cloture_enduit', subLotId: sub, label: 'Mur de clôture enduit', unitCode: 'm', price: { amount: 230000, min: 195000, max: 270000 } }];
        const draft = (await one('select public.btp_admin_import_works($1::jsonb,$2)', [JSON.stringify({ draftVersionId: null, prices: [], works }), 'Import de test'])).draft;
        await one('select public.btp_admin_publish_draft($1,$2)', [draft.id, 'Publication de test']);
      });
      const before = await published(); await db.exec(quotes); const after = await published();
      eq(after.n, before.n + 14); eq(after.code !== before.code, true);
      eq((await history()).find(x => x.code === 'btp_work_mur_de_cloture_enduit').h, '195000/230000/270000 > 260000/310000/370000');
      const listed = (await db.query('select work_code,unit_code from dao_private.btp_dao_price_list_v1()')).rows;
      const added = (await db.query("select w.code,w.unit_code from public.btp_works w join public.btp_catalog_versions v on v.id=w.catalog_version_id and v.status='published' where w.source_ref like 'Devis d’un chantier réel%'")).rows;
      eq(added.length, 14); eq(added.every(w => listed.some(e => e.work_code === w.code && e.unit_code === w.unit_code)), true);
      const all = JSON.stringify(await history()); await db.exec(quotes); eq(JSON.stringify(await history()), all); eq((await published()).code, after.code);
    } finally { await db.exec('rollback'); }
    await as('clientA', () => rejects(() => db.query('select * from dao_private.btp_dao_price_list_v1()'), '42501'));
    await as('clientA', async () => {
      const lines = [{ workId: painting.id, quantity: { value: '10' }, source: { kind: 'declared', reference: 'Plan' } }, { workId: masonry.id, quantity: { value: '2' }, source: { kind: 'declared', reference: 'Plan' } }];
      eq((await estimate('preview', { projectId: P, lines })).result.coverage.status, 'unavailable');
      const r = (await estimate('preview', { projectId: P, includeDaoEstimates: true, includePrivateAssumptions: true, lines })).result;
      const paint = r.lines.find(l => l.workId === painting.id); const mason = r.lines.find(l => l.workId === masonry.id);
      eq(r.coverage.status, 'complete'); eq(paint.candidates[0].priceKind, 'dao_estimate'); eq(paint.candidates[0].source, null);
      eq(paint.totals.htMinMinor, 10 * Number(painting836.amount_min_minor)); eq(paint.totals.ttcMaxMinor, 11.9 * Number(painting836.amount_max_minor));
      eq(paint.warnings.includes('dao_estimate_price'), true); eq(r.warnings.includes('dao_estimates_used'), true);
      eq(mason.candidates[0].priceKind, 'private_assumption'); eq(mason.warnings.includes('dao_estimate_price'), false);
      eq(verifyEstimateResult(r).ok, true);
      eq(verifyEstimateResult({ ...r, warnings: [] }).ok, false);
      eq(r.totals.daoEstimatedLines, 1); eq(verifyEstimateResult({ ...r, totals: { ...r.totals, daoEstimatedLines: 0 } }).ok, false);
      const unknown = (await estimate('preview', { projectId: P, includeDaoEstimates: true, lines: [{ workId: painting.id }] })).result.lines[0];
      eq(unknown.status, 'missing'); eq(unknown.missing.includes('quantity_missing'), true); eq(unknown.missing.includes('price_missing'), false);
      await rejects(() => estimate('preview', { projectId: P, mode: 'simulation', includeDaoEstimates: true, lines }), '22023');
    });
    // Le repère suit le total dans l'historique, la référence retenue et le budget du chantier.
    await db.exec('begin');
    try {
      await as('clientA', async () => {
        const e = await estimate('calculate', { projectId: P, label: 'Budget estimé #836', includeDaoEstimates: true, lines: [{ workId: painting.id, quantity: { value: '10' }, source: { kind: 'declared', reference: 'Plan' } }] }, 'dao-est-calc-01');
        const kept = await estimate('approve', { estimateId: e.id, expectedRevision: 1 }, 'dao-est-appr-01');
        eq(kept.current.result.totals.daoEstimatedLines, 1); eq(kept.history[0].totals.daoEstimatedLines, 1);
        eq((await one('select public.project_budget_v1($1)', [P])).planned.totals.daoEstimatedLines, 1);
      });
    } finally { await db.exec('rollback'); }
    // Un tarif réel vérifié mais périmé reste annoncé à côté de l'estimation.
    await db.exec('begin');
    try {
      const old = (await as('reviewer551', () => price('record', { sourceId: real.id, workId: painting.id, amountMinMinor: 9000, taxBasis: 'HT', vatRateBp: 1900, observedOn: past, validFrom: past, validTo: '2020-12-31', sourceLocator: 'Tableau périmé' }, 'dao-est-old-01'))).item;
      await as('admin', () => price('verify', { itemId: old.id, expectedRevision: 1 }, 'dao-est-old-01-v'));
      await as('clientA', async () => {
        const l = (await estimate('preview', { projectId: P, includeDaoEstimates: true, lines: [{ workId: painting.id, quantity: { value: '1' }, source: { kind: 'declared', reference: 'Plan' } }] })).result.lines[0];
        eq(l.candidates[0].priceKind, 'dao_estimate'); eq(l.warnings.includes('price_out_of_validity_period'), true);
      });
    } finally { await db.exec('rollback'); }
    // Un tarif réel vérifié passe devant l'estimation.
    await db.exec('begin');
    try {
      const item = (await as('reviewer551', () => price('record', { sourceId: real.id, workId: painting.id, amountMinMinor: 13000, taxBasis: 'HT', vatRateBp: 1900, observedOn: today, validFrom: today, sourceLocator: 'Tableau peinture' }, 'dao-est-real-01'))).item;
      await as('admin', () => price('verify', { itemId: item.id, expectedRevision: 1 }, 'dao-est-real-01-v'));
      await as('clientA', async () => {
        const r = (await estimate('preview', { projectId: P, includeDaoEstimates: true, lines: [{ workId: painting.id, quantity: { value: '1' }, source: { kind: 'declared', reference: 'Plan' } }] })).result;
        eq(r.lines[0].candidates[0].priceKind, 'observed'); eq(r.totals.htMinMinor, 13000); eq(r.warnings.includes('dao_estimates_used'), false);
      });
    } finally { await db.exec('rollback'); }
  });

  await test('btp price list: one Admin change moves both the estimate and the simulator, with author and history', async () => {
    const list = (action, input = {}) => one('select public.btp_dao_price_admin_v1($1,$2::jsonb)', [action, JSON.stringify(input)]);
    const served = async () => (await one('select public.btp_sim_catalog_v1()')).workPrices.find(p => p.code === 'btp_work_painting').amount;
    const change = { code: 'btp_work_painting', expectedRevision: 2, amount: 21000, min: 17000, max: 28000, reason: 'Prix relevé par l’architecte' };
    for (const who of ['clientA', 'proA', 'reviewer551']) { await as(who, () => rejects(() => list('price_list'), '42501')); await as(who, () => rejects(() => list('price_set', change), '42501')); }
    await db.exec('begin');
    try {
      const line = { projectId: P, includeDaoEstimates: true, lines: [{ workId: painting.id, quantity: { value: '10' }, source: { kind: 'declared', reference: 'Plan' } }] };
      eq(await served(), 10000);
      await as('clientA', async () => eq((await estimate('preview', line)).result.totals.htMinMinor, 75000));
      const row = (await as('admin', () => list('price_set', change))).prices.find(p => p.code === 'btp_work_painting');
      eq(row.revision, 3); eq(row.amount, 21000); eq(row.conditions, 'Support sain, deux couches');
      eq(row.history.map(h => h.amount).join(), '21000,10000,14000'); eq(row.history[0].reason, change.reason); eq(typeof row.history[0].actor, 'string'); eq(row.history[1].actor, null);
      eq(await served(), 21000);
      await as('clientA', async () => {
        const r = (await estimate('preview', line)).result;
        eq(r.totals.htMinMinor, 170000); eq(r.totals.htMaxMinor, 280000); eq(r.lines[0].candidates[0].revision, 3); eq(verifyEstimateResult(r).ok, true);
      });
    } finally { await db.exec('rollback'); }
    const bad = [[{ expectedRevision: 9 }, '40001'], [{ code: 'btp_work_inconnu' }, 'P0002'], [{ min: 0 }, '22023'], [{ amount: 14000.5 }, '22023'], [{ amount: 90000 }, '22023'], [{ min: null }, '22023'],
      [{ extra: 1 }, '22023'], [{ amount: 10000, min: 7500, max: 13500 }, '22023'], [{ expectedRevision: null }, '40001']];
    for (const [patch, code] of bad) await as('admin', () => rejects(() => list('price_set', { ...change, ...patch }), code));
    await as('admin', () => rejects(() => list('drop'), '22023'));
    // L'écran du barème ne peut ni voir, ni contourner la liste.
    const sim = (action, input = {}) => one('select public.btp_sim_admin_v1($1,$2::jsonb)', [action, JSON.stringify(input)]);
    const id = await one("select id from public.btp_sim_rates where code='btp_work_painting'");
    await as('admin', async () => {
      const all = await sim('list');
      eq(all.rates.some(r => r.measure === 'work_price'), false);
      for (const action of ['record', 'verify', 'reject', 'retire']) await rejects(() => sim(action, { rateId: id, expectedRevision: 1, note: 'essai' }), '22023');
      const demo = all.rates.find(r => r.code === 'cost.building.office.confort.factice');
      await rejects(() => sim('record', { rateId: demo.id, expectedRevision: demo.revision, min: 1, max: 2, sourceId: all.sources.find(s => s.code === 'valeur-factice-dao').id, sourceLocator: 'à la main' }), '22023');
    });
  });

  await test('btp referential import: prices apply at once, works go to a draft, all or nothing, Admin only', async () => {
    const { previewReferentialImport, referentialSheets } = await import('../dist/src/work-import/referential.js');
    const { readXlsx, writeXlsx } = await import('../dist/src/spreadsheet/xlsx.js');
    const list = action => one('select public.btp_dao_price_admin_v1($1)', [action]);
    const send = (payload, draftVersionId = null) => one('select public.btp_admin_import_works($1::jsonb,$2)', [JSON.stringify({ draftVersionId, ...payload }), 'Import Excel : essai.xlsx']);
    const state = async () => ({ catalog: await one('select public.btp_admin_catalog()'), prices: (await list('price_list')).prices });
    const edit = async (change) => { const s = await state(); const rows = await readXlsx(writeXlsx(referentialSheets(s.catalog, s.prices))); change(rows); return { ...s, preview: previewReferentialImport(rows, s.catalog, s.prices) }; };
    const row = (rows, code) => rows.find(r => r?.[0] === code);
    const change = rows => {
      row(rows, 'btp_work_painting')[5] = 21; row(rows, 'btp_work_masonry')[3] = 'Maçonnerie, cloisons et murs';
      const tiling = row(rows, 'btp_work_tiling'); rows.push([null, tiling[1], tiling[2], 'Parquet stratifié', 'm²', 65, 50, 80, 'Pose flottante et sous-couche'], [null, null, tiling[2], 'Moquette', 'm²']);
    };
    const draftBefore = await as('admin', async () => (await state()).catalog.versions.find(v => v.status === 'draft'));
    eq(draftBefore, undefined);
    const { preview } = await as('admin', () => edit(change));
    eq(preview.invalid, 0); eq(preview.payload.prices.length, 1); eq(preview.payload.works.length, 3);
    for (const who of ['clientA', 'proA', 'reviewer551']) await as(who, () => rejects(() => send(preview.payload), '42501'));
    await db.exec('begin');
    try {
      const done = await as('admin', () => send(preview.payload));
      eq(done.added, 2); eq(done.renamed, 1); eq(done.prices, 2); eq(done.draft.created, true);
      const after = await as('admin', state);
      const price = after.prices.find(p => p.code === 'btp_work_painting'); eq(price.amount, 21000); eq(price.revision, 3); eq(price.history[0].reason, 'Import Excel : essai.xlsx');
      const floor = after.prices.find(p => p.code === 'btp_work_parquet_stratifie'); eq([floor.amount, floor.min, floor.max, floor.unitCode, floor.revision].join(), '65000,50000,80000,m2,1');
      eq(after.catalog.version.status, 'published'); eq(after.catalog.works.some(w => w.label === 'Moquette'), false);
      const draft = await as('admin', () => one('select public.btp_admin_catalog($1)', [done.draft.id]));
      eq(draft.works.filter(w => ['Parquet stratifié', 'Moquette', 'Maçonnerie, cloisons et murs'].includes(w.label)).length, 3);
      eq(draft.works.find(w => w.label === 'Moquette').relevance, 'optional'); eq(draft.validation.ok, true);
      // Le simulateur et l'estimation continuent de lire la même liste.
      eq((await one('select public.btp_sim_catalog_v1()')).workPrices.find(p => p.code === 'btp_work_painting').amount, 21000);
      // Un réimport du même nom ne réutilise pas le code ; l'aperçu périmé est refusé.
      const again = { prices: [], works: [preview.payload.works.find(w => w.label === 'Moquette')] };
      await as('admin', async () => { await db.exec('savepoint s'); await rejects(() => send(again), '40001'); await db.exec('rollback to s'); });
      await as('admin', () => send(again, done.draft.id));
      eq((await as('admin', () => one('select public.btp_admin_catalog($1)', [done.draft.id]))).works.some(w => w.code === 'btp_work_moquette_2'), true);
    } finally { await db.exec('rollback'); }
    // Une ligne refusée par la base annule tout.
    const bad = { prices: [preview.payload.prices[0], { ...preview.payload.prices[0], code: 'btp_work_tiling', expectedRevision: 9 }], works: [] };
    await as('admin', () => rejects(() => send(bad), '40001'));
    for (const payload of [{ prices: [], works: [] }, { prices: [] }, { prices: [{ ...preview.payload.prices[0], min: 0 }], works: [] }, { prices: [], works: [], extra: 1 }]) await as('admin', () => rejects(() => send(payload), '22023'));
    eq((await as('admin', state)).prices.find(p => p.code === 'btp_work_painting').revision, 2);
  });

  let est;
  await test('btp estimate: revisions are idempotent, optimistic and immutable after approval', async () => {
    const input = { projectId: P, label: 'Budget simulation #551', mode: 'simulation', lines: [{ workId: tiling.id, quantity: { value: '10' }, source: { kind: 'declared', reference: 'Plan A' } }] };
    await as('clientA', async () => {
      est = await estimate('calculate', input, 'est-calc-0001');
      const replay = await estimate('calculate', input, 'est-calc-0001');
      eq(replay.id, est.id); eq(replay.current.resultSha256, est.current.resultSha256);
      await rejects(() => estimate('calculate', { ...input, label: 'Autre' }, 'est-calc-0001'), '22023');
      eq(est.current.result.totals.htMinMinor, 250000);
      await rejects(() => estimate('approve', { estimateId: est.id, expectedRevision: 2 }, 'est-appr-stale'), '40001');
      const approved = await estimate('approve', { estimateId: est.id, expectedRevision: 1, note: 'Référence de travail' }, 'est-appr-0001');
      eq(approved.status, 'approved'); eq(approved.approvedRevision, 1);
      const revised = await estimate('calculate', { ...input, estimateId: est.id, expectedRevision: 1, lines: [{ ...input.lines[0], quantity: { value: '11' } }] }, 'est-calc-0002');
      eq(revised.status, 'draft'); eq(revised.currentRevision, 2); eq(revised.approvedRevision, 1);
      eq(revised.approved.result.totals.htMinMinor, 250000); eq(revised.current.result.totals.htMinMinor, 275000);
      eq(revised.events.some(e => e.type === 'approval_superseded'), true); eq(revised.history.length, 2);
      await rejects(() => db.query('update public.btp_estimates set label=$1 where id=$2', ['forgé', est.id]), '42501');
    });
    await rejects(() => db.query('update public.btp_estimate_revisions set result=$1 where estimate_id=$2', ['{}', est.id]), '23514');
    await rejects(() => db.query('delete from public.btp_estimates where id=$1', [est.id]), '42501');
    await as('proA', async () => eq((await db.query('select id from public.btp_estimates where id=$1', [est.id])).rows.length, 0));
    await as('admin', async () => eq((await one('select public.btp_estimate_snapshot_v1($1)', [P])).estimates[0].id, est.id));
  });

  await test('btp estimate: unavailable estimate cannot be retained', () => as('clientA', async () => {
    const e = await estimate('calculate', { projectId: P, label: 'Sans quantités', lines: [{ workId: masonry.id }] }, 'est-unav-0001');
    eq(e.current.coverageStatus, 'unavailable');
    await rejects(() => estimate('approve', { estimateId: e.id, expectedRevision: 1 }, 'est-unav-appr'), '22023');
  }));

  await test('btp estimate: validated takeoff quantities are read by contract, never trusted from the client', async () => {
    const real548 = (await db.query("select to_regclass('public.btp_takeoffs') is not null as ok")).rows[0].ok;
    await db.exec('begin');
    try {
      if (!real548) {
        // Contrat minimal de #548 (colonnes lues par le moteur), seulement si le moteur de métrés n'est pas installé.
        await db.exec(`create table public.btp_takeoffs(id uuid primary key,project_id uuid,work_id uuid,scope_key text,label text,status text,current_revision int,validated_revision int);
          create table public.btp_takeoff_revisions(takeoff_id uuid,revision int,calculation_status text,justification jsonb);
          grant select on public.btp_takeoffs,public.btp_takeoff_revisions to authenticated;`);
      }
      const t = randomUUID(); const foreign = randomUUID();
      if (!real548) {
        await db.query("insert into public.btp_takeoffs values($1,$2,$3,'main','Carrelage séjour','draft',2,1),($4,$5,$3,'main','Autre chantier','validated',1,1)", [t, P, tiling.id, foreign, Q]);
        await db.query(`insert into public.btp_takeoff_revisions values($1,1,'calculated','{"result":{"value":"20.00","unit":"${tiling.unit_code}"}}'),($2,1,'calculated','{"result":{"value":"5","unit":"${tiling.unit_code}"}}')`, [t, foreign]);
      } else {
        // Contrat #548 réel : fixture complète et transactionnelle, sans dépendre de l'ordre des autres suites.
        const template=(await db.query('select id,catalog_version_id from public.btp_measurement_templates where work_id=$1',[tiling.id])).rows[0];
        await db.query(`insert into public.btp_takeoffs(id,project_id,catalog_version_id,work_id,template_id,scope_key,label,created_by,status,current_revision,validated_revision)
          values($1,$2,$3,$4,$5,'estimate-contract','Carrelage séjour',$6,'draft',2,1),
            ($7,$8,$3,$4,$5,'estimate-contract','Autre chantier',$9,'validated',1,1)`,
          [t,P,template.catalog_version_id,tiling.id,template.id,U.clientA,foreign,Q,U.clientB]);
        await db.query(`insert into public.btp_takeoff_revisions(takeoff_id,revision,calculation_status,canonical_inputs,formula_snapshot,justification,input_sha256,result_sha256,created_by)
          values($1,1,'calculated','{}','{}',$2::jsonb,repeat('a',64),repeat('b',64),$3),
            ($1,2,'calculated','{}','{}',$4::jsonb,repeat('c',64),repeat('d',64),$3),
            ($5,1,'calculated','{}','{}',$6::jsonb,repeat('e',64),repeat('f',64),$7)`,
          [t,JSON.stringify({result:{value:'20.00',unit:tiling.unit_code}}),U.clientA,
            JSON.stringify({result:{value:'22.00',unit:tiling.unit_code}}),foreign,
            JSON.stringify({result:{value:'5',unit:tiling.unit_code}}),U.clientB]);
      }
      await as('clientA', async () => {
        const r = (await estimate('preview', { projectId: P, mode: 'simulation' })).result;
        const line = r.lines.find(l => l.origin === 'validated_takeoff');
        eq(line.quantity.value, '20.00'); eq(line.quantitySource.revision, 1); eq(line.totals.htMinMinor, 500000);
        eq(line.warnings.includes('newer_takeoff_revision_not_validated'), true);
      });
      // Dans une transaction, chaque refus est isolé par un point de sauvegarde.
      const refusedInTx = async input => {
        let err; await db.exec('savepoint t551');
        try { await db.exec(`set role authenticated;select set_config('request.jwt.claim.sub','${U.clientA}',false);`); await estimate('preview', input); } catch (e) { err = e; }
        await db.exec('rollback to savepoint t551'); eq(err?.code, '22023');
      };
      await refusedInTx({ projectId: P, mode: 'simulation', lines: [{ workId: tiling.id, source: { kind: 'takeoff', takeoffId: foreign } }] });
      await refusedInTx({ projectId: P, lines: [{ workId: tiling.id, quantity: { value: '999' }, source: { kind: 'takeoff', takeoffId: t } }] });
    } finally { await db.exec('rollback'); }
  });
}
