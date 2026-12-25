// #213 — L'avis s'ouvre sur un travail réellement enregistré, pas sur une avance ni un brouillon ; une seule invitation par chantier.
import { randomUUID } from 'node:crypto';

export async function reviewsRealWorksCases(db, test, { U, as }) {
  const eq = (a, b, label = '') => { if (a !== b) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const rejects = async (fn, code) => {
    await db.exec('savepoint refused');
    try { await fn(); } catch (e) { eq(e.code, code, `[${e.message}] `); await db.exec('rollback to savepoint refused'); return; }
    throw Error('Unexpected success');
  };
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const text = 'Travail soigné, équipe ponctuelle et chantier laissé propre.';

  await test('reviews: recorded works open the review, notifications reach only the right party and only once', async () => {
    await db.exec('begin');
    try {
      const lot = (await db.query(`select ai.id, ai.project_id, ai.request_id, ai.contractor_id from public.award_items ai
        join public.awards a on a.id=ai.award_id join public.contractor_profiles cp on cp.id=ai.contractor_id join public.projects p on p.id=ai.project_id
        where ai.active and a.status in ('confirmed','contracting','contracted') and p.status<>'archived' and cp.user_id=$1 and p.client_id=$2 limit 1`, [U.proA, U.clientA])).rows[0];
      // Point de départ : chantier attribué, avancement jamais déclaré, aucun travail enregistré.
      await db.exec('set local session_replication_role=replica');
      await db.query('delete from public.site_log_evidence where project_id=$1', [lot.project_id]);
      await db.query('delete from public.site_client_observations where project_id=$1', [lot.project_id]);
      await db.query('delete from public.site_log_events where project_id=$1', [lot.project_id]);
      await db.query("update public.site_technical_inspections set status='withdrawn' where project_id=$1", [lot.project_id]);
      await db.query("update public.site_work_situations set status='draft' where project_id=$1", [lot.project_id]);
      await db.query("update public.projects set project_stage='not_started', confirmed_at=coalesce(confirmed_at,now()) where id=$1", [lot.project_id]);
      await db.exec('set local session_replication_role=origin');
      const mine = async () => (await as('clientA', () => one('select public.my_review_opportunities()'))).find(x => x.project_id === lot.project_id && x.contractor_id === lot.contractor_id);
      const submit = () => one('select public.submit_contractor_review($1,$2,$3::jsonb)', [lot.project_id, lot.contractor_id, JSON.stringify({ rating: 5, comment: text })]);
      const log = (kind, status, percent) => db.query(`insert into public.site_log_events(project_id,award_item_id,request_id,actor_id,event_kind,declared_status,progress_percent,note,idempotency_key,command_payload)
        values($1,$2,$3,$4,$5,$6,$7,'Point de chantier',$8,'{}'::jsonb)`, [lot.project_id, lot.id, lot.request_id, U.proA, kind, status, percent, `rev-${randomUUID()}`]);
      const sent = async (kind) => (await db.query('select user_id from public.notifications where kind=$1 and payload->>\'project_id\'=$2', [kind, lot.project_id])).rows.map(r => r.user_id);
      const visible = (who, kind) => as(who, () => one('select count(*)::int from public.notifications where kind=$1', [kind]));

      eq(await mine(), undefined, 'no works '); await as('clientA', () => rejects(submit, '42501'));
      await log('progress', 'not_started', 0); eq(await mine(), undefined, 'declared not started ');
      await log('progress', 'in_progress', 10);
      eq((await mine()).project_stage, 'started');
      for (const who of ['clientB', 'proB']) await as(who, () => rejects(submit, '42501'));

      // Clôture, réouverture, seconde clôture : une seule invitation, visible du seul Client.
      for (const stage of ['completed', 'in_progress', 'completed']) await db.query('update public.projects set project_stage=$2 where id=$1', [lot.project_id, stage]);
      eq((await sent('rating_invited')).join(), U.clientA); eq(await visible('clientA', 'rating_invited'), 1); eq(await visible('proA', 'rating_invited'), 0);

      const review = await as('clientA', submit); eq(review.status, 'published');
      await as('clientA', submit); // modification : pas de seconde notification
      eq((await sent('rating_received')).join(), U.proA); eq(await visible('proA', 'rating_received'), 1); eq(await visible('proB', 'rating_received'), 0);
      await as('proA', () => one('select public.respond_to_contractor_review($1,$2)', [review.id, 'Merci pour votre confiance.']));
      eq((await sent('rating_answered')).join(), U.clientA); eq(await visible('clientA', 'rating_answered'), 1);

      await as('clientA', () => one('select public.withdraw_contractor_review($1)', [review.id]));
      eq(await visible('proA', 'rating_received'), 0, 'withdrawn review '); eq(await visible('clientA', 'rating_answered'), 0, 'withdrawn review ');
      for (const who of ['clientA', 'proA']) await as(who, () => rejects(() => db.query('select dao_private.review_work_recorded($1,$2)', [lot.project_id, lot.contractor_id]), '42501'));
    } finally { await db.exec('rollback'); }
  });
}
