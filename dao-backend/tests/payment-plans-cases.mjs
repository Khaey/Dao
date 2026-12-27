// Façons de payer un lot : échéancier et mode convenus, réglages Admin, avis de D.A.O., lien de l'Artisan, rappel.
import { randomUUID } from 'node:crypto';

export async function paymentPlansCases(db, test, { U, as }) {
  const eq = (a, b, label = '') => { if (a !== b) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const key = () => `plan-${randomUUID()}`;
  const rpc = (name, action, input) => one(`select public.${name}($1,$2::jsonb,$3)`, [action, JSON.stringify(input), key()]);
  const ask = input => rpc('lot_payment_request_command_v1', 'request', input), check = (action, input) => rpc('lot_payment_check_command_v1', action, input), pay = (action, input) => rpc('lot_payment_command_v1', action, input);
  // Un refus annule la transaction : chaque essai refusé est isolé par un point de reprise.
  const rejects = async (fn, code, hint) => {
    await db.exec('savepoint refus');
    try { await fn(); } catch (e) { await db.exec('rollback to savepoint refus'); eq(e.code, code, `[${e.message}] `); if (hint) eq(e.hint, hint, `[${e.message}] `); return; }
    throw Error('Unexpected success');
  };
  const award = (await db.query(`select ai.id, ai.project_id, ai.award_id from public.award_items ai
    join public.awards a on a.id=ai.award_id and a.status='confirmed' join public.contractor_profiles cp on cp.id=ai.contractor_id
    join public.projects p on p.id=ai.project_id where ai.active and cp.user_id=$1 and p.client_id=$2 order by ai.created_at limit 1`, [U.proA, U.clientA])).rows[0];
  const total = Number(await one('select sum(agreed_millimes)::text from public.award_items where award_id=$1 and active', [award.award_id]));
  const lotOf = snap => snap.lots.find(l => l.awardItemId === award.id);
  const read = who => as(who, async () => lotOf(await one('select public.lot_payments_snapshot_v1($1)', [award.project_id])));
  const setting = (name, value) => db.query(`insert into dao_private.setting_overrides(key,scope_type,value,created_by,reason) values($1,'global',$2::jsonb,$3,'Essai local')`, [name, JSON.stringify(value), U.admin]);
  const offer = async terms => {
    const base = (await db.query('select public.precontract_agreement_snapshot($1) s', [award.award_id])).rows[0].s.current_version?.id ?? null;
    const made = await one('select public.propose_precontract_agreement($1,$2,$3::jsonb,$4)', [award.award_id, base, JSON.stringify(terms), randomUUID()]);
    await one('select public.accept_precontract_agreement($1,$2,$3)', [made.agreement_id, made.version_id, randomUUID()]);
    return made;
  };
  const propose = (who, terms) => as(who, () => offer(terms));
  const accept = (who, made) => as(who, () => one('select public.accept_precontract_agreement($1,$2,$3)', [made.agreement_id, made.version_id, randomUUID()]));
  const agree = async terms => { const made = await propose('clientA', terms); await accept('proA', made); return made; };
  const advance = Math.floor(total * 0.2);
  const plan = (extra = {}) => ({ payment_mode: 'milestone', settlement_mode: 'checked', installments: [{ label: 'Avance', amount_millimes: advance, kind: 'advance' }, { label: 'Gaines', amount_millimes: total - advance }], ...extra });
  const account = { accountHolder: 'Sami Ben Ali', rib: '10006035183598478831' };
  /** Chaque cas part du même lot, sans accord ni versement, et ne laisse aucune trace. */
  const isolated = (name, body) => test(`payment plans: ${name}`, async () => {
    await db.exec('begin');
    try {
      await db.exec('set local session_replication_role = replica');
      for (const table of ['lot_payments', 'lot_payment_requests']) await db.query(`delete from public.${table} where project_id=$1`, [award.project_id]);
      await db.query('delete from public.precontract_agreements where award_id=$1', [award.award_id]);
      await db.exec('set local session_replication_role = origin');
      await body();
    } finally { await db.exec('rollback'); await db.exec('reset role'); }
  });

  // #979 — même attribution pour le contrat, le règlement, la réception et la clôture.
  await isolated('a settled award keeps its balance through acceptance and closure', async () => {
    const projectId = award.project_id;
    // Le reset de rôle ne doit pas masquer une erreur SQL dans la transaction.
    const acting = (who, fn) => as(who, async () => {
      await db.exec('savepoint journey');
      try { return await fn(); }
      catch (error) { await db.exec('rollback to journey'); throw error; }
      finally { await db.exec('release journey'); }
    });
    const reception = (who, action, input) => acting(who, () => rpc('lot_reception_command_v1', action, input));
    const budget = () => as('clientA', () => one('select public.project_budget_v1($1)', [projectId]));
    const amount = (await read('clientA')).summary.revisedMillimes;
    eq(BigInt(amount) > 0n, true);
    await agree({ payment_mode: 'lot_end' });
    eq((await read('proA')).plan.paymentMode, 'lot_end');
    const { paymentId } = await acting('clientA', () => pay('declare', {
      awardItemId: award.id, kind: 'settlement', amountMillimes: amount, method: 'transfer',
      paidOn: '2026-02-01', historyComplete: true,
    }));
    const pending = (await read('proA')).summary;
    eq(pending.pendingMillimes, amount);
    eq(['stated','complete'].includes(pending.history.state), true);
    await as('clientA', () => rejects(() => pay('confirm', { paymentId }), '42501'));
    await acting('proA', () => pay('confirm', { paymentId, ...(pending.history.state === 'stated' ? { historyComplete: true } : {}) }));
    const verify = async () => {
      const row = (await budget()).lots.find(l => l.awarded?.awardItemId === award.id);
      for (const summary of [row.payments, (await read('proA')).summary, (await read('clientA')).summary]) {
        eq(summary.paidMillimes, amount); eq(summary.balanceMillimes, '0'); eq(summary.confirmedCount, 1);
      }
    };
    await verify();
    await reception('clientA', 'set_rule', { projectId, rule: 'agreement' });
    const active = (await db.query(`select ai.id, cp.user_id from public.award_items ai
      join public.contractor_profiles cp on cp.id=ai.contractor_id
      where ai.project_id=$1 and dao_private.lot_award_active(ai.id)`, [projectId])).rows;
    eq(active.some(l => l.id === award.id), true);
    for (const lot of active) {
      const holder = Object.keys(U).find(name => U[name] === lot.user_id);
      if (!holder) throw Error('Missing fixture for awarded contractor');
      const draft = await reception(holder, 'prepare', { awardItemId: lot.id, receivedOn: '2026-02-02' });
      const receptionId = draft.lots.find(l => l.awardItemId === lot.id).reception.id;
      await as(holder, () => rejects(() => rpc('lot_reception_command_v1', 'confirm', { receptionId }), '42501'));
      const accepted = await reception('clientA', 'confirm', { receptionId });
      eq(accepted.lots.find(l => l.awardItemId === lot.id).reception.state, 'confirmed');
    }
    const close = { projectId, reason: 'Solde du lot vérifié, autres points suivis séparément.' };
    await as('proA', () => rejects(() => rpc('lot_reception_command_v1', 'close', close), '42501'));
    eq((await reception('clientA', 'close', close)).closure.closed, true);
    const seen = await as('proA', () => one('select public.lot_receptions_v1($1)', [projectId]));
    eq(seen.closure.closed, true); eq(seen.closure.canReopen, false);
    await verify();
  });

  await isolated('two clicks agree on when and how to pay, a lot without a plan stays simple', async () => {
    const start = await read('clientA');
    eq(`${start.plan.paymentMode}/${start.plan.settlementMode}/${start.plan.canPropose}/${start.plan.proposal}`, 'none/direct/true/null'); eq(start.installments.length, 0);
    const options = await as('clientA', async () => (await one('select public.lot_payments_snapshot_v1($1)', [award.project_id])).planOptions);
    eq(JSON.stringify([options.rhythms, options.modes, options.advanceMaxPercent, options.maxInstallments]), JSON.stringify([['lot_end', 'milestone', 'monthly', 'sub_lot', 'free'], ['direct', 'checked'], 30, 24]));
    await propose('clientA', plan());
    const seen = await read('proA');
    eq(`${seen.plan.proposal.mine}/${seen.plan.proposal.accepted}/${seen.plan.proposal.settlementMode}/${seen.plan.proposal.installments[0].kind}`, 'false/false/checked/advance'); eq(seen.plan.paymentMode, 'none', 'not agreed yet ');
    eq((await read('clientA')).plan.proposal.accepted, true);
    eq(seen.plan.proposal.otherChanges, false); await propose('clientA', plan({ duration_days: 30 })); eq((await read('proA')).plan.proposal.otherChanges, true, 'other terms '); const last = await propose('clientA', plan({ execution_terms: 'x' }));
    await accept('proA', last);
    const lot = await read('proA');
    eq(`${lot.plan.paymentMode}/${lot.plan.settlementMode}/${lot.plan.proposal}/${lot.installments.length}`, 'milestone/checked/null/2');
  });

  await isolated('settings are enforced on new proposals only, providers not connected stay closed', async () => {
    const refused = (terms, hint, code = '23514') => as('clientA', () => rejects(() => offer(terms), code, hint));
    for (const settlement_mode of ['bank', 'escrow']) await refused(plan({ settlement_mode }), 'payment_plan_mode');
    await refused(plan({ settlement_mode: 'card' }), 'payment_plan_mode');
    await refused(plan({ settlement_mode: 'wallet' }), undefined, '22023');
    const big = Math.floor(total * 0.31);
    await refused(plan({ installments: [{ label: 'Avance', amount_millimes: big, kind: 'advance' }, { label: 'Solde', amount_millimes: total - big }] }), 'payment_plan_limit');
    await refused(plan({ installments: [{ label: 'Gaines', amount_millimes: total - 1 }, { label: 'Avance', amount_millimes: 1, kind: 'advance' }] }), undefined, '22023');
    await refused(plan({ payment_mode: 'free', installments: Array.from({ length: 25 }, (_, i) => ({ label: `Échéance ${i + 1}`, amount_millimes: i ? 1 : total - 24 })) }), 'payment_plan_limit');
    await agree(plan());
    for (const name of ['payments.milestone', 'payments.checked', 'payments.advance']) await setting(name, false);
    await agree(plan({ execution_terms: 'Chantier propre chaque soir' }));
    await refused(plan({ installments: [{ label: 'Tout', amount_millimes: total }] }), 'payment_plan_mode');
    await agree({ payment_mode: 'lot_end' });
    eq((await read('clientA')).plan.settlementMode, 'direct', 'manual always open ');
  });

  await isolated('a checked step waits for D.A.O., the Client stays free to pay, the advance is not checked', async () => {
    await agree(plan());
    const input = { awardItemId: award.id, kind: 'settlement', label: 'Gaines', amountMillimes: String(total - advance), installmentNo: 2, ...account };
    const down = lotOf(await as('proA', () => ask({ ...input, kind: 'advance', label: 'Avance', amountMillimes: String(advance), installmentNo: 1 }))).requests[0];
    eq(down.check, null, 'advance ');
    const snap = lotOf(await as('proA', () => ask({ ...input, kind: 'advance' }))); const step = snap.requests[0];
    eq(`${step.check.state}/${step.check.late}`, 'pending/false', 'kind does not skip the check '); eq(snap.installments[1].requestId, step.id); eq(snap.installments[1].requestedMillimes, String(total - advance));
    eq(lotOf(await as('clientA', () => one('select public.lot_payments_snapshot_v1($1)', [award.project_id]))).requests[0].canPay, true, 'free to pay ');

    for (const who of ['clientA', 'proA', 'clientB', 'proB']) {
      await as(who, () => rejects(() => check('check_verify', { requestId: step.id }), '42501', 'payment_check_role'));
      await as(who, () => rejects(() => one('select public.lot_payment_checks_v1()'), '42501'));
    }
    const list = await as('admin', () => one('select public.lot_payment_checks_v1()')); const row = list.rows.find(r => r.requestId === step.id);
    eq(`${row.step}/${row.amountMillimes}/${row.photos}`, `Gaines/${total - advance}/null`); eq(list.rows.some(r => r.requestId === down.id), false);
    eq(Array.isArray((await as('admin', () => one('select public.lot_payment_checks_v1($1)', [step.id]))).rows[0].photos), true);

    await as('admin', async () => { await rejects(() => check('check_fix', { requestId: step.id }), '22023', 'payment_check_note'); await rejects(() => check('check_verify', { requestId: down.id }), '23514', 'payment_check_closed'); await rejects(() => check('check_resubmit', { requestId: step.id }), '42501'); });
    await as('admin', () => check('check_fix', { requestId: step.id, note: 'Il manque une gaine au salon' }));
    eq((await read('proA')).requests[0].check.state, 'to_fix'); eq((await read('clientA')).requests[0].check.note, 'Il manque une gaine au salon');
    await as('clientA', () => rejects(() => check('check_resubmit', { requestId: step.id }), '42501'));
    await as('proA', () => check('check_resubmit', { requestId: step.id }));
    eq((await as('admin', () => one('select public.lot_payment_checks_v1()'))).rows.find(r => r.requestId === step.id).lastNote, 'Il manque une gaine au salon');
    await as('admin', () => check('check_verify', { requestId: step.id })); await as('admin', () => rejects(() => check('check_verify', { requestId: step.id }), '23514', 'payment_check_closed'));
    eq((await read('clientA')).requests[0].check.state, 'verified');
    const notes = (await db.query(`select kind, user_id, id from public.notifications where kind like 'payment_check_%' and created_at>=now() order by kind, user_id`)).rows;
    eq(notes.map(n => `${n.kind}:${n.user_id === U.clientA ? 'client' : n.user_id === U.proA ? 'pro' : '?'}`).sort().join(), 'payment_check_to_fix:pro,payment_check_verified:client,payment_check_verified:pro');
    for (const n of notes) eq(await as(n.user_id === U.clientA ? 'clientA' : 'proA', async () => (await one('select public.my_notifications_s2(50,null,null,false,false)')).rows.some(r => r.id === n.id)), true, 'visible ');
    await rejects(() => db.query('update public.lot_payment_checks set note=null'), '23514');
    await as('admin', () => rejects(() => db.query('select 1 from public.lot_payment_checks'), '42501'));
    await as('clientA', () => pay('declare', { awardItemId: award.id, kind: 'settlement', paidOn: '2026-02-01', method: 'transfer', amountMillimes: String(total - advance), requestId: step.id }));
    await as('admin', () => rejects(() => check('check_fix', { requestId: step.id, note: 'Trop tard pour cet avis' }), '23514', 'payment_check_closed'));
  });

  await isolated('the card link is opt-in, limited to known providers, and replaces the bank account', async () => {
    const link = 'https://gateway.konnect.network/pay?payment_ref=abc123', input = { awardItemId: award.id, kind: 'settlement', label: 'Fin du lot', amountMillimes: '1000' };
    await as('proA', () => rejects(() => ask({ ...input, ...account, paymentLink: link }), '22023', 'payment_request_link'));
    await setting('payments.card', true);
    await agree({ payment_mode: 'lot_end', settlement_mode: 'card' });
    for (const bad of ['http://konnect.network/pay', 'https://konnect.network.evil.tn/pay', 'https://evil.tn/konnect.network/', 'https://xkonnect.network/pay', 'javascript:alert(1)'])
      await as('proA', () => rejects(() => ask({ ...input, paymentLink: bad }), '22023', 'payment_request_link'));
    await as('proA', async () => { await rejects(() => ask(input), '22023'); await rejects(() => ask({ ...input, paymentLink: link, accountHolder: 'Sami' }), '22023', 'payment_request_rib'); });
    await as('proA', () => ask({ ...input, paymentLink: link }));
    const request = (await read('clientA')).requests[0];
    eq(`${request.paymentLink}/${request.account}/${request.check}`, `${link}/null/null`);
    const paid = await as('clientA', () => pay('declare', { awardItemId: award.id, kind: 'settlement', paidOn: '2026-02-01', method: 'card', amountMillimes: '1000', requestId: request.id }));
    const done = lotOf(await as('proA', () => pay('confirm', { paymentId: paid.paymentId })));
    eq(done.requests[0].state, 'settled'); eq(done.requests[0].paymentLink, null, 'closed '); eq(done.payments[0].method, 'card');
  });

  await isolated('one reminder per person before a dated installment, none once it is paid or replaced', async () => {
    const soon = await one(`select ((now() at time zone 'Africa/Tunis')::date + 2)::text`), late = await one(`select ((now() at time zone 'Africa/Tunis')::date + 20)::text`);
    const half = Math.floor(total / 2), terms = { payment_mode: 'monthly', installments: [{ label: 'Mois 1', due_date: soon, amount_millimes: half }, { label: 'Mois 2', due_date: late, amount_millimes: total - half }] };
    await agree(terms);
    for (const who of ['clientA', 'proA']) await as(who, () => rejects(() => one('select public.send_payment_reminders()'), '42501'));
    const mine = async () => (await db.query(`select id, user_id from public.notifications where kind='payment_due_soon' and payload->>'award_id'=$1`, [award.award_id])).rows;
    await one('select public.send_payment_reminders()'); await one('select public.send_payment_reminders()');
    const sent = await mine(); eq(sent.length, 2);
    const sees = async (who, id) => as(who, async () => (await one('select public.my_notifications_s2(50,null,null,false,false)')).rows.some(r => r.id === id));
    for (const n of sent) eq(await sees(n.user_id === U.clientA ? 'clientA' : 'proA', n.id), true, 'visible ');
    await agree({ payment_mode: 'lot_end' });
    eq(await sees('clientA', sent.find(n => n.user_id === U.clientA).id), false, 'replaced ');
    await agree({ ...terms, execution_terms: 'Reprise' });
    await as('clientA', () => pay('declare', { awardItemId: award.id, kind: 'settlement', paidOn: '2026-02-01', method: 'transfer', amountMillimes: String(half), installmentNo: 1 }));
    await one('select public.send_payment_reminders()'); eq((await mine()).length, 2, 'already declared ');
  });
}
