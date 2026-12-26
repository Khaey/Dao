// #880 — Demande de paiement : l'Artisan titulaire demande avec son RIB, le Client vire hors de D.A.O. puis déclare,
// l'Artisan confirme. RIB réservé aux parties et masqué à la clôture ; aucun montant au-delà de l'engagement du lot.
import { randomUUID } from 'node:crypto';

export async function lotPaymentRequestsCases(db, test, { U, as }) {
  const eq = (a, b, label = '') => { if (a !== b) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const rejects = async (fn, code, hint) => { try { await fn(); } catch (e) { eq(e.code, code, `[${e.message}] `); if (hint) eq(e.hint, hint, `[${e.message}] `); return; } throw Error('Unexpected success'); };
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const key = () => `req-${randomUUID()}`;
  const ask = (action, input, k = key()) => one('select public.lot_payment_request_command_v1($1,$2::jsonb,$3)', [action, JSON.stringify(input), k]);
  const pay = (action, input) => one('select public.lot_payment_command_v1($1,$2::jsonb,$3)', [action, JSON.stringify(input), key()]);
  const award = (await db.query(`select ai.id, ai.project_id, ai.award_id from public.award_items ai
    join public.awards a on a.id=ai.award_id and a.status<>'cancelled' join public.contractor_profiles cp on cp.id=ai.contractor_id
    join public.projects p on p.id=ai.project_id where ai.active and cp.user_id=$1 and p.client_id=$2 order by ai.created_at limit 1`, [U.proA, U.clientA])).rows[0];
  const lotOf = snap => snap.lots.find(l => l.awardItemId === award.id);
  const read = who => as(who, async () => lotOf(await one('select public.lot_payments_snapshot_v1($1)', [award.project_id])));
  const RIB = '10006035183598478831';
  const base = { awardItemId: award.id, kind: 'settlement', label: 'Fin de la dalle', amountMillimes: '1000', accountHolder: 'Sami Ben Ali', rib: RIB };
  const transfer = { awardItemId: award.id, kind: 'settlement', paidOn: '2026-02-01', method: 'transfer' };
  const before = (await read('clientA')).summary;
  let request;

  await test('payment requests: only the lot holder asks, with a valid RIB and within the committed balance', async () => {
    for (const who of ['clientB', 'proB']) await as(who, () => rejects(() => ask('request', base), '42501'));
    await as('clientA', () => rejects(() => ask('request', base), '42501', 'payment_request_contractor_only'));
    await db.exec('set role anon');
    try { await rejects(() => ask('request', base), '42501'); } finally { await db.exec('reset role'); }
    const max = BigInt((await read('proA')).requestableMillimes);
    await as('proA', async () => {
      for (const bad of [{ rib: '10006035183598478832' }, { rib: null }, { rib: '0'.repeat(20) }]) await rejects(() => ask('request', { ...base, ...bad }), '22023', 'payment_request_rib');
      for (const bad of [{ amountMillimes: '0' }, { amountMillimes: '1.5' }, { label: 'x' }, { accountHolder: null }, { kind: 'refund' }, { state: 'settled' }]) await rejects(() => ask('request', { ...base, ...bad }), '22023');
      await rejects(() => ask('request', { ...base, installmentNo: 99 }), '22023', 'payment_installment');
      await rejects(() => ask('request', { ...base, amountMillimes: String(max + 1n) }), '23514', 'payment_request_over');
      await rejects(() => db.query('select rib from public.lot_payment_requests'), '42501');
    });
    eq(await one('select count(*)::int from public.lot_payment_requests'), 0);
    const k = key();
    request = lotOf(await as('proA', () => ask('request', base, k))).requests[0];
    const replay = await as('proA', () => ask('request', base, k));
    eq(replay.replayed, true); eq(lotOf(replay).requests.length, 1);
    await as('proA', () => rejects(() => ask('request', { ...base, amountMillimes: '2' }, k), '22023'));
    eq(/^DAO-[0-9A-F]{8}$/.test(request.reference), true); eq(request.state, 'open');
    eq(lotOf(replay).requestableMillimes, String(max - 1000n), 'reserved '); eq(lotOf(replay).lastAccount.rib, RIB);
    await as('proA', () => rejects(() => ask('request', { ...base, amountMillimes: String(max) }), '23514', 'payment_request_over'));
  });

  await test('payment requests: a request changes neither paid nor balance and reaches only the Client', async () => {
    const lot = await read('clientA'); const r = lot.requests[0];
    eq(JSON.stringify(lot.summary), JSON.stringify(before));
    eq(r.account.rib, RIB); eq(r.canPay, true); eq(r.canRefuse, true); eq(r.canWithdraw, false); eq(lot.canRequest, false); eq(lot.lastAccount, null);
    for (const who of ['clientB', 'proB']) await as(who, () => rejects(() => one('select public.lot_payments_snapshot_v1($1)', [award.project_id]), '42501'));
    eq(await one('select (dao_private.lot_payment_requests_json($1,null,true)->0->>\'account\') is null', [award.id]), true, 'observer ');
    const decisions = await as('clientA', () => one('select public.project_decisions_v1($1,200)', [award.project_id]));
    const item = decisions.items.find(i => i.id === request.id); eq(item.mine, true); eq(item.amountMillimes, '1000'); eq(item.target, 'payments');
    eq((await db.query(`select user_id from public.notifications where kind='payment_request_received'`)).rows.map(r => r.user_id).join(), U.clientA);
    await as('proA', () => rejects(() => ask('request_refuse', { requestId: request.id, reason: 'Pas le bon rôle' }), '42501', 'payment_other_party'));
    await as('clientB', () => rejects(() => ask('request_refuse', { requestId: request.id, reason: 'Autre client' }), '42501'));
  });

  await test('payment requests: the lot validation shown to the Client follows the checks and reserves', async () => {
    const shown = async () => { const v = (await read('clientA')).validation; return `${v.validated}/${v.openReserves}`; };
    await db.exec('begin');
    try {
      await db.exec('set local session_replication_role = replica');
      await db.query('delete from public.site_technical_reserves where award_item_id=$1', [award.id]);
      await db.query('delete from public.site_technical_inspections where award_item_id=$1', [award.id]);
      eq(await shown(), 'false/0');
      const lot = (await db.query('select request_id, contractor_id from public.award_items where id=$1', [award.id])).rows[0];
      const inspect = (status, at) => db.query(`insert into public.site_technical_inspections(project_id,award_item_id,request_id,requested_by,status,idempotency_key,command_payload,created_at)
        values($1,$2,$3,$4,$5,$6,'{}',$7)`, [award.project_id, award.id, lot.request_id, U.clientA, status, key(), at]);
      await inspect('technical_check_complete', '2026-01-01');
      eq(await shown(), 'true/0');
      await db.query(`insert into public.site_technical_reserves(project_id,award_item_id,request_id,created_by,responsible_contractor_id,title,description,category,severity,status,idempotency_key,command_payload)
        values($1,$2,$3,$4,$5,'Joint','Joint à reprendre','workmanship','minor','open',$6,'{}')`, [award.project_id, award.id, lot.request_id, U.clientA, lot.contractor_id, key()]);
      eq(await shown(), 'false/1');
      await db.query(`update public.site_technical_reserves set status='resolved_confirmed' where award_item_id=$1`, [award.id]);
      await inspect('withdrawn', '2026-01-03');
      eq(await shown(), 'true/0');
      await inspect('requested', '2026-01-04');
      eq(await shown(), 'false/0');
    } finally { await db.exec('rollback'); await db.exec('reset role'); }
  });

  await test('payment requests: partial then full transfer settles it, and a cancelled transfer reopens it', async () => {
    const declare = amountMillimes => as('clientA', () => pay('declare', { ...transfer, amountMillimes, requestId: request.id }));
    const first = await declare('400');
    eq(lotOf(first).requests[0].state, 'paying'); eq(lotOf(first).payments.find(p => p.id === first.paymentId).requestId, request.id);
    await as('clientA', () => rejects(() => pay('declare', { ...transfer, amountMillimes: '600', requestId: request.id }), '23514', 'payment_request_closed'));
    await as('proA', () => rejects(() => ask('request_withdraw', { requestId: request.id }), '23514', 'payment_request_closed'));
    const fixed = await as('clientA', () => pay('correct', { paymentId: first.paymentId, kind: 'settlement', amountMillimes: '300', paidOn: '2026-02-01', method: 'transfer', reason: 'Montant corrigé' }));
    eq(lotOf(fixed).payments.find(p => p.id === fixed.paymentId).requestId, request.id, 'correction keeps the link ');
    let r = lotOf(await as('proA', () => pay('confirm', { paymentId: fixed.paymentId }))).requests[0];
    eq(r.state, 'partial'); eq(r.remainingMillimes, '700');
    const second = await declare('700');
    r = lotOf(await as('proA', () => pay('confirm', { paymentId: second.paymentId }))).requests[0];
    eq(r.state, 'settled'); eq(r.account.rib, null, 'masked '); eq(r.account.ribEnd, '8831');
    eq((await read('clientA')).summary.confirmedMillimes, String(BigInt(before.confirmedMillimes) + 1000n));
    await as('proA', () => pay('cancel_request', { paymentId: second.paymentId, reason: 'Virement rejeté par la banque' }));
    r = lotOf(await as('clientA', () => pay('cancel_accept', { paymentId: second.paymentId }))).requests[0];
    eq(r.state, 'partial'); eq(r.account.rib, RIB);
  });

  await test('payment requests: refusal needs a reason, a closed request cannot be paid, a new RIB is flagged', async () => {
    await as('clientA', () => rejects(() => ask('request_refuse', { requestId: request.id }), '22023'));
    const refused = lotOf(await as('clientA', () => ask('request_refuse', { requestId: request.id, reason: 'Étape non terminée' }))).requests[0];
    eq(refused.state, 'refused'); eq(refused.account.rib, null); eq(refused.history.at(-1).reason, 'Étape non terminée');
    await as('clientA', () => rejects(() => pay('declare', { ...transfer, amountMillimes: '1', requestId: request.id }), '23514', 'payment_request_closed'));
    const other = lotOf(await as('proA', () => ask('request', { ...base, rib: '10006035183598478928' }))).requests[0];
    eq(other.accountChanged, true); eq(refused.accountChanged, false);
    const gone = lotOf(await as('proA', () => ask('request_withdraw', { requestId: other.id }))).requests[0];
    eq(gone.state, 'withdrawn');
    await as('proA', () => rejects(() => ask('request_withdraw', { requestId: other.id }), '23514', 'payment_request_closed'));
    await rejects(() => db.query('update public.lot_payment_requests set amount_millimes=1'), '23514');
    await rejects(() => db.query('delete from public.lot_payment_request_events'), '23514');
    eq((await db.query(`select user_id from public.notifications where kind='payment_request_refused'`)).rows.map(r => r.user_id).join(), U.proA);
  });

  await test('payment requests: an agreed installment is requested in one step, never when contested nor beyond its amount', async () => {
    await db.exec('begin');
    try {
      await db.exec('set local session_replication_role = replica');
      const agreement = randomUUID(), version = randomUUID();
      const a = (await db.query('select contractor_id from public.awards where id=$1', [award.award_id])).rows[0];
      await db.query('delete from public.precontract_agreements where award_id=$1', [award.award_id]);
      await db.query(`insert into public.precontract_agreements(id,award_id,project_id,contractor_id,client_id,contractor_user_id) values($1,$2,$3,$4,$5,$6)`,
        [agreement, award.award_id, award.project_id, a.contractor_id, U.clientA, U.proA]);
      await db.query(`insert into public.precontract_agreement_versions(id,agreement_id,version_no,content,content_hash,proposed_by,proposed_role) values($1,$2,1,$3::jsonb,$4,$5,'client')`,
        [version, agreement, JSON.stringify({ terms: { installments: [{ label: 'Dalle', amount_millimes: 500 }, { label: 'Finitions', amount_millimes: 300 }] } }), 'a'.repeat(64), U.clientA]);
      for (const [role, who] of [['client', U.clientA], ['contractor', U.proA]]) await db.query('insert into public.precontract_agreement_acceptances(agreement_id,agreement_version_id,party_role,accepted_by) values($1,$2,$3,$4)', [agreement, version, role, who]);
      await db.query(`insert into public.precontract_installment_events(agreement_id,agreement_version_id,installment_no,event_type,actor_id,actor_role) values($1,$2,1,'authorized',$3,'client')`, [agreement, version, U.clientA]);
      await db.exec('set local session_replication_role = origin');
      // Conditions, échéance et situation : seule l'autre partie est prévenue, une fois, et elle seule voit l'avis.
      const event = (table, columns, values) => db.query(`insert into public.${table}(${columns}) values(${values.map((_, i) => '$' + (i + 1))}) returning id`, values);
      const agreed = (type, who, role) => event('precontract_agreement_events', 'agreement_id,agreement_version_id,actor_id,actor_role,event_type,reason', [agreement, version, who, role, type, type === 'rejected' ? 'Motif' : null]);
      await db.query('update public.precontract_agreements set current_version_id=$2 where id=$1', [agreement, version]);
      await agreed('proposed', U.clientA, 'client'); await agreed('accepted', U.proA, 'contractor'); await agreed('agreed', U.proA, 'contractor');
      for (const [type, who, role] of [['declared', U.proA, 'contractor'], ['verified', U.clientA, 'client'], ['authorized', U.clientA, 'client']])
        await event('precontract_installment_events', 'agreement_id,agreement_version_id,installment_no,event_type,actor_id,actor_role', [agreement, version, 1, type, who, role]);
      const path = (await db.query(`select kind, user_id, id from public.notifications where payload->>'project_id'=$1 and kind ~ '^(agreement|installment)_' and created_at >= now() order by kind`, [award.project_id])).rows;
      eq(path.map(n => n.kind).join(), 'agreement_answered,agreement_to_answer,installment_answered,installment_to_check');
      for (const n of path) {
        const owner = ['agreement_answered', 'installment_to_check'].includes(n.kind) ? 'clientA' : 'proA';
        eq(n.user_id, U[owner], n.kind + ' ');
        eq(await as(owner, async () => (await one('select public.my_notifications_s2(50,null,null,false,false)')).rows.some(r => r.id === n.id)), true, n.kind + ' visible ');
      }
      const input = { ...base, installmentNo: 1, amountMillimes: '500' };
      // Un refus annule la transaction : chaque essai refusé est isolé par un point de reprise.
      const refused = (change, code, hint) => as('proA', async () => {
        await db.exec('savepoint s'); await rejects(() => ask('request', { ...input, ...change }), code, hint); await db.exec('rollback to savepoint s');
      });
      await event('precontract_installment_events', 'agreement_id,agreement_version_id,installment_no,event_type,actor_id,actor_role', [agreement, version, 2, 'declared', U.proA, 'contractor']);
      await event('precontract_installment_events', 'agreement_id,agreement_version_id,installment_no,event_type,actor_id,actor_role,reason', [agreement, version, 2, 'contested', U.clientA, 'client', 'Finitions non faites']);
      await refused({ installmentNo: 2, amountMillimes: '300' }, '23514', 'payment_request_installment');
      await refused({ amountMillimes: '501' }, '23514', 'payment_request_installment_over');
      const r = lotOf(await as('proA', () => ask('request', input))).requests[0];
      eq(r.installmentNo, 1);
      await refused({ amountMillimes: '1' }, '23514', 'payment_request_installment_over');
      const paid = await as('clientA', () => pay('declare', { ...transfer, amountMillimes: '500', requestId: r.id }));
      eq(lotOf(paid).payments.find(p => p.id === paid.paymentId).installmentNo, 1, 'installment follows the request ');
      const amounts = snapshot => lotOf(snapshot).installments.map(i => i.confirmedMillimes).join();
      eq(amounts(paid), '0,0', 'declared is not paid ');
      eq(amounts(await as('proA', () => pay('confirm', { paymentId: paid.paymentId }))), '500,0', 'confirmed ');
      // Nouvelle version convenue : le versement garde l'ancienne, il ne compte pas sur la nouvelle échéance 1.
      const next = randomUUID();
      await db.exec('set local session_replication_role = replica');
      await db.query(`insert into public.precontract_agreement_versions(id,agreement_id,version_no,content,content_hash,proposed_by,proposed_role) values($1,$2,2,$3::jsonb,$4,$5,'client')`,
        [next, agreement, JSON.stringify({ terms: { installments: [{ label: 'Avance', amount_millimes: 800 }] } }), 'b'.repeat(64), U.clientA]);
      for (const [role, who] of [['client', U.clientA], ['contractor', U.proA]]) await db.query('insert into public.precontract_agreement_acceptances(agreement_id,agreement_version_id,party_role,accepted_by) values($1,$2,$3,$4)', [agreement, next, role, who]);
      await db.exec('set local session_replication_role = origin');
      eq(amounts(await as('clientA', () => one('select public.lot_payments_snapshot_v1($1)', [award.project_id]))), '0', 'other version ');
    } finally { await db.exec('rollback'); await db.exec('reset role'); }
  });

  await test('payment status: follows confirmed payments, never overwrites the manual value, stays private to the Client', async () => {
    const project = award.project_id;
    const status = who => as(who, async () => { const s = await one('select public.project_payment_status_v1($1)', [project]); return `${s.automatic}/${s.status}`; });
    const track = value => as('clientA', () => one('select payment_status from public.update_project_tracking($1,$2,$3)', [project, 'in_progress', value]));
    const event = (payment, type, who, role) => db.query(`insert into public.lot_payment_events(project_id,award_item_id,payment_id,event_type,actor_id,actor_role,reason)
      select project_id,award_item_id,id,$2,$3,$4,$5 from public.lot_payments where id=$1`, [payment, type, who, role, 'Motif de test']);
    await db.exec('begin');
    try {
      await db.exec('set local session_replication_role = replica');
      for (const table of ['lot_payment_documents', 'lot_payment_events', 'lot_payments'])
        await db.query(`delete from public.${table}` + (table === 'lot_payment_documents' ? '' : ' where project_id=$1'), table === 'lot_payment_documents' ? [] : [project]);
      await db.exec('set local session_replication_role = origin');
      eq(await status('clientA'), 'false/null', 'none '); eq(await track('paid'), 'paid', 'manual ');

      const small = (await as('clientA', () => pay('declare', { ...transfer, amountMillimes: '1000' }))).paymentId;
      eq(await status('clientA'), 'true/unpaid', 'declared '); eq(await track('partial'), 'paid', 'kept ');
      eq(await status('proA'), 'true/null', 'holder ');
      // proB : membre du chantier sans lot attribué. Il ne lit ni le statut ni les versements.
      eq(await as('proB', async () => { const s = await one('select public.project_payment_status_v1($1)', [project]); return `${s.automatic}/${s.status}/${s.canOpenPayments}`; }), 'true/null/false', 'member ');
      await as('clientB', async () => {
        await db.exec('savepoint s'); await rejects(() => one('select public.project_payment_status_v1($1)', [project]), '42501'); await db.exec('rollback to savepoint s');
      });
      await as('proA', () => pay('confirm', { paymentId: small }));
      eq(await status('clientA'), 'true/partial', 'confirmed ');

      // Tous les lots attribués doivent être couverts : le dernier lot seul fait passer à « Payé ».
      const items = (await db.query(`select ai.id, cp.user_id, dao_private.lot_money_summary(ai.id)->>'maxBalanceMillimes' rest from public.award_items ai
        join public.contractor_profiles cp on cp.id=ai.contractor_id where ai.project_id=$1 and dao_private.lot_award_active(ai.id)`, [project])).rows;
      const paid = [];
      for (const item of items) {
        eq(await status('clientA'), 'true/partial', 'remaining lots ');
        const id = await one(`insert into public.lot_payments(project_id,award_item_id,kind,amount_millimes,paid_on,method,declared_by) values($1,$2,'settlement',$3,'2026-02-02','transfer',$4) returning id`, [project, item.id, item.rest, U.clientA]);
        await event(id, 'declared', U.clientA, 'client'); await event(id, 'confirmed', item.user_id, 'contractor'); paid.push(id);
      }
      eq(await status('clientA'), 'true/paid', 'all lots ');
      await event(paid[0], 'cancelled', U.clientA, 'client');
      eq(await status('clientA'), 'true/partial', 'cancelled ');
      await event(small, 'cancelled', U.clientA, 'client'); for (const id of paid.slice(1)) await event(id, 'cancelled', U.clientA, 'client');
      eq(await status('clientA'), 'false/null', 'back to manual '); eq(await track('partial'), 'partial', 'manual again ');
    } finally { await db.exec('rollback'); await db.exec('reset role'); }
  });
}
