// #619 C7 — Incidence prix des modifications de périmètre : montant proposé et montant accepté distincts,
// plus-value ou moins-value, décision séparée du périmètre, historique append-only, aucun effet sur l'attribution.
// PGlite : JWT simulé par claim SQL ; la pile Supabase jetable couvre les vrais JWT (integration/lot-scope-price-real).
import { randomUUID } from 'node:crypto';

export async function lotScopePriceCases(db, test, { U, as }) {
  const eq = (a, b, label = '') => { if (a !== b) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const ok = (value, label) => { if (!value) throw Error(label); };
  const rejects = async (fn, code) => { try { await fn(); } catch (e) { if (code) eq(e.code, code, `[${e.message}] `); return e; } throw Error('Unexpected success'); };
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const snapshot = projectId => one('select public.lot_scope_changes_snapshot_v1($1)', [projectId]);
  const scope = (action, input, key = `sc-${randomUUID()}`) => one('select public.lot_scope_change_command_v1($1,$2::jsonb,$3)', [action, JSON.stringify(input), key]);
  const price = (action, input, key = `pr-${randomUUID()}`) => one('select public.lot_scope_change_price_command_v1($1,$2::jsonb,$3)', [action, JSON.stringify(input), key]);
  const award = (await db.query(`select ai.id, ai.project_id, ai.request_id from public.award_items ai
    join public.awards a on a.id=ai.award_id and a.status<>'cancelled' join public.contractor_profiles cp on cp.id=ai.contractor_id
    join public.projects p on p.id=ai.project_id where ai.active and cp.user_id=$1 and p.client_id=$2 order by ai.created_at limit 1`, [U.proA, U.clientA])).rows[0];
  const changeOf = (snap, id) => snap.lots.flatMap(l => l.changes).find(c => c.id === id);
  let baseline, accepted, pendingScope;

  await test('scope price: existing read gains an additive price block; competitor and other Client see nothing', async () => {
    ok(award, 'fixture: active award of proA on a Client A project');
    baseline = (await db.query(`select ai.agreed_millimes::text a, (select count(*) from public.contract_amendments)::int n,
      (select count(*) from public.contract_versions)::int v from public.award_items ai where ai.id=$1`, [award.id])).rows[0];
    const snap = await as('clientA', () => snapshot(award.project_id));
    accepted = snap.lots.flatMap(l => l.changes).find(c => c.state === 'accepted');
    ok(accepted, 'fixture: an accepted scope change (#587 cases)');
    eq(accepted.priceEffect, 'none'); eq(accepted.price.state, 'none'); eq(accepted.price.canPropose, true); eq(accepted.price.history.length, 0);
    const rejected = snap.lots.flatMap(l => l.changes).find(c => c.state === 'rejected');
    if (rejected) eq(rejected.price.canPropose, false);
    await as('proB', () => rejects(() => price('price_propose', { changeId: accepted.id, effect: 'plus_value', amountMillimes: '1000' }), '42501'));
    await as('clientB', () => rejects(() => price('price_propose', { changeId: accepted.id, effect: 'plus_value', amountMillimes: '1000' }), '42501'));
    await as('admin', async () => {
      const s = await snapshot(award.project_id); eq(changeOf(s, accepted.id).price.canPropose, false);
      await rejects(() => price('price_propose', { changeId: accepted.id, effect: 'plus_value', amountMillimes: '1000' }), '42501');
    });
    await as('clientA', () => rejects(() => db.query('select * from public.lot_scope_change_price_events'), '42501'));
    await db.exec('set role anon');
    try { await rejects(() => price('price_propose', { changeId: accepted.id, effect: 'plus_value', amountMillimes: '1000' }), '42501'); } finally { await db.exec('reset role'); }
  });

  await test('scope price: strict amounts in whole millimes, nature required, unknown fields refused', () => as('proA', async () => {
    for (const bad of [
      { changeId: accepted.id, effect: 'plus_value', amountMillimes: '0' },
      { changeId: accepted.id, effect: 'plus_value', amountMillimes: '-5' },
      { changeId: accepted.id, effect: 'plus_value', amountMillimes: '12.5' },
      { changeId: accepted.id, effect: 'plus_value', amountMillimes: 1.5 },
      { changeId: accepted.id, effect: 'plus_value', amountMillimes: '1000000000000000' },
      { changeId: accepted.id, effect: 'bonus', amountMillimes: '1000' },
      { changeId: accepted.id, amountMillimes: '1000' },
      { changeId: accepted.id, effect: 'plus_value' },
      { changeId: accepted.id, effect: 'plus_value', amountMillimes: '1000', agreedMillimes: '1' },
      { changeId: accepted.id, effect: 'plus_value', amountMillimes: '1000', reason: 'x' },
      { changeId: 'not-a-uuid', effect: 'plus_value', amountMillimes: '1000' },
    ]) await rejects(() => price('price_propose', bad), '22023');
    await rejects(() => price('price_propose', { changeId: randomUUID(), effect: 'plus_value', amountMillimes: '1000' }), 'P0002');
  }));

  let proposal;
  await test('scope price: Artisan proposes, Client counter-proposes, Artisan accepts; proposed and accepted stay distinct', async () => {
    const key = 'pr-replay-c7-0001';
    const input = { changeId: accepted.id, effect: 'plus_value', amountMillimes: '3230000', reason: 'Terrasse supplémentaire, fourniture comprise' };
    const first = await as('proA', () => price('price_propose', input, key));
    const again = await as('proA', () => price('price_propose', input, key));
    eq(first.priceEventId, again.priceEventId);
    await as('proA', () => rejects(() => price('price_propose', { ...input, amountMillimes: '1' }, key), '22023'));
    const p = changeOf(first, accepted.id).price;
    eq(p.state, 'pending'); eq(p.pending.amountMillimes, '3230000'); eq(p.pending.effect, 'plus_value'); eq(p.pending.canWithdraw, true); eq(p.pending.canDecide, false);
    eq(p.canPropose, false); eq(p.acceptedMillimes, null);
    proposal = p.pending.id;
    const twice = await as('proA', () => rejects(() => price('price_propose', { changeId: accepted.id, effect: 'plus_value', amountMillimes: '1000' }), '23514'));
    eq(twice.hint, 'scope_price_pending');
    const own = await as('proA', () => rejects(() => price('price_accept', { changeId: accepted.id, priceId: proposal }), '42501'));
    eq(own.hint, 'scope_price_other_party');
    await as('admin', () => rejects(() => price('price_accept', { changeId: accepted.id, priceId: proposal }), '42501'));
    await as('clientA', () => rejects(() => price('price_accept', { changeId: accepted.id, priceId: proposal, amountMillimes: '1' }), '22023'));
    await as('clientA', () => rejects(() => price('price_counter', { changeId: accepted.id, priceId: proposal, effect: 'plus_value', amountMillimes: '2800000' }), '22023'));
    const counter = await as('clientA', () => price('price_counter', { changeId: accepted.id, priceId: proposal, effect: 'plus_value', amountMillimes: '2800000', reason: 'Fourniture déjà achetée par le Client' }));
    const c = changeOf(counter, accepted.id).price;
    eq(c.state, 'pending'); eq(c.pending.proposerRole, 'client'); eq(c.pending.amountMillimes, '2800000');
    await as('clientA', () => rejects(() => price('price_accept', { changeId: accepted.id, priceId: proposal }), '23514'));
    const done = await as('proA', () => price('price_accept', { changeId: accepted.id, priceId: c.pending.id }));
    const d = changeOf(done, accepted.id).price;
    eq(d.state, 'accepted'); eq(d.acceptedMillimes, '2800000'); eq(d.acceptedEffect, 'plus_value'); eq(d.signedAcceptedMillimes, '2800000');
    eq(d.acceptedRole, 'contractor'); eq(d.counted, true); eq(d.canPropose, false); eq(d.pending, null);
    eq(d.history.map(h => h.event).join(','), 'proposed,rejected,proposed,accepted');
    eq(d.history[0].amountMillimes, '3230000');
    const closed = await as('clientA', () => rejects(() => price('price_propose', { changeId: accepted.id, effect: 'moins_value', amountMillimes: '1000' }), '23514'));
    eq(closed.hint, 'scope_price_accepted');
  });

  await test('scope price: price is decided separately from a pending scope; withdrawal and rejection are traced', async () => {
    const proposed = await as('clientA', () => scope('propose', { awardItemId: award.id, reason: 'Supprimer un ouvrage non nécessaire', items: [{ label: 'Reprise de seuil' }] }));
    pendingScope = proposed.changeId;
    const p1 = await as('clientA', () => price('price_propose', { changeId: pendingScope, effect: 'moins_value', amountMillimes: '450000' }));
    const id1 = changeOf(p1, pendingScope).price.pending.id;
    await as('proA', () => rejects(() => price('price_withdraw', { changeId: pendingScope, priceId: id1 }), '42501'));
    await as('clientA', () => price('price_withdraw', { changeId: pendingScope, priceId: id1 }));
    const p2 = await as('clientA', () => price('price_propose', { changeId: pendingScope, effect: 'moins_value', amountMillimes: '500000' }));
    const id2 = changeOf(p2, pendingScope).price.pending.id;
    await as('proA', () => rejects(() => price('price_reject', { changeId: pendingScope, priceId: id2 }), '22023'));
    await as('proA', () => price('price_reject', { changeId: pendingScope, priceId: id2, reason: 'Montant trop élevé pour ce retrait' }));
    const p3 = await as('clientA', () => price('price_propose', { changeId: pendingScope, effect: 'moins_value', amountMillimes: '300000' }));
    const id3 = changeOf(p3, pendingScope).price.pending.id;
    const acc = await as('proA', () => price('price_accept', { changeId: pendingScope, priceId: id3 }));
    const c = changeOf(acc, pendingScope);
    eq(c.state, 'pending'); eq(c.price.state, 'accepted'); eq(c.price.signedAcceptedMillimes, '-300000');
    eq(c.price.counted, false, 'scope still pending: not counted ');
    // Le périmètre refusé ensuite : le prix accepté reste tracé mais ne compte pas.
    const rej = await as('proA', () => scope('reject', { changeId: pendingScope, reason: 'Ouvrage finalement nécessaire' }));
    const r = changeOf(rej, pendingScope);
    eq(r.state, 'rejected'); eq(r.price.state, 'accepted'); eq(r.price.counted, false);
    eq(r.price.history.map(h => h.event).join(','), 'proposed,withdrawn,proposed,rejected,proposed,accepted');
  });

  await test('scope price: history is append-only and the award, contract and amount never change', async () => {
    await db.exec('reset role');
    await rejects(() => db.query("update public.lot_scope_change_price_events set amount_millimes=1 where scope_change_id=$1", [accepted.id]), '23514');
    await rejects(() => db.query('delete from public.lot_scope_change_price_events where scope_change_id=$1', [accepted.id]), '23514');
    await rejects(() => db.query(`insert into public.lot_scope_change_price_events(scope_change_id, project_id, actor_id, actor_role, event_type, effect, amount_millimes, price_proposal_id)
      select scope_change_id, project_id, actor_id, actor_role, 'accepted', effect, amount_millimes, id from public.lot_scope_change_price_events where scope_change_id=$1 and event_type='proposed' limit 1`, [accepted.id]), '23505');
    const now = (await db.query(`select ai.agreed_millimes::text a, ai.active, (select count(*) from public.contract_amendments)::int n,
      (select count(*) from public.contract_versions)::int v, (select price_effect from public.lot_scope_changes where id=$2) pe
      from public.award_items ai where ai.id=$1`, [award.id, accepted.id])).rows[0];
    eq(now.active, true); eq(now.a, baseline.a); eq(now.n, baseline.n); eq(now.v, baseline.v); eq(now.pe, 'none');
  });
}
