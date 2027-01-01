// #911 — Réception d'un lot et clôture du chantier : choix du Client, accord des deux parties, réserves reprises, aucun effet financier.
import { randomUUID } from 'node:crypto';

export async function lotReceptionsCases(db, test, { U, as }) {
  const eq = (a, b, label = '') => { if (a !== b) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const rejects = async (fn, code, hint) => { try { await fn(); } catch (e) { eq(e.code, code, `[${e.message}] `); if (hint) eq(e.hint, hint, `[${e.message}] `); return; } throw Error('Unexpected success'); };
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const key = () => `rec-${randomUUID()}`;
  const send = (action, input, k = key()) => one('select public.lot_reception_command_v1($1,$2::jsonb,$3)', [action, JSON.stringify(input), k]);
  const item = (await db.query(`select ai.id, ai.project_id, ai.request_id, ai.contractor_id from public.award_items ai
    join public.awards a on a.id=ai.award_id and a.status<>'cancelled' join public.contractor_profiles cp on cp.id=ai.contractor_id
    join public.projects p on p.id=ai.project_id where ai.active and p.status<>'archived' and cp.user_id=$1 and p.client_id=$2 order by ai.created_at limit 1`, [U.proA, U.clientA])).rows[0];
  const project = item.project_id;
  const read = who => as(who, () => one('select public.lot_receptions_v1($1)', [project]));
  const lotOf = snap => snap.lots.find(l => l.awardItemId === item.id);
  const today = '2026-02-01';
  const base = { awardItemId: item.id, receivedOn: today };
  const money = async () => JSON.stringify([await one('select dao_private.lot_money_summary($1)', [item.id]), await one('select count(*)::int from public.lot_payments'), await one('select count(*)::int from public.work_contract_events')]);
  const reserve = (title, status = 'open') => one(`insert into public.site_technical_reserves(project_id,award_item_id,request_id,created_by,responsible_contractor_id,title,description,category,severity,status,idempotency_key,command_payload)
    values($1,$2,$3,$4,$5,$6,'Point à reprendre','workmanship','minor',$7,$8,'{}') returning id`, [project, item.id, item.request_id, U.clientA, item.contractor_id, title, status, key()]);
  // Tout se joue dans une transaction annulée : les scénarios suivants gardent leur chantier.
  await db.exec('begin');
  const guarded = async (fn, code, hint) => { await db.exec('savepoint s'); await rejects(fn, code, hint); await db.exec('rollback to s'); };
  let pv;
  try {
    await db.query(`update public.site_technical_reserves set status='withdrawn' where award_item_id in (select id from public.award_items where project_id=$1)`, [project]);

    await test('receptions: nothing is asked by default and only the Client chooses the rule', async () => {
      const snap = await read('clientA'); const lot = lotOf(snap);
      eq(snap.rule, 'none'); eq(lot.reception, null); eq(lot.canPrepare, false); eq(snap.closure.canSetRule, true); eq(snap.closure.remaining.withoutReception, 0);
      await as('proA', async () => {
        eq((await one('select public.lot_receptions_v1($1)', [project])).closure.remaining, null, 'other lots stay hidden ');
        await guarded(() => send('set_rule', { projectId: project, rule: 'agreement' }), '42501');
        await guarded(() => send('prepare', base), '23514', 'reception_not_requested');
      });
      for (const who of ['clientB', 'proB']) await as(who, async () => {
        await guarded(() => one('select public.lot_receptions_v1($1)', [project]), '42501');
        await guarded(() => send('prepare', base), '42501');
        await guarded(() => send('close', { projectId: project }), '42501');
      });
      await as('clientA', async () => {
        await guarded(() => send('set_rule', { projectId: project, rule: 'always' }), '22023');
        for (const table of ['lot_receptions', 'lot_reception_events', 'project_closure_events', 'project_reception_rules']) await guarded(() => db.query(`select * from public.${table}`), '42501');
        eq((await send('set_rule', { projectId: project, rule: 'signed' })).rule, 'signed');
      });
      eq(lotOf(await read('proA')).canPrepare, true);
    });

    await test('receptions: open reserves are carried over and only the other party confirms', async () => {
      const before = await money();
      const first = await reserve('Joint à reprendre');
      await as('proA', async () => {
        for (const bad of [{ receivedOn: '2099-01-01' }, { receivedOn: '2026-02-31' }, { receivedOn: 'hier' }]) await guarded(() => send('prepare', { ...base, ...bad }), '22023', 'reception_date');
        for (const bad of [{ warranties: [{ label: 'x', months: 12 }] }, { warranties: [{ label: 'Étanchéité', months: 0 }] }, { warranties: Array(6).fill({ label: 'Peinture', months: 12 }) }, { notes: 'x'.repeat(4001) }, { signed: true }])
          await guarded(() => send('prepare', { ...base, ...bad }), '22023');
        const k = key(); const input = { ...base, warranties: [{ label: 'Étanchéité', months: 13 }] };
        const lot = lotOf(await send('prepare', input, k)); pv = lot.reception;
        eq(lotOf(await send('prepare', input, k)).reception.id, pv.id, 'replay ');
        eq(pv.state, 'to_confirm'); eq(pv.content.outcome, 'with_reserves'); eq(pv.reserves[0].id, first); eq(pv.reserves[0].lifted, false);
        eq(pv.content.warranties[0].endsOn, '2027-03-01'); eq(pv.canConfirm, false); eq(pv.canEdit, true);
        await guarded(() => send('confirm', { receptionId: pv.id }), '42501', 'reception_other_party');
        await guarded(() => send('attach', { receptionId: pv.id, documentId: randomUUID() }), '23514', 'reception_state');
      });
      await reserve('Prise mal fixée');
      await as('clientA', () => guarded(() => send('confirm', { receptionId: pv.id }), '23514', 'reception_reserves_changed'));
      eq(lotOf(await read('clientA')).reception.outdated, true);
      await as('clientA', async () => {
        await guarded(() => send('dispute', { receptionId: pv.id }), '22023');
        eq(lotOf(await send('dispute', { receptionId: pv.id, reason: 'Une réserve manque.' })).reception.state, 'disputed');
      });
      const next = lotOf(await as('proA', () => send('prepare', { ...base, warranties: [{ label: 'Étanchéité', months: 12 }] })));
      eq(next.reception.content.reserves.length, 2); eq(next.previous[0].state, 'replaced');
      await as('clientA', () => guarded(() => send('confirm', { receptionId: pv.id }), '23514', 'reception_state'));
      pv = next.reception;
      const done = lotOf(await as('clientA', () => send('confirm', { receptionId: pv.id })));
      eq(done.reception.state, 'confirmed'); eq(done.done, false, 'signed copy still missing '); eq(done.reception.canEdit || done.reception.canWithdraw, false);
      eq(await money(), before, 'no effect on money or contract ');
      await db.query(`update public.site_technical_reserves set status='resolved_confirmed' where id=$1`, [first]);
      eq(lotOf(await read('clientA')).reception.reserves.filter(r => r.lifted).length, 1);
      const kinds = (await db.query(`select kind, user_id from public.notifications where kind like 'reception\\_%'`)).rows;
      eq(kinds.filter(n => n.kind === 'reception_to_answer').every(n => n.user_id === U.clientA), true); eq(kinds.filter(n => n.kind === 'reception_answered').length, 2);
      const visible = who => as(who, () => one(`select count(*)::int from public.notifications n where n.kind like 'reception\\_%'`));
      eq(await visible('proB'), 0); eq(await visible('proA') > 0, true); eq(await visible('clientA') > 0, true);
      for (const table of ['lot_receptions', 'lot_reception_events', 'project_reception_rules']) { await db.exec('savepoint s'); await rejects(() => db.query(`delete from public.${table}`), '23514'); await db.exec('rollback to s'); }
    });

    await test('receptions: the signed copy is private and checked by the server before it counts', async () => {
      const upload = (mime = 'application/pdf', size = 1000) => one('select public.lot_reception_document_v1($1,$2,$3,$4)', [pv.id, 'pv signé.pdf', mime, size]);
      const check = (step, who, id) => one('select public.lot_reception_document_check_v1($1,$2,$3,$4)', [pv.id, id, U[who], step]);
      for (const who of ['clientB', 'proB', 'admin']) await as(who, () => guarded(() => upload(), '42501'));
      let made;
      await as('proA', async () => {
        await guarded(() => upload('image/vnd.dwg'), '22023', 'reception_file'); await guarded(() => upload('application/pdf', 20971521), '22023');
        made = await upload(); eq(made.path.startsWith(`project/${project}/`), true);
        await guarded(() => send('attach', { receptionId: pv.id, documentId: made.documentId }), '42501');
        await guarded(() => check('approve', 'proA', made.documentId), '42501');
      });
      await guarded(() => check('read', 'clientA', made.documentId), '42501'); await guarded(() => check('read', 'proB', made.documentId), '42501');
      eq((await check('approve', 'proA', made.documentId)).status, 'approved');
      const lot = lotOf(await as('proA', () => send('attach', { receptionId: pv.id, documentId: made.documentId })));
      eq(lot.done, true); eq(lot.reception.state, 'confirmed'); eq(lot.reception.documents.length, 1);
      eq((await db.query('select user_id from public.document_grants where document_id=$1 and revoked_at is null', [made.documentId])).rows.map(r => r.user_id).join(), U.clientA);
      await as('proA', () => guarded(() => send('attach', { receptionId: pv.id, documentId: made.documentId }), '42501'));
    });

    await test('receptions: closing is the Client decision, needs the requested report, and can be reopened', async () => {
      const others = Number(await one('select count(*) from public.award_items ai where ai.project_id=$1 and dao_private.lot_award_active(ai.id)', [project])) - 1;
      eq((await read('clientA')).closure.remaining.withoutReception, others);
      await as('proA', () => guarded(() => send('close', { projectId: project, reason: 'Je termine' }), '42501'));
      await as('clientA', async () => {
        // Un lot sans procès-verbal bloque la clôture tant que le Client le demande.
        if (others) await guarded(() => send('close', { projectId: project, reason: 'Clôture forcée' }), '23514', 'closure_reception');
        await send('set_rule', { projectId: project, rule: 'none' });
        const snap = await one('select public.lot_receptions_v1($1)', [project]);
        eq(snap.closure.remaining.withoutReception, 0); eq(snap.closure.remaining.openReserves, 1); eq(lotOf(snap).reception.state, 'confirmed', 'kept ');
        await guarded(() => send('close', { projectId: project }), '23514', 'closure_remaining');
        const closed = await send('close', { projectId: project, reason: 'Reste une prise à fixer.' });
        eq(closed.closure.closed, true); eq(closed.closure.canClose, false);
        await guarded(() => send('close', { projectId: project, reason: 'Deuxième fois' }), '23514', 'closure_state');
      });
      eq(await one('select project_stage from public.projects where id=$1', [project]), 'completed');
      const seen = (await read('proA')).closure; eq(seen.closed, true); eq(seen.reason, null); eq(seen.canReopen, false);
      eq(seen.remainingAtClosure, null, 'Artisan snapshot hidden ');
      eq(await one(`select remaining->>'openReserves' from public.project_closure_events where project_id=$1`, [project]), '1');
      // Après la réception, un défaut suit le circuit des réserves, même chantier clôturé.
      await reserve('Fissure apparue'); await db.query(`update public.site_technical_reserves set created_at=clock_timestamp()+interval '1 second' where title='Fissure apparue'`);
      eq(lotOf(await read('clientA')).reception.reservesSince, 1);
      const after = (await read('clientA')).closure;
      eq(after.remainingAtClosure.openReserves, 1, 'frozen at closure ');
      eq(after.remaining.openReserves, 2, 'current reserves ');
      await as('clientA', async () => {
        await guarded(() => send('reopen', { projectId: project }), '22023');
        eq((await send('reopen', { projectId: project, reason: 'Fissure à reprendre' })).closure.closed, false);
        eq((await one('select public.lot_receptions_v1($1)', [project])).closure.remainingAtClosure, null);
      });
      eq(await one('select project_stage from public.projects where id=$1', [project]), 'in_progress');
    });

    await test('receptions: a small project closes in one click, without report, reserve or payment follow-up', async () => {
      await db.query(`update public.site_technical_reserves set status='withdrawn' where award_item_id in (select id from public.award_items where project_id=$1)`, [project]);
      await db.exec('set local session_replication_role=replica');
      await db.query('delete from public.lot_payment_events where project_id=$1', [project]);
      await db.query('delete from public.lot_payments where project_id=$1', [project]);
      await db.exec('set local session_replication_role=origin');
      await as('clientA', async () => {
        const { remaining } = (await one('select public.lot_receptions_v1($1)', [project])).closure;
        eq(remaining.unknownBalance, remaining.lots, 'no follow-up '); eq(remaining.unsettled + remaining.pendingPayments + remaining.openReserves + remaining.withoutReception, 0);
        eq((await send('close', { projectId: project })).closure.closed, true);
      });
    });

    await test('notifications: a lot result is visible to its own Artisan only', async () => {
      const bid = await one('select bid_item_id from public.award_items where id=$1', [item.id]);
      await db.query("update public.bid_versions set status='submitted' where id=(select bid_version_id from public.bid_items where id=$1) and status<>'submitted'", [bid]);
      const result = String(await one("insert into public.bid_item_results(bid_item_id,source_award_item_id,status) values($1,$2,'selected') returning id", [bid, item.id]));
      const seen = who => as(who, () => one("select count(*)::int from public.notifications where kind='bid_result' and payload->>'result_id'=$1", [result]));
      eq(await seen('proA'), 1); eq(await seen('proB'), 0); eq(await seen('clientA'), 0);
    });
  } finally { await db.exec('rollback'); await db.exec('reset role'); }
}
