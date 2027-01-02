// #850 — Suivi déclaratif des versements : déclaration du Client, confirmation ou désaccord du bénéficiaire, correction
// et annulation tracées, inconnu ≠ zéro, rapprochement devis + avenants − versements confirmés, aucun double comptage.
// PGlite : JWT simulé ; les vrais JWT et la concurrence sont couverts par integration/lot-payments-real.
import { randomUUID } from 'node:crypto';

export async function lotPaymentsCases(db, test, { U, as }) {
  const eq = (a, b, label = '') => { if (a !== b) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const ok = (value, label) => { if (!value) throw Error(label); };
  const rejects = async (fn, code, hint) => { try { await fn(); } catch (e) { eq(e.code, code, `[${e.message}] `); if (hint) eq(e.hint, hint, `[${e.message}] `); return e; } throw Error('Unexpected success'); };
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const cmd = (action, input, key = `pay-${randomUUID()}`) => one('select public.lot_payment_command_v1($1,$2::jsonb,$3)', [action, JSON.stringify(input), key]);
  const read = id => one('select public.lot_payments_snapshot_v1($1)', [id]);
  const budget = id => one('select public.project_budget_v1($1)', [id]);
  const award = (await db.query(`select ai.id, ai.project_id, ai.award_id, ai.bid_item_id, ai.contractor_id, ai.request_id, ai.agreed_millimes::text amount from public.award_items ai
    join public.awards a on a.id=ai.award_id and a.status<>'cancelled' join public.contractor_profiles cp on cp.id=ai.contractor_id
    join public.projects p on p.id=ai.project_id where ai.active and cp.user_id=$1 and p.client_id=$2 order by ai.created_at limit 1`, [U.proA, U.clientA])).rows[0];
  const lotOf = snap => snap.lots.find(l => l.awardItemId === award.id);
  const payOf = (snap, id) => lotOf(snap).payments.find(p => p.id === id);
  const base = { awardItemId: award.id, kind: 'advance', amountMillimes: '2100', paidOn: '2026-01-15', method: 'transfer' };
  const revised = BigInt(await one('select dao_private.lot_money_summary($1)->>\'revisedMillimes\'', [award.id]));
  let advance;

  await test('payments: unknown is never shown as zero; competitor, other Client and anon see nothing', async () => {
    const projectStatus = await as('clientA', () => one('select public.project_payment_status_v1($1)', [award.project_id]));
    eq(projectStatus.automatic, false); eq(projectStatus.status, null); eq(projectStatus.canOpenPayments, true);
    const holderStatus = await as('proA', () => one('select public.project_payment_status_v1($1)', [award.project_id]));
    eq(holderStatus.automatic, false); eq(holderStatus.status, null); eq(holderStatus.canOpenPayments, true);
    const snap = await as('clientA', () => read(award.project_id));
    const lot = lotOf(snap);
    eq(snap.declarativeOnly, true); eq(snap.moneyMoved, false); eq(snap.debtCreated, false);
    eq(lot.summary.history.state, 'unknown'); eq(lot.summary.paidMillimes, null); eq(lot.summary.balanceMillimes, null);
    eq(lot.summary.confirmedMillimes, '0'); eq(lot.viewerRole, 'client'); eq(lot.canDeclare, true);
    const b = await as('clientA', () => budget(award.project_id));
    eq(b.paidMillimes, null); eq(b.balanceMillimes, null);
    for (const who of ['clientB', 'proB']) {
      await as(who, () => rejects(() => read(award.project_id), '42501'));
      await as(who, () => rejects(() => cmd('declare', base), '42501'));
    }
    await as('clientA', () => rejects(() => db.query('select * from public.lot_payments'), '42501'));
    await db.exec('set role anon');
    try { await rejects(() => read(award.project_id), '42501'); await rejects(() => cmd('declare', base), '42501'); } finally { await db.exec('reset role'); }
    const pro = lotOf(await as('proA', () => read(award.project_id)));
    eq(pro.viewerRole, 'contractor'); eq(pro.canDeclare, false);
  });

  await test('payments: two lots for one holder, separate parties and read-only manager', async () => {
    const expected = (await db.query('select ai.id from public.award_items ai join public.contractor_profiles cp on cp.id=ai.contractor_id where ai.project_id=$1 and cp.user_id=$2 and ai.active', [award.project_id, U.general])).rows.map(r => r.id).sort();
    ok(expected.length >= 2, 'two distinct awarded lots for general contractor');
    const holder = await as('general', () => read(award.project_id));
    eq(JSON.stringify(holder.lots.map(l => l.awardItemId).sort()), JSON.stringify(expected));
    ok(holder.lots.every(l => l.viewerRole === 'contractor' && l.summary.agreedMillimes && l.summary.revisedMillimes), 'holder receives only own summaries');
    const client = await as('clientA', () => read(award.project_id));
    ok(client.lots.some(l => l.awardItemId === award.id) && expected.every(id => client.lots.some(l => l.awardItemId === id)), 'client sees own project lots');
    const manager = await as('admin', () => read(award.project_id));
    ok(manager.lots.length >= 3 && manager.lots.every(l => l.viewerRole === 'observer' && !l.canDeclare && !l.canRequest), 'manager read only');
    for (const outsider of ['clientB', 'proB']) await as(outsider, () => rejects(() => read(award.project_id), '42501'));
  });

  await test('payments: strict input, only the Client declares', async () => {
    await as('proA', () => rejects(() => cmd('declare', base), '42501', 'payment_client_only'));
    await as('clientA', async () => {
      for (const bad of [{ amountMillimes: '0' }, { amountMillimes: '-1' }, { amountMillimes: '1.5' }, { amountMillimes: null }, { kind: 'refund' }, { method: null },
        { paidOn: '2026-02-30' }, { paidOn: null }, { paidOn: '1999-12-31' }, { state: 'confirmed' }, { installmentNo: 99 }, { note: 'x'.repeat(501) }, { historyComplete: 'yes' }])
        await rejects(() => cmd('declare', { ...base, ...bad }), '22023');
      await rejects(() => cmd('declare', { ...base, paidOn: '2999-01-01' }), '22023', 'payment_future_date');
      await rejects(() => cmd('declare', { ...base, documentIds: [randomUUID()] }), '42501');
      await rejects(() => cmd('declare', { ...base, awardItemId: randomUUID() }), 'P0002');
      await rejects(() => cmd('pay', { paymentId: randomUUID() }), '22023');
    });
    eq(await one('select count(*)::int from public.lot_payments'), 0);
  });

  await test('payments: a declared advance stays pending, counts once confirmed, and a replay changes nothing', async () => {
    const key = 'pay-replay-850-01';
    const input = { ...base, historyComplete: true };
    const declared = await as('clientA', () => cmd('declare', input, key));
    advance = declared.paymentId;
    const pendingProjectStatus = await as('clientA', () => one('select public.project_payment_status_v1($1)', [award.project_id]));
    eq(pendingProjectStatus.automatic, true); eq(pendingProjectStatus.status, 'unpaid');
    const again = await as('clientA', () => cmd('declare', input, key));
    eq(again.paymentId, advance); eq(again.replayed, true); eq(lotOf(again).payments.length, 1);
    await as('clientA', () => rejects(() => cmd('declare', { ...input, amountMillimes: '1' }, key), '22023'));
    let s = lotOf(again).summary;
    eq(s.pendingMillimes, '2100'); eq(s.confirmedMillimes, '0'); eq(s.history.state, 'stated'); eq(s.paidMillimes, null);
    await as('clientA', () => rejects(() => cmd('confirm', { paymentId: advance }), '42501', 'payment_other_party'));
    const mine = await as('proA', () => read(award.project_id));
    eq(payOf(mine, advance).canConfirm, true); eq(payOf(mine, advance).canWithdraw, false);
    const ck = 'pay-replay-850-02';
    for (let i = 0; i < 2; i++) {
      const c = lotOf(await as('proA', () => cmd('confirm', { paymentId: advance, historyComplete: true }, ck)));
      eq(c.payments[0].state, 'confirmed'); eq(c.summary.history.state, 'complete');
      eq(c.summary.paidMillimes, '2100'); eq(c.summary.advanceMillimes, '2100'); eq(c.summary.settlementMillimes, '0'); eq(c.summary.pendingMillimes, '0');
      eq(c.summary.balanceMillimes, String(revised - 2100n));
    }
    const confirmedProjectStatus = await as('clientA', () => one('select public.project_payment_status_v1($1)', [award.project_id]));
    eq(confirmedProjectStatus.automatic, true);
    eq(confirmedProjectStatus.status, revised <= 2100n ? 'paid' : 'partial');
    const scopedProjectStatus = await as('proA', () => one('select public.project_payment_status_v1($1)', [award.project_id]));
    eq(scopedProjectStatus.automatic, true); eq(scopedProjectStatus.status, null); eq(scopedProjectStatus.canOpenPayments, true);
    await as('proA', () => rejects(() => cmd('confirm', { paymentId: advance }), '23514', 'payment_closed'));
    await as('clientA', () => rejects(() => cmd('withdraw', { paymentId: advance }), '23514', 'payment_closed'));
  });

  await test('payments: dispute, traced correction and withdrawal never change the confirmed total', async () => {
    const beforeProjectStatus = await as('clientA', () => one('select public.project_payment_status_v1($1)', [award.project_id]));
    const d = await as('clientA', () => cmd('declare', { ...base, kind: 'settlement', amountMillimes: '900' }));
    await as('proA', () => rejects(() => cmd('dispute', { paymentId: d.paymentId }), '22023'));
    const x = await as('proA', () => cmd('dispute', { paymentId: d.paymentId, reason: 'Montant reçu différent' }));
    eq(payOf(x, d.paymentId).state, 'disputed'); eq(lotOf(x).summary.disputedMillimes, '900'); eq(lotOf(x).summary.paidMillimes, '2100');
    const disputedProjectStatus = await as('clientA', () => one('select public.project_payment_status_v1($1)', [award.project_id]));
    eq(disputedProjectStatus.automatic, true); eq(disputedProjectStatus.status, beforeProjectStatus.status);
    await as('clientA', () => rejects(() => cmd('correct', { paymentId: d.paymentId, kind: 'settlement', amountMillimes: '800', paidOn: '2026-01-16', method: 'cash' }), '22023'));
    const c = await as('clientA', () => cmd('correct', { paymentId: d.paymentId, kind: 'settlement', amountMillimes: '800', paidOn: '2026-01-16', method: 'cash', reason: 'Erreur de saisie du montant' }));
    eq(payOf(c, d.paymentId).state, 'replaced'); eq(payOf(c, c.paymentId).replacesId, d.paymentId); eq(payOf(c, c.paymentId).state, 'declared');
    eq(lotOf(c).summary.pendingMillimes, '800'); eq(lotOf(c).summary.disputedMillimes, '0');
    await as('proA', () => rejects(() => cmd('confirm', { paymentId: d.paymentId }), '23514', 'payment_closed'));
    const w = await as('clientA', () => cmd('withdraw', { paymentId: c.paymentId }));
    eq(payOf(w, c.paymentId).state, 'withdrawn'); eq(lotOf(w).summary.pendingMillimes, '0'); eq(lotOf(w).summary.balanceMillimes, String(revised - 2100n));
  });

  await test('payments: a confirmed payment is cancelled only by both parties', async () => {
    const d = await as('clientA', () => cmd('declare', { ...base, kind: 'settlement', amountMillimes: '500' }));
    await as('proA', () => cmd('confirm', { paymentId: d.paymentId }));
    const r = await as('proA', () => cmd('cancel_request', { paymentId: d.paymentId, reason: 'Chèque revenu impayé' }));
    eq(payOf(r, d.paymentId).state, 'confirmed'); eq(lotOf(r).summary.paidMillimes, '2600');
    await as('proA', () => rejects(() => cmd('cancel_accept', { paymentId: d.paymentId }), '42501', 'payment_other_party'));
    await as('clientA', () => rejects(() => cmd('cancel_request', { paymentId: d.paymentId, reason: 'Seconde demande' }), '23514', 'payment_closed'));
    const decisions = await as('clientA', () => one('select public.project_decisions_v1($1,200)', [award.project_id]));
    ok(decisions.items.some(i => i.kind === 'payment' && i.mine && i.target === 'payments'), 'cancellation listed for the other party');
    await as('clientA', () => cmd('cancel_refuse', { paymentId: d.paymentId, reason: 'Le chèque a été encaissé' }));
    await as('clientA', () => cmd('cancel_request', { paymentId: d.paymentId, reason: 'Finalement impayé, vérifié' }));
    const done = await as('proA', () => cmd('cancel_accept', { paymentId: d.paymentId }));
    eq(payOf(done, d.paymentId).state, 'cancelled'); eq(lotOf(done).summary.paidMillimes, '2100');
    eq(payOf(done, d.paymentId).history.map(h => h.event).join(','), 'declared,confirmed,cancel_requested,cancel_refused,cancel_requested,cancelled');
  });

  await test('payments: private evidence reaches only the holder of the lot', async () => {
    const doc = await one(`insert into public.documents(project_id,owner_id,object_path,original_name,mime_type,size_bytes,status)
      values($1,$2,$3,'recu.pdf','application/pdf',100,'approved') returning id`, [award.project_id, U.clientA, `project/${award.project_id}/${randomUUID()}`]);
    const seen = who => as(who, () => one('select count(*)::int from public.documents where id=$1', [doc]));
    eq(await seen('proA'), 0, 'before ');
    const s = await as('clientA', () => cmd('attach', { paymentId: advance, documentIds: [doc] }));
    eq(payOf(s, advance).documents[0].name, 'recu.pdf');
    eq(await seen('proA'), 1, 'holder '); eq(await seen('proB'), 0, 'competitor '); eq(await seen('clientB'), 0, 'other client ');
    await as('proA', () => rejects(() => cmd('attach', { paymentId: advance, documentIds: [doc] }), '42501', 'payment_client_only'));
  });

  await test('payments: validated situations value the works without changing what was paid, nor counting twice', async () => {
    const before = lotOf(await as('clientA', () => read(award.project_id))).summary;
    await db.exec('begin');
    try {
      await db.exec('set local session_replication_role = replica');
      const version = await one('select bid_version_id from public.bid_items where id=$1', [award.bid_item_id]);
      const quote = await one(`insert into public.bid_quote_lines(bid_version_id,bid_item_id,position,designation,unit,quantity_milli,unit_price_millimes)
        values($1,$2,199,'Chape','m2',10000,1000) returning id`, [version, award.bid_item_id]);
      const event = randomUUID();
      const line = (qty, extra = {}) => ({ lineId: randomUUID(), awardItemId: award.id, quoteLineId: quote, label: 'Chape', quantityUnit: 'm2', quantityReportedMilli: String(qty), quantityValidatedMilli: String(qty), sourceEventIds: [], ...extra });
      const situation = (from, to, lines, status = 'validated_technical') => db.query(`insert into public.site_work_situations(project_id,contractor_id,created_by,period_start,period_end,status,lines,idempotency_key,command_payload)
        values($1,$2,$3,$4,$5,$6,$7::jsonb,$8,'{}')`, [award.project_id, award.contractor_id, U.proA, from, to, status, JSON.stringify(lines), 'sit-' + randomUUID()]);
      const works = async () => (await one('select dao_private.lot_money_summary($1)', [award.id]));
      await situation('2025-01-01', '2025-01-31', [line(4000, { sourceEventIds: [event] })]);
      let s = await works();
      eq(s.works.valuedMillimes, '4000'); eq(s.paidMillimes, before.paidMillimes); eq(s.balanceMillimes, before.balanceMillimes);
      await situation('2025-02-01', '2025-02-28', [line(4000, { sourceEventIds: [event] })]);
      s = await works(); eq(s.works.valuedMillimes, '4000', 'same intervention twice '); eq(s.works.duplicatedLines, 1);
      await situation('2025-03-01', '2025-03-31', [line(9000), line(500, { quoteLineId: null })]);
      s = await works(); eq(s.works.valuedMillimes, '10000', 'capped to the quote '); eq(s.works.overQuantityLines, 1); eq(s.works.unpricedLines, 1);
      await situation('2025-04-01', '2025-04-30', [line(1000)], 'submitted');
      eq((await works()).works.situations, 3); eq((await works()).balanceMillimes, before.balanceMillimes);
    } finally { await db.exec('rollback'); }
  });

  await test('payments: budget reconciles, report link and award stay untouched, history is append-only', async () => {
    const b = await as('clientA', () => budget(award.project_id));
    const lot = b.lots.find(l => l.awarded?.awardItemId === award.id);
    eq(lot.payments.paidMillimes, '2100'); eq(lot.payments.revisedMillimes, lot.awarded.revisedMillimes);
    eq(b.payments.confirmedMillimes, '2100');
    eq(b.paidMillimes, b.payments.lots === b.payments.completeLots ? '2100' : null);
    eq(b.revisedAwardedMillimes, String(BigInt(b.awarded.amountMillimes) + BigInt(b.acceptedChanges.netMillimes)));
    await as('proA', () => rejects(() => budget(award.project_id), '42501'));
    eq(await one('select agreed_millimes::text from public.award_items where id=$1', [award.id]), award.amount);
    await rejects(() => db.query('update public.lot_payments set amount_millimes=1 where id=$1', [advance]), '23514');
    await rejects(() => db.query('delete from public.lot_payment_events where payment_id=$1', [advance]), '23514');
    const kinds = (await db.query(`select kind, count(*)::int n from public.notifications where kind like 'payment_%' group by kind order by kind`)).rows;
    eq(kinds.map(k => k.kind).join(','), 'payment_answered,payment_to_answer');
  });

  await test('payments: project status reflects confirmed amounts and hides the global total from a holder', async () => {
    await db.exec('begin');
    try {
      const before = await as('clientA', () => one('select public.project_payment_status_v1($1)', [award.project_id]));
      eq(before.automatic, true); eq(before.status, 'partial');

      // The global status covers every active awarded lot in the project. Settle
      // each remaining synthetic lot so this test reaches the true project-level
      // paid state instead of mistaking one lot's balance for the whole project.
      const activeItems = (await db.query(`select ai.id, cp.user_id
        from public.award_items ai
        join public.contractor_profiles cp on cp.id = ai.contractor_id
        where ai.project_id = $1 and ai.active and dao_private.lot_award_active(ai.id)
        order by ai.created_at, ai.id`, [award.project_id])).rows;
      const actors = new Map([['proA', U.proA], ['proB', U.proB], ['general', U.general]]);
      for (const item of activeItems) {
        const snapshot = await as('clientA', () => read(award.project_id));
        const summary = snapshot.lots.find(lot => lot.awardItemId === item.id)?.summary;
        if (!summary) throw Error('Synthetic active award missing from client payment snapshot');
        const total = BigInt(summary.revisedMillimes);
        const confirmed = BigInt(summary.confirmedMillimes);
        const remaining = total - confirmed;
        if (remaining <= 0n) continue;
        if (BigInt(summary.pendingMillimes) !== 0n || BigInt(summary.disputedMillimes) !== 0n)
          throw Error('Synthetic project fixture has an unresolved payment on an active lot');
        const holder = [...actors].find(([, userId]) => userId === item.user_id)?.[0];
        if (!holder) throw Error('Synthetic project fixture has an unknown active lot holder');
        const payment = await as('clientA', () => cmd('declare', {
          ...base, awardItemId: item.id, kind: 'settlement', amountMillimes: String(remaining),
        }));
        await as(holder, () => cmd('confirm', { paymentId: payment.paymentId }));
      }

      const settled = await as('clientA', () => one('select public.project_payment_status_v1($1)', [award.project_id]));
      eq(settled.automatic, true); eq(settled.status, 'paid'); eq(settled.canOpenPayments, true);
      const holder = await as('proA', () => one('select public.project_payment_status_v1($1)', [award.project_id]));
      eq(holder.automatic, true); eq(holder.status, null); eq(holder.canOpenPayments, true);
    } finally {
      await db.exec('rollback');
    }
  });
}
