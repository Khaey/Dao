// #619 C8 — lien partageable du rapport de situation : création par le Client propriétaire, lecture par jeton sans compte,
// champs limités (ni estimation privée, ni titulaires, ni commentaires), expiration, révocation, droits A/B.
export async function projectReportShareCases(db, test, { U, as }) {
  const eq = (a, b, label = '') => { if (a !== b) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const code = async fn => { try { await fn(); } catch (e) { return e.code; } return 'OK'; };
  const project = (await db.query(`select ai.project_id from public.award_items ai join public.awards a on a.id=ai.award_id and a.status<>'cancelled'
    join public.contractor_profiles cp on cp.id=ai.contractor_id join public.projects p on p.id=ai.project_id where ai.active and cp.user_id=$1 and p.client_id=$2 limit 1`, [U.proA, U.clientA])).rows[0].project_id;
  const cmd = input => db.query('select public.project_report_share_command_v1($1::jsonb) r', [JSON.stringify(input)]).then(r => r.rows[0].r);
  const byToken = async token => { await db.exec('set role anon'); try { return (await db.query('select public.project_report_by_token_v1($1) r', [token])).rows[0].r; } finally { await db.exec('reset role'); } };
  await test('report share: owner creates a link, anonymous reads a limited snapshot, identity context restored', async () => {
    const created = await as('clientA', () => cmd({ action: 'create', projectId: project }));
    if (!/^[a-f0-9]{64}$/.test(created.token)) throw Error('token expected');
    eq(created.shares.length, 1);
    const stored = (await db.query('select token_hash from public.project_report_shares where project_id=$1', [project])).rows[0].token_hash;
    if (stored === created.token) throw Error('token must be stored hashed');
    const r = await byToken(created.token);
    eq(r.nonContractual, true); eq(typeof r.title, 'string'); eq(r.currency, 'TND');
    if (!Array.isArray(r.lots) || !Array.isArray(r.delays)) throw Error('lots and delays arrays');
    if (r.lots.length < 1) throw Error('awarded lot present');
    for (const key of ['planned', 'situations']) if (key in r) throw Error('private key leaked: ' + key);
    for (const lot of r.lots) for (const key of Object.keys(lot)) if (!['title', 'awardedMillimes', 'revisedMillimes'].includes(key)) throw Error('unexpected lot key ' + key);
    await db.exec("select set_config('request.jwt.claim.sub','',false)");
    await byToken(created.token);
    eq((await db.query("select coalesce(current_setting('request.jwt.claim.sub', true), '') s")).rows[0].s, '', 'identity restored ');
    eq(await byToken('0'.repeat(64)), null); eq(await byToken('nope'), null);
    // Révocation : le lien cesse de fonctionner ; l'historique reste.
    const list = await as('clientA', () => cmd({ action: 'revoke', shareId: created.shares[0].id }));
    eq(list.shares[0].active, false); eq(await byToken(created.token), null);
    eq((await db.query('select count(*)::int n from public.project_report_shares where project_id=$1', [project])).rows[0].n, 1);
  });
  await test('report share: others refused, expiry honoured, limits and append-only enforced', async () => {
    for (const who of ['clientB', 'proA', 'proB']) eq(await as(who, () => code(() => cmd({ action: 'create', projectId: project }))), '42501', who + ' ');
    await db.exec('set role anon');
    try { eq(await code(() => cmd({ action: 'create', projectId: project })), '42501'); } finally { await db.exec('reset role'); }
    const t = await as('clientA', () => cmd({ action: 'create', projectId: project, days: 1 }));
    await db.query("update public.project_report_shares set revoked_at=revoked_at where false");
    eq(await as('clientA', () => code(() => cmd({ action: 'create', projectId: project, days: 31 }))), '22023');
    // Expiration simulée : l'horloge est reculée en base par un rôle de service, jamais par un utilisateur.
    await db.exec("alter table public.project_report_shares disable trigger project_report_shares_guard");
    await db.query("update public.project_report_shares set created_at=now()-interval '3 days', expires_at=now()-interval '1 day' where token_hash=encode(sha256(convert_to($1,'UTF8')),'hex')", [t.token]);
    await db.exec("alter table public.project_report_shares enable trigger project_report_shares_guard");
    eq(await byToken(t.token), null);
    for (let i = 0; i < 5; i++) await as('clientA', () => cmd({ action: 'create', projectId: project }));
    eq(await as('clientA', () => code(() => cmd({ action: 'create', projectId: project }))), '23514');
    eq(await code(() => db.query('delete from public.project_report_shares')), '42501');
    eq(await code(() => db.query("update public.project_report_shares set expires_at=expires_at+interval '1 day'")), '42501');
    await db.exec('set role authenticated');
    try { eq(await code(() => db.query('select * from public.project_report_shares')), '42501'); } finally { await db.exec('reset role'); }
  });
}
