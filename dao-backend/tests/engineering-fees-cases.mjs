// #1014, étape 3 — Prix de l'architecte : accord du Client avant la mission, paiements notés par l'un et confirmés par l'autre.
import { randomUUID } from 'node:crypto';

export async function engineeringFeesCases(db, test, { U, as }) {
  const eq = (a, b, label = '') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const rejects = async (fn, code, hint) => { await db.exec('savepoint s'); try { await fn(); } catch (e) { eq(e.code, code, `[${e.message}] `); if (hint) eq(e.hint, hint, `[${e.message}] `); await db.exec('rollback to s'); return; } throw Error('Unexpected success'); };
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const project = await one("select id from public.projects where client_id=$1 and status<>'archived' order by created_at limit 1", [U.clientA]);
  const parts = [{ label: 'Après les plans', amountMillimes: '1500000' }, { label: 'À la fin des contrôles', amountMillimes: '1500000' }];
  const offer = (id, o = {}) => one('select public.engineering_fee_offer_v1($1,$2,$3,$4)', [id, o.kind ?? 'fixed', o.amount ?? 3000000, o.kind === 'visit' ? null : JSON.stringify(o.parts ?? parts)]);
  const answer = (id, yes) => one('select public.engineering_fee_answer_v1($1,$2)', [id, yes]);
  const pay = (id, o = {}) => one('select public.engineering_fee_payment_v1($1,$2,$3,$4,$5,$6)', [id, 'no' in o ? o.no : 1, o.amount ?? 1500000, o.on ?? '2026-12-20', o.method ?? 'cash', o.key ?? `fee-${randomUUID()}`]);
  const reply = (id, action, reason = null) => one('select public.engineering_fee_payment_answer_v1($1,$2,$3)', [id, action, reason]);
  const fees = async (id, p = null) => (await one('select public.engineering_fees_v1($1)', [p])).find(item => item.mandateId === id);
  const mandate = (action, id) => one('select public.engineering_mandate_command($1,$2)', [action, id]);
  const status = id => one('select status from public.engineering_mandates where id=$1', [id]);
  const kinds = who => as(who, () => one("select coalesce(string_agg(kind,',' order by created_at,kind),'') from public.notifications n where kind like 'engineering_mandate_%' and dao_private.notification_visible(n)"));
  const isolated = (name, fn) => test(name, async () => { await db.exec('begin'); try {
    await db.query("update public.engineering_mandates set status='revoked',responded_at=now(),closed_at=now() where project_id=$1 and status in ('proposed','active')", [project]);
    await db.query('delete from public.notifications'); await db.exec('grant usage on schema dao_private to authenticated; grant execute on function dao_private.notification_visible(public.notifications) to authenticated');
    const { mandateId } = await as('clientA', () => one('select public.engineering_invite_v1($1,$2,null,$3,false)', [project, 'archi@example.invalid', ['control', 'plans']]));
    await db.query('delete from public.notifications');
    await fn(mandateId);
  } finally { await db.exec('rollback'); } });

  await isolated('fees: the price comes from the architect, and only the client’s agreement starts the mission', async id => {
    for (const who of ['clientA', 'proA', 'clientB', 'admin']) await as(who, () => rejects(() => offer(id), '42501'));
    const first = await as('archi', async () => {
      await rejects(() => offer(id, { amount: 3000001 }), '22023', 'fee_sum');
      await rejects(() => offer(id, { parts: [] }), '22023', 'fee_installments');
      await rejects(() => offer(id, { amount: 0 }), '22023', 'fee_amount');
      const sent = await offer(id); await rejects(() => answer(sent, true), '42501'); return sent;
    });
    const second = await as('archi', () => offer(id, { amount: 2000000, parts: [{ label: 'À la fin', amountMillimes: '2000000' }] }));
    for (const who of ['proA', 'clientB', 'admin']) await as(who, () => rejects(() => answer(second, true), '42501'));
    await as('clientA', async () => {
      await rejects(() => answer(first, true), '23514', 'fee_closed');
      const seen = await fees(id, project); eq([seen.offer.id, seen.offer.amountMillimes, seen.offer.state, seen.status], [second, '2000000', 'open', 'proposed']);
      await answer(second, true); await answer(second, true);
    });
    eq(await status(id), 'active');
    await as('archi', async () => { eq((await fees(id)).offer.state, 'accepted'); await rejects(() => offer(id), '23514', 'fee_accepted'); });
    eq(await kinds('clientA'), 'engineering_mandate_priced,engineering_mandate_priced');
    eq(await kinds('archi'), 'engineering_mandate_price_answered');
    await rejects(() => db.query('update dao_private.engineering_fee_offers set amount_millimes=1 where id=$1', [second]), '42501');
    await rejects(() => db.query('delete from dao_private.engineering_fee_offers where id=$1', [first]), '42501');
  });

  await isolated('fees: a refused price leaves the mission waiting for another one; no price stays possible', async id => {
    const sent = await as('archi', () => offer(id));
    await as('clientA', () => answer(sent, false));
    eq(await status(id), 'proposed');
    const again = await as('archi', () => offer(id, { kind: 'visit', amount: 120000 }));
    await as('archi', () => mandate('accept', id));
    eq(await status(id), 'active');
    await as('clientA', async () => { await rejects(() => answer(again, true), '23514', 'fee_closed'); await rejects(() => pay(id), '23514', 'fee_missing'); });
  });

  await isolated('fees: the client notes, the architect confirms; never above the plan, nothing touches the lots', async id => {
    const before = await one('select count(*)::int from public.lot_payments');
    const sent = await as('archi', () => offer(id)); await as('clientA', () => answer(sent, true));
    const key = 'fee-rejeu-0001';
    const paid = await as('clientA', async () => {
      await rejects(() => pay(id, { on: '2999-01-01' }), '22023', 'fee_date');
      await rejects(() => pay(id, { no: 3 }), '22023', 'fee_installments');
      await rejects(() => pay(id, { no: null }), '22023', 'fee_installments');
      const done = await pay(id, { key }); eq(await pay(id, { key }), done);
      await rejects(() => pay(id, { key, amount: 1 }), '22023');
      await rejects(() => pay(id, { amount: 1 }), '23514', 'fee_over');
      await rejects(() => reply(done, 'confirm'), '42501'); return done;
    });
    await as('archi', async () => {
      await rejects(() => pay(id, { no: 2 }), '42501'); await rejects(() => reply(paid, 'withdraw'), '42501');
      await rejects(() => reply(paid, 'dispute'), '22023', 'fee_reason'); await reply(paid, 'dispute', 'Je n’ai rien reçu');
    });
    eq((await as('clientA', () => fees(id, project))).payments[0].reason, 'Je n’ai rien reçu');
    await as('archi', () => reply(paid, 'confirm'));
    await as('clientA', () => rejects(() => reply(paid, 'withdraw'), '23514', 'fee_closed'));
    await as('clientA', () => mandate('revoke', id));
    const late = await as('clientA', () => pay(id, { no: 2 })); await as('clientA', () => reply(late, 'withdraw'));
    eq((await as('archi', () => fees(id))).payments.map(item => [item.installmentNo, item.state]), [[1, 'confirmed']]);
    eq((await kinds('clientA')).includes('engineering_mandate_payment_disputed'), true);
    eq((await kinds('archi')).includes('engineering_mandate_paid'), true);
    eq(await one('select count(*)::int from public.lot_payments'), before);
    for (const who of ['proA', 'clientB', 'admin']) await as(who, async () => { await rejects(() => one('select public.engineering_fees_v1($1)', [project]), '42501'); eq((await one('select public.engineering_fees_v1()')).some(item => item.mandateId === id), false); });
  });
}
