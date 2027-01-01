// #601 — barème du simulateur public, façade anon et demandes de rapport (PGlite, JWT simulé par claim SQL).
export async function btpSimulatorCases(db, test, { as }) {
  const eq = (a, b) => { if (a !== b) throw Error(`Expected ${b}, received ${a}`); };
  const rejects = async (fn, code) => { try { await fn(); } catch (e) { eq(e.code, code); return; } throw Error('Unexpected success'); };
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const admin = (action, input = {}) => one('select public.btp_sim_admin_v1($1,$2::jsonb)', [action, JSON.stringify(input)]);
  const asAnon = async fn => { await db.exec('set role anon'); try { return await fn(); } finally { await db.exec('reset role'); } };
  const asService = async fn => { await db.exec('set role service_role'); try { return await fn(); } finally { await db.exec('reset role'); } };
  const catalog = () => one('select public.btp_sim_catalog_v1()');
  const request = (email, extra = {}) => one('select public.simulator_report_request_v1($1::jsonb)', [JSON.stringify({ firstName: 'Sami', lastName: 'Test', phone: '+216 98 123 456', email,
    consentVersion: 'simulateur-2026-12-09', consentedAt: new Date().toISOString(), answers: { kind: 'construction' }, report: { title: 'x' }, reportSha256: 'a'.repeat(64), catalogVersion: 'TN', ...extra })]);
  let rate;

  await test('simulator: imported barème is pending, cited and never served to the public', async () => {
    const list = await as('admin', () => admin('list'));
    const legacy = list.rates.filter(r => r.projectKind === 'construction' || r.projectKind === 'renovation');
    eq(legacy.length, 24);
    eq(legacy.every(r => r.status === 'pending' && r.sourceLocator.length > 10 && r.min > 0 && r.max >= r.min), true);
    eq(list.sources.filter(s => s.uri?.startsWith('https://')).length, 7);
    const pub = await asAnon(catalog);
    // Seules les valeurs factices des types « bâtiment » et « autre construction » sont publiées (21/12/2026).
    eq(pub.rates.filter(r => r.projectKind === 'construction' || r.projectKind === 'renovation').length, 0);
    eq(pub.rates.every(r => r.sourceCode === 'valeur-factice-dao'), true);
    eq(pub.rates.filter(r => r.measure === 'cost').length, 30);
    eq(pub.rates.filter(r => r.measure === 'duration').length, 8);
    const fences = pub.rates.filter(r => r.scope.startsWith('fence_') && r.measure === 'cost');
    eq(fences.length, 9);
    const decorative = fences.find(r => r.scope === 'fence_stone' && r.variant === 'medium');
    eq(decorative.basis, 'unit');
    eq(150 * decorative.min / 1000, 56250);
    eq(150 * decorative.max / 1000, 75750);
    for (const [scope, variant, low, high] of [
      ['hangar','metal',375,525], ['pool','concrete',1525,2050],
      ['extension','standard',1075,1450], ['extension','confort',1300,1750], ['extension','premium',1725,2325]
    ]) {
      const row = pub.rates.find(r => r.measure === 'cost' && r.scope === scope && r.variant === variant);
      eq(row.basis, 'm2');
      eq(row.min, low * 1000);
      eq(row.max, high * 1000);
    }
    eq(pub.sources.length, 1);
    // #836 : dix repères maison et rénovation calculés par D.A.O., aucun montant repris d'un guide commercial.
    eq(pub.guides.length, 10);
    eq(pub.guides.every(g => g.source.code === 'estimation-dao' && g.source.kind === 'dao_rule' && g.source.uri === 'https://dao.tn/simulateur' && g.min > 0 && g.max > g.min), true);
    eq(JSON.stringify(pub).includes('medina') || JSON.stringify(pub).includes('protunisie') || JSON.stringify(pub).includes('limmobilier'), false);
    rate = list.rates.find(r => r.code === 'cost.construction.house.confort');
    eq(rate.min, 1200000);
  });

  await test('simulator: anon and non-admin cannot read tables, administer or write report requests', async () => {
    await asAnon(() => rejects(() => db.query('select * from public.btp_sim_rates'), '42501'));
    await asAnon(() => rejects(() => db.query('select * from dao_private.simulator_report_requests'), '42501'));
    await asAnon(() => rejects(() => request('anon@example.invalid'), '42501'));
    await asAnon(() => rejects(() => admin('list'), '42501'));
    await as('clientA', () => rejects(() => admin('list'), '42501'));
    await as('clientA', () => rejects(() => admin('verify', { rateId: rate.id, expectedRevision: 1 }), '42501'));
    await as('clientA', () => rejects(() => request('client@example.invalid'), '42501'));
  });

  await test('#629 T10: legacy cost writes and verification refuse, while duration and historical retirement work', async () => {
    await as('admin', () => rejects(() => admin('verify', { rateId: rate.id, expectedRevision: 1 }), '22023'));
    await as('admin', () => rejects(() => admin('record', { measure: 'cost' }), '22023'));
    const source = (await as('admin', () => admin('list'))).sources.find(s => s.code === 'protunisie-construction-2026');
    await as('admin', () => rejects(() => admin('record', {
      rateId: rate.id, expectedRevision: 1, min: 1250000, max: 1550000,
      sourceId: source.id, sourceLocator: 'Nouvelle lecture du tableau',
    }), '22023'));
    const legacyOnly = c => c.rates.filter(r => r.projectKind === 'construction' || r.projectKind === 'renovation');
    let pub = await asAnon(catalog);
    eq(legacyOnly(pub).length, 0);
    eq(pub.sources.filter(x => x.code !== 'valeur-factice-dao').length, 0);
    eq(JSON.stringify(pub).includes('created_by'), false);
    await as('admin', () => admin('retire', { rateId: rate.id, expectedRevision: 1, note: 'Ancien coût remplacé par le registre canonique' }));
    const duration = (await as('admin', () => admin('list'))).rates.find(r => r.code === 'duration.construction.structure');
    await as('admin', () => admin('verify', { rateId: duration.id, expectedRevision: 1, note: 'Règle de durée confirmée' }));
    pub = await asAnon(catalog);
    eq(legacyOnly(pub).length, 1); eq(legacyOnly(pub)[0].code, duration.code);
    eq(pub.sources.filter(x => x.code !== 'valeur-factice-dao').length, 1);
    eq(pub.sources.find(x => x.code !== 'valeur-factice-dao').code, 'tunisiapromo-construire-2026');
    const listed = (await as('admin', () => admin('list'))).rates.find(r => r.id === rate.id);
    eq(listed.events.map(e => e.type).join(','), 'imported,retired');
  });

  await test('simulator 4 types: demo values are replaced by a sourced revision, which must be verified again; house costs stay refused', async () => {
    const list = await as('admin', () => admin('list'));
    const demo = list.rates.find(r => r.code === 'cost.building.housing.confort.factice');
    eq(demo.status, 'pending'); eq(demo.sourceCode, 'valeur-factice-dao'); eq(list.rates.filter(r => r.status === 'pending' && r.sourceCode === 'valeur-factice-dao' && r.measure === 'cost').length, 30); eq(list.rates.filter(r => r.status === 'pending' && r.sourceCode === 'valeur-factice-dao' && r.measure === 'duration').length, 8); // #1098 : « à vérifier », toujours servi au public
    const source = list.sources.find(s => s.code === 'protunisie-construction-2026');
    const revised = await as('admin', () => admin('record', { rateId: demo.id, expectedRevision: 2, min: 1150000, max: 1650000, sourceId: source.id, sourceLocator: 'Tableau 3, immeubles R+3', note: 'Valeur sourcée' }));
    eq(revised.rate.status, 'pending');
    let pub = await asAnon(catalog);
    eq(pub.rates.some(r => r.code === demo.code), false); // une révision non vérifiée n'est jamais servie
    await as('admin', () => admin('verify', { rateId: demo.id, expectedRevision: 3 }));
    pub = await asAnon(catalog);
    const served = pub.rates.find(r => r.code === demo.code);
    eq(served.sourceCode, 'protunisie-construction-2026'); eq(served.min, 1150000);
    // un coût de maison ou de rénovation reste refusé par le rédacteur historique
    await as('admin', () => rejects(() => admin('record', { measure: 'cost', projectKind: 'construction', scope: 'house', basis: 'm2', label: 'x', code: 'cost.construction.house.x', min: 1, max: 2, sourceId: source.id, sourceLocator: 'x x' }), '22023'));
    // un nouveau coût « autre construction » s'enregistre à vérifier
    const created = await as('admin', () => admin('record', { measure: 'cost', projectKind: 'other', scope: 'pool', variant: 'shell', basis: 'm2', label: 'Piscine coque, essai', code: 'cost.other.pool.shell.essai', min: 1, max: 2, sourceId: source.id, sourceLocator: 'Essai de test' }));
    eq(created.rate.status, 'pending');
  });

  await test('simulator: reject needs a reason; history and sources are append-only; no delete', async () => {
    const other = (await as('admin', () => admin('list'))).rates.find(r => r.code === 'cost.renovation.kitchen');
    await as('admin', () => rejects(() => admin('reject', { rateId: other.id, expectedRevision: 1 }), '22023'));
    await as('admin', () => admin('reject', { rateId: other.id, expectedRevision: 1, note: 'Source jugée insuffisante' }));
    await rejects(() => db.query('update public.btp_sim_rate_revisions set value_min=1'), '23514');
    await rejects(() => db.query('delete from public.btp_sim_sources'), '23514');
    await rejects(() => db.query('delete from public.btp_sim_rates'), '23514');
  });

  await test('simulator: report requests are server-only, referenced and rate limited per e-mail', async () => {
    const first = await asService(() => request('limite@example.invalid'));
    eq(/^SIM-\d{6}-[A-Z0-9]{5}$/.test(first.reference), true);
    await asService(() => request('LIMITE@example.invalid'));
    await asService(() => request('limite@example.invalid'));
    await asService(() => rejects(() => request('limite@example.invalid'), 'P0001'));
    await asService(() => rejects(() => request('bad', {}), '23514'));
    await asService(() => rejects(() => request('ok@example.invalid', { injected: true }), '22023'));
    await asService(() => one('select public.simulator_report_mark_v1($1,$2,null)', [first.id, 'sent']));
    eq(await one('select status from dao_private.simulator_report_requests where id=$1', [first.id]), 'sent');
  });

  await test('simulator: only the confirmed owner of the e-mail resumes a simulation on another device', async () => {
    const mail = await one("select email from auth.users where id=(select user_id from public.profiles where display_name='clientB')");
    const own = await asService(() => request(mail, { answers: { kind: 'renovation', rooms: ['kitchen'] },
      report: { title: 'Archived report', lots: [{ works: [{ id: 'btp-work-test', selected: true },
        { id: 'excluded-work', selected: false }] }] } }));
    const stranger = await asService(() => request('quelquun@example.invalid'));
    await as('clientA', () => rejects(() => one('select public.simulator_report_answers_v1($1)', [own.reference]), 'P0002'));
    await as('clientB', () => rejects(() => one('select public.simulator_report_answers_v1($1)', [stranger.reference]), 'P0002'));
    const answers = await as('clientB', () => one('select public.simulator_report_answers_v1($1)', [own.reference.toLowerCase()]));
    eq(answers.kind, 'renovation');
    eq(await one('select claimed_by is not null from dao_private.simulator_report_requests where reference=$1', [own.reference]), true);
    const provenance = await as('clientB', () =>
      one('select public.simulator_report_context_v1($1)', [own.reference]));
    eq(provenance.reportSha256, 'a'.repeat(64));
    eq(provenance.catalogVersion, 'TN');
    eq(JSON.stringify(provenance.selectedWorkIds), JSON.stringify(['btp-work-test']));
    await as('clientA', () => rejects(() =>
      one('select public.simulator_report_context_v1($1)', [own.reference]), 'P0002'));
    await asAnon(() => rejects(() =>
      one('select public.simulator_report_context_v1($1)', [own.reference]), '42501'));
    await asAnon(() => rejects(() => one('select public.simulator_report_answers_v1($1)', [own.reference]), '42501'));
  });
}
