// Argent confié à un intermédiaire : dépôt, réception, étape vérifiée, paiement de l'Artisan, retour au Client. Tout est confirmé à la main.
import { randomUUID } from 'node:crypto';

export async function heldPaymentsCases(db, test, { U, as }) {
  const eq = (a, b, label = '') => { if (a !== b) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const rpc = (name, action, input, key = `held-${randomUUID()}`) => one(`select public.${name}($1,$2::jsonb,$3)`, [action, JSON.stringify(input), key]);
  const held = (action, input, key) => rpc('lot_held_command_v1', action, input, key);
  const rejects = async (fn, code, hint) => {
    await db.exec('savepoint refus');
    try { await fn(); } catch (e) { await db.exec('rollback to savepoint refus'); eq(e.code, code, `[${e.message}] `); if (hint) eq(e.hint, hint, `[${e.message}] `); return; }
    throw Error('Unexpected success');
  };
  const award = (await db.query(`select ai.id, ai.project_id, ai.award_id from public.award_items ai
    join public.awards a on a.id=ai.award_id and a.status='confirmed' join public.contractor_profiles cp on cp.id=ai.contractor_id
    join public.projects p on p.id=ai.project_id where ai.active and cp.user_id=$1 and p.client_id=$2 order by ai.created_at limit 1`, [U.proA, U.clientA])).rows[0];
  const total = Number(await one('select sum(agreed_millimes)::text from public.award_items where award_id=$1 and active', [award.award_id]));
  const lots = async who => as(who, async () => (await one('select public.lot_payments_snapshot_v1($1)', [award.project_id])).lots.filter(l => l.awardId === award.award_id));
  const read = async who => (await lots(who)).find(l => l.awardItemId === award.id);
  const setting = (name, value) => db.query(`insert into dao_private.setting_overrides(key,scope_type,value,created_by,reason) values($1,'global',$2::jsonb,$3,'Essai local')`, [name, JSON.stringify(value), U.admin]);
  const RIB = '10006035183598478831', holder = { kind: 'provider', name: 'DHMAD', accountHolder: 'Compte clients', rib: RIB };
  const setHolder = input => as('admin', () => one('select public.payment_holder_v1($1::jsonb)', [JSON.stringify(input)]));
  const offer = async terms => {
    const base = (await db.query('select public.precontract_agreement_snapshot($1) s', [award.award_id])).rows[0].s.current_version?.id ?? null;
    const made = await one('select public.propose_precontract_agreement($1,$2,$3::jsonb,$4)', [award.award_id, base, JSON.stringify(terms), randomUUID()]);
    await one('select public.accept_precontract_agreement($1,$2,$3)', [made.agreement_id, made.version_id, randomUUID()]);
    return made;
  };
  const agree = async terms => { const made = await as('clientA', () => offer(terms)); await as('proA', () => one('select public.accept_precontract_agreement($1,$2,$3)', [made.agreement_id, made.version_id, randomUUID()])); };
  const advance = Math.floor(total * 0.2);
  const plan = (extra = {}) => ({ payment_mode: 'milestone', settlement_mode: 'held', installments: [{ label: 'Avance', amount_millimes: advance, kind: 'advance' }, { label: 'Gaines', amount_millimes: total - advance }], ...extra });
  const account = { accountHolder: 'Sami Ben Ali', rib: RIB };
  const today = await one(`select (now() at time zone 'Africa/Tunis')::date::text`), moved = { reference: 'VIR-88213', date: today };
  const next = async () => (await read('clientA')).held.deposits.find(d => d.state === 'to_deposit');
  const declare = async () => { const d = await next(); await as('clientA', () => held('held_declare', { awardId: award.award_id, installmentNo: d.installmentNo, amountMillimes: d.amountMillimes, reference: d.reference })); return (await read('clientA')).held.deposits.find(x => x.state === 'declared').id; };
  const state = async (who, no) => (await read(who)).held.deposits.find(d => d.installmentNo === no)?.state;
  const isolated = (name, body) => test(`held payments: ${name}`, async () => {
    await db.exec('begin');
    try {
      await db.exec('set local session_replication_role = replica');
      for (const table of ['lot_payments', 'lot_payment_requests']) await db.query(`delete from public.${table} where project_id=$1`, [award.project_id]);
      await db.query('delete from public.precontract_agreements where award_id=$1', [award.award_id]);
      await db.exec('set local session_replication_role = origin');
      await body();
    } finally { await db.exec('rollback'); await db.exec('reset role'); }
  });
  const start = async () => { await setHolder(holder); await setting('payments.held', true); await agree(plan()); };

  await isolated('off by default, needs a holder chosen by the Admin only', async () => {
    const refused = () => as('clientA', () => rejects(() => offer(plan()), '23514', 'payment_plan_mode'));
    const modes = () => as('clientA', async () => (await one('select public.lot_payments_snapshot_v1($1)', [award.project_id])).planOptions);
    await refused(); await setting('payments.held', true); await refused(); eq((await modes()).modes.includes('held'), false);
    for (const who of ['clientA', 'proA', 'clientB']) await as(who, () => rejects(() => one('select public.payment_holder_v1()'), '42501'));
    for (const bad of [{ ...holder, rib: '10006035183598478832' }, { ...holder, name: 'x' }, { ...holder, kind: 'wallet' }, { ...holder, x: 1 }]) await as('admin', () => rejects(() => one('select public.payment_holder_v1($1::jsonb)', [JSON.stringify(bad)]), '22023'));
    await setHolder(holder); eq((await setHolder(holder)).holder.name, 'DHMAD'); eq(Number(await one('select count(*) from public.payment_holders')), 1, 'same choice twice ');
    eq((await modes()).holderName, 'DHMAD'); eq((await modes()).modes.includes('held'), true);
    await agree(plan()); eq((await read('proA')).plan.holderName, 'DHMAD');
    // Un nouvel intermédiaire vaut pour les nouveaux accords ; un nouveau compte du même intermédiaire vaut pour tous.
    await db.exec(`create temp table later on commit drop as select 1`);
    await db.query(`insert into public.payment_holders(created_at,created_by,kind,name,account_holder,rib) values (now()+interval '1 second',$1,'provider','DHMAD','Compte clients 2',$2),(now()+interval '2 seconds',$1,'bank','Banque du Sahel','Séquestre',$2)`, [U.admin, RIB]);
    const lot = await read('clientA'); eq(`${lot.held.holder.name}/${lot.held.holder.accountHolder}`, 'DHMAD/Compte clients 2'); eq((await modes()).holderName, 'Banque du Sahel');
  });

  await isolated('switched off, direct payments, reminders and cancellation work as before', async () => {
    eq(Number(await one('select count(*) from public.payment_holders')), 0, 'no holder installed ');
    eq(Number(await one(`select count(*) from dao_private.setting_overrides where key='payments.held'`)), 0, 'no setting installed ');
    const { planOptions } = await as('clientA', () => one('select public.lot_payments_snapshot_v1($1)', [award.project_id]));
    eq(`${planOptions.modes.includes('held')}/${planOptions.modes.includes('direct')}/${planOptions.holderName}`, 'false/true/null');
    const blockers = () => one('select dao_private.award_cancellation_blockers($1,$2::uuid[])', [award.award_id, [award.id]]);
    eq((await blockers()).includes('payment'), false);
    const soon = await one(`select ((now() at time zone 'Africa/Tunis')::date + 2)::text`);
    await agree({ payment_mode: 'monthly', installments: [{ label: 'Mois 1', due_date: soon, amount_millimes: total }] });
    eq(await one('select dao_private.held_pending($1)', [award.award_id]), false); eq((await read('clientA')).held ?? null, null); eq((await read('proA')).canRequest, true);
    await one('select public.send_payment_reminders()'); eq(Number(await one(`select count(*) from public.notifications where kind='payment_due_soon' and payload->>'award_id'=$1`, [award.award_id])), 2);
    const share = (await read('proA')).installments[0].amountMillimes;
    await as('proA', () => rpc('lot_payment_request_command_v1', 'request', { awardItemId: award.id, kind: 'settlement', label: 'Mois 1', amountMillimes: share, installmentNo: 1, ...account }));
    await as('clientA', () => rpc('lot_payment_command_v1', 'declare', { awardItemId: award.id, kind: 'settlement', paidOn: today, method: 'transfer', amountMillimes: share, installmentNo: 1 }));
    const [payment] = (await read('clientA')).payments; eq(`${payment.canCorrect}/${payment.canWithdraw}`, 'true/true'); eq((await blockers()).includes('payment'), true, 'a declared payment still blocks ');
    await as('clientA', () => rpc('lot_payment_command_v1', 'withdraw', { paymentId: payment.id, reason: 'Je retire ceci' }));
    eq(Number(await one('select (select count(*) from public.lot_held_deposits)+(select count(*) from public.lot_held_events)')), 0, 'nothing written ');
  });

  await isolated('deposit, reception, checked step, payment confirmed by the Artisan', async () => {
    await start();
    const first = (await read('clientA')).held; eq(`${first.deposits.length}/${first.deposits[0].state}/${first.deposits[0].amountMillimes}/${first.holder.rib}`, `1/to_deposit/${advance}/${RIB}`);
    eq((await read('proA')).held.holder.rib, null, 'holder account is for the Client '); eq((await read('proA')).canRequest, false);
    await as('proA', () => rejects(() => rpc('lot_payment_request_command_v1', 'request', { awardItemId: award.id, kind: 'settlement', label: 'Gaines', amountMillimes: '1000', ...account }), '23514', 'payment_held_mode'));
    const input = { awardId: award.award_id, installmentNo: 1, amountMillimes: String(advance), reference: first.deposits[0].reference };
    for (const bad of [{ ...input, amountMillimes: '1' }, { ...input, installmentNo: 2 }, { ...input, reference: 'DAO-00000000' }]) await as('clientA', () => rejects(() => held('held_declare', bad), '23514', 'payment_held_closed'));
    for (const who of ['proA', 'clientB', 'proB', 'admin']) await as(who, () => rejects(() => held('held_declare', input), '42501', 'payment_held_role'));
    const key = `held-${randomUUID()}`; await as('clientA', () => held('held_declare', input, key)); eq((await as('clientA', () => held('held_declare', input, key))).replayed, true); await as('clientA', () => rejects(() => held('held_declare', { ...input, installmentNo: 2 }, key), '22023'));
    const id = (await read('clientA')).held.deposits[0].id;
    for (const who of ['clientA', 'proA', 'clientB', 'proB']) { await as(who, () => rejects(() => held('held_receive', { depositId: id, ...moved }), '42501', 'payment_held_role')); await as(who, () => rejects(() => one('select public.held_payments_v1()'), '42501')); await as(who, () => rejects(() => db.query('select 1 from public.lot_held_events'), '42501')); }
    await as('proA', () => rejects(() => held('held_ready', { depositId: id, ...account }), '23514', 'payment_held_closed'));
    await as('admin', async () => { await rejects(() => held('held_release', { depositId: id, ...moved }), '23514', 'payment_held_closed'); await rejects(() => held('held_receive', { depositId: id, ...moved, reference: 'x' }), '22023', 'payment_held_reference'); await rejects(() => held('held_receive', { depositId: id, ...moved, date: '2999-01-01' }), '22023', 'payment_future_date'); });
    await as('admin', () => held('held_receive', { depositId: id, ...moved })); await as('admin', () => rejects(() => held('held_receive', { depositId: id, ...moved }), '23514', 'payment_held_closed'));
    await as('proA', () => rejects(() => held('held_ready', { depositId: id, ...account, rib: '1' }), '22023', 'payment_request_rib'));
    await as('proA', () => held('held_ready', { depositId: id, ...account })); eq(await state('clientA', 1), 'verified', 'an advance has no step to check ');
    const row = (await as('admin', () => one('select public.held_payments_v1()'))).rows.find(r => r.depositId === id); eq(`${row.state}/${row.account.rib}/${row.holderName}/${row.photos}`, `verified/${RIB}/DHMAD/null`);
    await as('admin', () => held('held_release', { depositId: id, ...moved }));
    const all = await lots('proA'); eq(all.reduce((n, l) => n + Number(l.payments[0]?.amountMillimes ?? 0), 0), advance, 'every millime '); eq(all[0].payments[0].history[0].role, 'staff');
    for (const lot of await lots('clientA')) for (const p of lot.payments) { eq(p.canCorrect || p.canWithdraw, false); await as('clientA', () => rejects(() => rpc('lot_payment_command_v1', 'withdraw', { paymentId: p.id, reason: 'Je retire ceci' }), '23514', 'payment_held_recorded')); }
    for (const lot of all) for (const p of lot.payments) await as('proA', () => rpc('lot_payment_command_v1', 'confirm', { paymentId: p.id }));
    eq((await read('clientA')).installments[0].confirmedMillimes, String(advance));

    const step = await declare(); await as('admin', () => held('held_receive', { depositId: step, ...moved })); await as('proA', () => held('held_ready', { depositId: step, ...account })); eq(await state('clientA', 2), 'ready');
    eq(Array.isArray((await as('admin', () => one('select public.held_payments_v1($1)', [step]))).rows[0].photos), true);
    await as('admin', async () => { await rejects(() => held('held_release', { depositId: step, ...moved }), '23514', 'payment_held_closed'); await rejects(() => held('held_fix', { depositId: step }), '22023', 'payment_check_note'); });
    await as('admin', () => held('held_fix', { depositId: step, note: 'Il manque une gaine' })); eq((await read('proA')).held.deposits.find(d => d.id === step).note, 'Il manque une gaine');
    await as('proA', () => held('held_ready', { depositId: step, ...account })); await as('admin', () => held('held_verify', { depositId: step })); await as('admin', () => held('held_release', { depositId: step, ...moved }));
    const end = await read('proA'); eq(end.held.deposits.every(d => d.state === 'released'), true); eq(end.canRequest, true, 'direct requests open again ');
    eq((await as('admin', () => one('select public.held_payments_v1()'))).rows.some(r => r.depositId === step), false);
    const notes = (await db.query(`select kind, user_id, id from public.notifications where kind like 'payment_held_%' and created_at>=now()`)).rows;
    eq(notes.filter(n => n.user_id === U.proA).map(n => n.kind.slice(13)).sort().join(), 'received,received,to_fix,verified'); eq(notes.filter(n => n.user_id === U.clientA).map(n => n.kind.slice(13)).sort().join(), 'received,received,released,released,verified');
    for (const n of notes) eq(await as(n.user_id === U.clientA ? 'clientA' : 'proA', async () => (await one('select public.my_notifications_s2(50,null,null,false,false)')).rows.some(r => r.id === n.id)), true, 'visible ');
    await rejects(() => db.query('update public.lot_held_events set note=null'), '23514');
  });

  await isolated('a missing or withdrawn deposit can be made again, a return needs the Artisan', async () => {
    await start();
    const lost = await declare(); await as('admin', () => held('held_missing', { depositId: lost, note: 'Aucun virement reçu' }));
    const again = await next(); eq(again.note, 'Aucun virement reçu'); if (again.reference === (await one('select reference from public.lot_held_deposits where id=$1', [lost]))) throw Error('reference reused');
    await as('clientA', () => rejects(() => held('held_withdraw', { depositId: lost }), '23514', 'payment_held_closed'));
    const mistake = await declare(); await as('clientA', () => held('held_withdraw', { depositId: mistake })); eq((await next()).installmentNo, 1);
    const id = await declare(); await as('clientA', () => rejects(() => held('held_return_request', { depositId: id, note: 'Trop tôt' }), '23514', 'payment_held_closed'));
    await as('admin', () => held('held_receive', { depositId: id, ...moved }));
    const ask = () => as('clientA', () => held('held_return_request', { depositId: id, note: 'Chantier arrêté' }));
    await ask(); eq((await read('proA')).held.deposits[0].returnReason, 'Chantier arrêté');
    await as('proA', () => rejects(() => held('held_ready', { depositId: id, ...account }), '23514', 'payment_held_closed')); await as('admin', () => rejects(() => held('held_return', { depositId: id, ...moved }), '23514', 'payment_held_closed')); await as('clientA', () => rejects(() => held('held_return_accept', { depositId: id }), '42501'));
    await as('proA', () => held('held_return_refuse', { depositId: id, note: 'Travaux commencés' })); eq((await read('clientA')).held.deposits[0].returning, null);
    await ask(); await as('proA', () => held('held_return_accept', { depositId: id })); await as('admin', () => held('held_return', { depositId: id, ...moved }));
    eq((await read('clientA')).held.deposits[0].state, 'to_deposit'); eq(Number(await one('select count(*) from public.lot_payments where held_deposit_id is not null')), 0, 'nothing paid ');
  });

  await isolated('money in custody freezes the way to pay and the award, dates may still change', async () => {
    await start(); const id = await declare();
    await as('clientA', () => rejects(() => offer({ payment_mode: 'lot_end' }), '23514', 'payment_held_live'));
    await rejects(() => db.query('update public.award_items set active=false where id=$1', [award.id]), '23514', 'award_payment');
    await agree(plan({ duration_days: 30 })); eq(await state('clientA', 1), 'declared', 'deposit follows the new version ');
    await db.query("update dao_private.setting_overrides set value='false' where key='payments.held'"); await as('admin', () => held('held_receive', { depositId: id, ...moved })); eq(await state('proA', 1), 'received', 'agreed plans go on ');
    await as('proA', () => held('held_ready', { depositId: id, ...account })); await as('admin', () => held('held_release', { depositId: id, ...moved }));
    const made = await as('clientA', () => offer(plan({ duration_days: 31 }))); const d = await next();
    await as('clientA', () => rejects(() => held('held_declare', { awardId: award.award_id, installmentNo: d.installmentNo, amountMillimes: d.amountMillimes, reference: d.reference }), '23514', 'payment_held_proposal')); eq(Boolean(made.version_id), true);
  });

  await isolated('money already paid directly covers the first installments', async () => {
    await as('clientA', () => rpc('lot_payment_command_v1', 'declare', { awardItemId: award.id, kind: 'advance', paidOn: '2026-02-01', method: 'transfer', amountMillimes: String(advance + 1000) }));
    await start(); const lines = (await read('clientA')).held.deposits;
    eq(lines.map(l => `${l.installmentNo}:${l.state}:${l.amountMillimes}`).join(), `1:covered:0,2:to_deposit:${total - advance - 1000}`);
  });
}
