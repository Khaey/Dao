import { randomBytes } from 'node:crypto';

// Rappel d'une invitation bientôt expirée, tel que le serveur l'appelle.
export async function invitationRemindersCases(db, test, { U, P, as }) {
  const eq = (a, b, label = '') => { if (a !== b) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const denied = async fn => { try { await fn(); } catch (e) { eq(e.code, '42501'); return; } throw Error('Unexpected success'); };
  const send = async () => (await db.query('select public.send_invitation_reminders() n')).rows[0].n;

  await test('invitation reminders: only the server sends them, once per invitation, in batches', async () => {
    for (const who of ['clientA', 'proA', 'admin']) await as(who, () => denied(send));
    await db.exec('begin');
    try {
      // Annulé avec la transaction : permet assez d'invitations pour dépasser un lot de 100.
      await db.exec('drop index public.project_one_pending_client_invitation_idx');
      const invite = hours => db.query(`insert into public.project_invitations(project_id,created_by,expected_role,recipient_email,recipient_name,token_hash,expires_at)
        values($1,$2,'client','clientb@example.invalid','Client B',$3,now()+make_interval(hours=>$4))`, [P, U.clientA, randomBytes(32).toString('hex'), hours]);
      const count = async () => Number((await db.query(`select count(*) n from public.notifications where kind='invitation_expiring' and user_id=$1`, [U.clientB])).rows[0].n);
      const before = await count();
      for (let i = 0; i < 101; i++) await invite(12);
      await invite(72);
      await db.exec('set local role service_role');
      eq(await send(), 101); eq(await send(), 0);
      await db.exec('reset role');
      eq(await count() - before, 101);
    } finally { await db.exec('rollback'); }
  });
}
