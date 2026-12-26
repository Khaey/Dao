// #523 — Annuler une attribution : aperçu avant de confirmer, refus dès qu'un contrat signé ou un versement existe.
import { randomUUID } from 'node:crypto';

export async function awardEngagementCases(db, test, { U, as }) {
  const eq = (a, b, label = '') => { if (a !== b) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const item = (await db.query(`select ai.id, ai.award_id, ai.project_id from public.work_contracts w join public.award_items ai on ai.award_id=w.award_id and ai.active
    join public.projects p on p.id=ai.project_id where p.client_id=$1 and dao_private.work_contract_state(w.id)='confirmed'
    and exists(select 1 from public.lot_payments y where y.award_item_id=ai.id and dao_private.lot_payment_state(y.id)='confirmed') limit 1`, [U.clientA])).rows[0];
  const preview = () => one('select public.award_cancellation_preview_v1($1)', [item.id]);
  const cancel = () => one('select public.cancel_award_item_atomic($1,$2,$3,$4)', [`undo-${randomUUID()}`, item.id, 'mutual_agreement', null]);
  const rejects = async (fn, code, hint) => {
    await db.exec('savepoint s');
    try { await fn(); } catch (e) { await db.exec('rollback to s'); eq(e.code, code, `[${e.message}] `); if (hint) eq(e.hint, hint, `[${e.message}] `); return; }
    throw Error('Unexpected success');
  };

  await test('award cancellation: a signed contract, then a payment, block it; nothing changes until both are gone', async () => {
    await db.exec('begin');
    try {
      for (const who of ['proA', 'proB', 'clientB']) await as(who, () => rejects(preview, '42501'));
      let seen = await as('clientA', preview);
      eq(seen.allowed, false); eq(seen.blockers.join(), 'signed_contract,payment'); eq(seen.lots.length > 0, true);
      await as('clientA', () => rejects(cancel, '23514', 'award_signed_contract'));
      eq(await one('select active from public.award_items where id=$1', [item.id]), true);
      eq(await one('select count(*)::int from public.award_cancellations where award_item_id=$1', [item.id]), 0);

      await db.query(`insert into public.work_contract_events(contract_id,actor_id,actor_role,event_type,reason)
        select id,$2,'client','withdrawn','Fin du contrat' from public.work_contracts where award_id=$1 and dao_private.work_contract_state(id)='confirmed'`, [item.award_id, U.clientA]);
      seen = await as('clientA', preview); eq(seen.blockers.join(), 'payment');
      await as('clientA', () => rejects(cancel, '23514', 'award_payment'));

      await db.query(`insert into public.lot_payment_events(project_id,award_item_id,payment_id,actor_id,actor_role,event_type)
        select project_id,award_item_id,id,$2,'client','cancelled' from public.lot_payments where award_item_id=$1
        and dao_private.lot_payment_state(id) in ('declared','confirmed','disputed')`, [item.id, U.clientA]);
      seen = await as('clientA', preview); eq(seen.allowed, true); eq(seen.blockers.length, 0);
      eq((await as('clientA', cancel)).status, 'cancelled');
      eq((await as('clientA', preview)).allowed, false, 'already cancelled ');
    } finally { await db.exec('rollback'); }
  });
}
