// #619 C6 — budget consolidé : lecture agrégée réservée au Client propriétaire et au gestionnaire ; les modifications
// nettes acceptées (C7) comptent seulement si périmètre ET prix sont acceptés ; aucun effet sur l'attribution.
export async function projectBudgetCases(db, test, { U, as }) {
  const eq = (a, b, label = '') => { if (a !== b) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const code = async fn => { try { await fn(); } catch (e) { return e.code; } return 'OK'; };
  const award = (await db.query(`select ai.id, ai.project_id, ai.agreed_millimes::text amount from public.award_items ai
    join public.awards a on a.id=ai.award_id and a.status<>'cancelled' join public.contractor_profiles cp on cp.id=ai.contractor_id
    join public.projects p on p.id=ai.project_id where ai.active and cp.user_id=$1 and p.client_id=$2 order by ai.created_at limit 1`, [U.proA, U.clientA])).rows[0];
  const read = id => db.query('select public.project_budget_v1($1) b', [id]).then(r => r.rows[0].b);
  await test('project budget: Client owner reads planned/awarded/net changes; others refused', async () => {
    const b = await as('clientA', () => read(award.project_id));
    eq(b.nonContractual, true); eq(b.currency, 'TND'); eq(b.situations.quantityOnly, true);
    const lot = b.lots.find(l => l.awarded?.awardItemId === award.id);
    if (!lot) throw Error('awarded lot present');
    eq(lot.awarded.amountMillimes, award.amount);
    // C7 : un prix accepté sur périmètre accepté (+2 800 TND), un prix accepté sur périmètre refusé (non compté).
    eq(lot.awarded.netChangesMillimes, '2800000'); eq(lot.awarded.acceptedPriceChanges, 1);
    eq(lot.awarded.revisedMillimes, String(BigInt(award.amount) + 2800000n));
    eq(b.acceptedChanges.netMillimes, '2800000'); eq(b.acceptedChanges.plusMillimes, '2800000'); eq(b.acceptedChanges.minusMillimes, '0');
    eq(typeof b.planned.available, 'boolean');
    eq(b.awarded.amountMillimes, (await db.query('select coalesce(sum(agreed_millimes),0)::text s from public.award_items where project_id=$1 and active', [award.project_id])).rows[0].s);
    for (const who of ['clientB', 'proA', 'proB']) eq(await as(who, () => code(() => read(award.project_id))), '42501', who + ' ');
    await db.exec('set role anon');
    try { eq(await code(() => read(award.project_id)), '42501'); } finally { await db.exec('reset role'); }
    eq((await db.query('select agreed_millimes::text a from public.award_items where id=$1', [award.id])).rows[0].a, award.amount);
  });
}
