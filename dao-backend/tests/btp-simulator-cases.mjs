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
    eq(list.rates.length, 24);
    eq(list.rates.every(r => r.status === 'pending' && r.sourceLocator.length > 10 && r.min > 0 && r.max >= r.min), true);
    eq(list.sources.filter(s => s.uri?.startsWith('https://')).length, 7);
    const pub = await asAnon(catalog);
    eq(pub.rates.length, 0);
    eq(pub.sources.length, 0);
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

  await test('simulator: unqualified legacy costs remain private after verification; durations remain public', async () => {
    await as('admin', () => rejects(() => admin('verify', { rateId: rate.id, expectedRevision: 2 }), '40001'));
    await as('admin', () => admin('verify', { rateId: rate.id, expectedRevision: 1, note: 'Vérifié sur la source' }));
    let pub = await asAnon(catalog);
    eq(pub.rates.length, 0);
    eq(pub.sources.length, 0);
    eq(JSON.stringify(pub).includes('created_by'), false);
    const source = (await as('admin', () => admin('list'))).sources.find(s => s.code === 'protunisie-construction-2026');
    await as('admin', () => admin('record', { rateId: rate.id, expectedRevision: 1, min: 1250000, max: 1550000, sourceId: source.id, sourceLocator: 'Nouvelle lecture du tableau' }));
    pub = await asAnon(catalog);
    eq(pub.rates.length, 0);
    await as('admin', () => admin('verify', { rateId: rate.id, expectedRevision: 2 }));
    pub = await asAnon(catalog);
    eq(pub.rates.length, 0);
    const duration = (await as('admin', () => admin('list'))).rates.find(r => r.code === 'duration.construction.structure');
    await as('admin', () => admin('verify', { rateId: duration.id, expectedRevision: 1, note: 'Règle de durée confirmée' }));
    pub = await asAnon(catalog);
    eq(pub.rates.length, 1); eq(pub.rates[0].code, duration.code);
    eq(pub.sources.length, 1); eq(pub.sources[0].code, 'tunisiapromo-construire-2026');
    const listed = (await as('admin', () => admin('list'))).rates.find(r => r.id === rate.id);
    eq(listed.events.map(e => e.type).join(','), 'imported,verified,revised,verified');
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
