// #926 — Carnet sur téléphone : photo directe de l'Artisan titulaire, réponse du Client, alertes réservées au serveur.
import { randomUUID } from 'node:crypto';

export async function sitePhotoJournalCases(db, test, { U, as }) {
  const eq = (a, b, label = '') => { if (a !== b) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const rejects = async (fn, code, hint) => { await db.exec('savepoint s'); try { await fn(); } catch (e) { eq(e.code, code, `[${e.message}] `); if (hint) eq(e.hint, hint, `[${e.message}] `); await db.exec('rollback to s'); return; } throw Error('Unexpected success'); };
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const lot = (await db.query(`select ai.id, ai.project_id, ai.request_id from public.award_items ai join public.awards a on a.id=ai.award_id join public.contractor_profiles cp on cp.id=ai.contractor_id
    join public.projects p on p.id=ai.project_id
    where ai.active and a.status<>'cancelled' and p.status<>'archived' and p.confirmed_at is not null and cp.user_id=$1 and p.client_id=$2 order by ai.created_at limit 1`, [U.proA, U.clientA])).rows[0];
  const key = () => `photo-${randomUUID()}`;
  const upload = (k = key(), mime = 'image/jpeg', size = 1000, item = lot.id) => one('select public.site_photo_upload_v1($1,$2,$3,$4)', [item, mime, size, k]);
  const check = (id, step, who = U.proA) => one('select public.site_photo_check_v1($1,$2,$3)', [id, who, step]);
  const entry = (docs, o = {}, k = key()) => one('select public.site_photo_entry_v1($1,$2,$3,$4,$5::uuid[],$6)', [lot.id, o.note ?? 'Salle de bain terminée', o.place ?? null, o.percent ?? null, docs, k]);
  const read = (event = null) => one('select public.site_photo_journal_v1($1,$2,null,null,20)', [lot.project_id, event]);
  const observe = (event, outcome, reason) => one('select public.record_site_observation($1,$2,$3,$4)', [event, outcome, reason, key()]);
  const reply = (id, body) => one('select public.site_observation_reply_v1($1,$2)', [id, body]);
  const steps = async () => JSON.stringify([await one('select count(*)::int from public.lot_payments'), await one('select status from public.projects where id=$1', [lot.project_id]), await one('select count(*)::int from public.contracts')]);
  const isolated = (name, fn) => test(name, async () => { await db.exec('begin'); try { await db.query("update public.project_requests set status='awarded' where id=$1", [lot.request_id]); await fn(); } finally { await db.exec('rollback'); } });

  await isolated('site photo: the awarded contractor alone sends photos, even outside the project team', async () => {
    await db.query('delete from public.project_members where project_id=$1 and user_id=$2', [lot.project_id, U.proA]);
    for (const who of ['clientA', 'clientB', 'proB', 'admin']) await as(who, () => rejects(() => upload(), '42501'));
    let doc; const k = key();
    await as('proA', async () => {
      for (const bad of [['application/pdf', 10], ['image/jpeg', 0], ['image/jpeg', 10485761]]) await rejects(() => upload(key(), ...bad), '22023', 'photo_file');
      doc = await upload(k); eq((await upload(k)).documentId, doc.documentId, 'replay '); eq(doc.status, 'quarantined');
      await rejects(() => upload(k, 'image/jpeg', 999), '22023');
      await rejects(() => entry([doc.documentId]), '42501'); // Pas encore contrôlée par le serveur.
      await rejects(() => check(doc.documentId, 'approve'), '42501');
    });
    await rejects(() => check(doc.documentId, 'approve', U.proB), '42501');
    eq((await check(doc.documentId, 'read')).path, doc.path); eq((await check(doc.documentId, 'approve')).status, 'approved'); eq((await check(doc.documentId, 'approve')).status, 'approved', 'replay ');
    const sent = key(); let made;
    await as('proA', async () => {
      for (const bad of [{ note: 'x' }, { percent: 101 }, { place: 'x'.repeat(81) }]) await rejects(() => entry([doc.documentId], bad), '22023');
      await rejects(() => entry([]), '22023');
      await rejects(() => entry([randomUUID()]), '42501');
      made = await entry([doc.documentId], { place: 'Salle de bain', percent: 90 }, sent);
      eq((await entry([doc.documentId], { place: 'Salle de bain', percent: 90 }, sent)).id, made.id, 'replay ');
      const mine = await read(); eq(mine.role, 'contractor'); eq(mine.entries[0].photos.length, 1, 'own photo outside the team ');
    });
    const seen = await as('clientA', () => read(made.id));
    eq(seen.role, 'client'); eq(seen.entries.length, 1); eq(seen.entries[0].percent, 90); eq(seen.entries[0].place, 'Salle de bain'); eq(seen.entries[0].photos[0].documentId, doc.documentId);
    eq(seen.lots.find(l => l.awardItemId === lot.id).percent, 90); eq(seen.lots.find(l => l.awardItemId === lot.id).places[0], 'Salle de bain');
    eq(typeof seen.entries[0].previousPercent, 'number'); eq('idempotencyKey' in seen.entries[0], false);
    eq(await as('clientA', () => one('select count(*)::int from public.documents where id=$1', [doc.documentId])), 1, 'client opens the photo ');
    for (const who of ['clientB', 'proB', 'admin']) await as(who, () => rejects(() => read(), '42501'));
    eq(await as('proB', () => one('select count(*)::int from public.documents where id=$1', [doc.documentId])), 0, 'a competitor never sees it ');
    await rejects(() => db.query("update public.site_log_events set place='Ailleurs' where id=$1", [made.id]), '23514');
  });

  await isolated('site photo: seen, question, report and one reply, without any legal or financial effect', async () => {
    const before = await steps(); let made;
    await as('proA', async () => { made = await upload(); }); await check(made.documentId, 'approve');
    const event = (await as('proA', () => entry([made.documentId]))).id;
    let question;
    await as('proA', () => rejects(() => observe(event, 'acknowledged', null), '42501'));
    await as('clientA', async () => {
      await rejects(() => observe(event, 'question', 'x'), '22023'); await rejects(() => observe(event, null, null), '22023');
      await observe(event, 'acknowledged', null); question = (await observe(event, 'question', 'Quel joint avez-vous posé ?')).id;
      await rejects(() => reply(question, 'Je réponds'), '42501');
    });
    await as('proB', () => rejects(() => reply(question, 'Je réponds'), '42501'));
    const seen = (await db.query('select id from public.site_client_observations where event_id=$1 and outcome=$2', [event, 'acknowledged'])).rows[0].id;
    await as('proA', async () => {
      await rejects(() => reply(seen, 'Merci'), '22023');
      await reply(question, 'Un joint gris clair.'); await reply(question, 'Un joint gris clair.');
      await rejects(() => reply(question, 'Autre réponse'), '23514', 'reply_exists');
    });
    const view = (await as('clientA', () => read(event))).entries[0];
    eq(view.observations.find(o => o.id === question).reply.body, 'Un joint gris clair.');
    eq(view.previousPercent, null); eq(await steps(), before, 'no side effect ');
    const list = who => as(who, () => one('select public.my_notifications_s2(50,null,null,false,false)'));
    const kinds = async who => (await list(who)).rows.filter(n => n.source_id === event).map(n => n.kind).sort().join();
    eq(await kinds('clientA'), 'site_photo,site_photo_reply'); eq(await kinds('proA'), 'site_photo_question'); eq(await kinds('proB'), '');
  });

  await isolated('phone alerts: one phone follows its last account, and only the server reads subscriptions', async () => {
    const p256dh = 'B'.repeat(87), auth = 'a'.repeat(22), phone = 'https://fcm.googleapis.com/fcm/send/abc';
    const subscribe = (endpoint = phone, language = 'fr') => db.query('select public.push_subscribe_v1($1,$2,$3,$4)', [endpoint, p256dh, auth, language]);
    let made; await as('proA', async () => { made = await upload(); }); await check(made.documentId, 'approve');
    await as('clientA', async () => { await subscribe(); await rejects(() => subscribe('http://exemple.test'), '23514'); await rejects(() => subscribe(phone, 'xx'), '23514');
      await rejects(() => db.query('select * from dao_private.push_subscriptions'), '42501'); await rejects(() => db.query("select public.push_identity_v1(null,null)"), '42501'); });
    const event = (await as('proA', () => entry([made.documentId], { note: 'Seuil posé' }))).id;
    const alert = await one('select public.push_alert_v1($1,$2)', [`site_photo:${event}`, U.proA]);
    eq(alert.photos, 1); eq(alert.note, 'Seuil posé'); eq(alert.subscriptions.length, 1); eq(alert.eventId, event);
    eq((await db.query('select public.push_alert_v1($1,$2) a', [`site_photo:${event}`, U.clientA])).rows[0].a, null, 'never to its author ');
    await as('proA', () => db.query('select public.push_unsubscribe_v1($1)', [phone])); // Pas son téléphone.
    eq(await one('select count(*)::int from dao_private.push_subscriptions'), 1);
    await as('clientB', () => subscribe(phone, 'ar')); eq(await one('select user_id from dao_private.push_subscriptions'), U.clientB);
    eq((await db.query('select public.push_alert_v1($1,$2) a', [`site_photo:${event}`, U.proA])).rows[0].a, null, 'the phone changed hands ');
    eq((await one("select public.push_identity_v1('pub','priv')")).publicKey, 'pub'); eq((await one("select public.push_identity_v1('autre','autre')")).privateKey, 'priv');
    await as('clientB', () => db.query('select public.push_unsubscribe_v1($1)', [phone])); eq(await one('select count(*)::int from dao_private.push_subscriptions'), 0);
  });
}
