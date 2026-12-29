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
    const claim = () => one('select public.push_claim_v1(20)');
    await as('clientA', () => rejects(claim, '42501'));
    await db.query("insert into dao_private.push_preferences(user_id,quiet) values($1,false)", [U.clientA]);
    eq((await claim()).length, 0, 'photos wait for a calm moment ');
    await db.query("update dao_private.push_queue set created_at=now()-interval '3 minutes'");
    const [alert, ...others] = await claim();
    eq(others.length, 0); eq(alert.kind, 'site_photo'); eq(alert.photos, 1); eq(alert.note, 'Seuil posé'); eq(alert.subscriptions.length, 1); eq(alert.sourceId, event); eq(alert.targetId, lot.project_id);
    eq((await claim()).length, 0, 'sent once ');
    await as('proA', () => db.query('select public.push_unsubscribe_v1($1)', [phone])); // Pas son téléphone.
    eq(await one('select count(*)::int from dao_private.push_subscriptions'), 1);
    await as('clientB', () => subscribe(phone, 'ar')); eq(await one('select user_id from dao_private.push_subscriptions'), U.clientB);
    eq((await one("select public.push_identity_v1('pub','priv')")).publicKey, 'pub'); eq((await one("select public.push_identity_v1('autre','autre')")).privateKey, 'priv');
    await as('clientB', () => db.query('select public.push_unsubscribe_v1($1)', [phone])); eq(await one('select count(*)::int from dao_private.push_subscriptions'), 0);
  });

  await isolated('phone alerts: every bell notification leaves once, only while its owner may still read it', async () => {
    const claim = () => one('select public.push_claim_v1(50)');
    const subscribe = who => as(who, () => db.query('select public.push_subscribe_v1($1,$2,$3,$4)', [`https://fcm.googleapis.com/fcm/send/${who}`, 'B'.repeat(87), 'a'.repeat(22), 'fr']));
    const emit = async (user, kind, payload) => { await db.query("select set_config('request.jwt.claim.sub','',true)"); return one('insert into public.notifications(user_id,kind,event_key,payload) values($1,$2,$3,$4) returning id', [user, kind, key(), { project_id: lot.project_id, ...payload }]); };
    await db.query('delete from dao_private.push_subscriptions'); await db.query('delete from dao_private.push_queue');
    for (const who of ['clientA', 'proA', 'admin']) await db.query('insert into dao_private.push_preferences(user_id,quiet) values($1,false)', [U[who]]);
    await emit(U.clientA, 'rating_invited', { workspace: 'client' }); eq(await one('select count(*)::int from dao_private.push_queue'), 0, 'no phone, no queue ');
    for (const who of ['clientA', 'proA', 'admin']) await subscribe(who);

    // Offre reçue : dans la cloche du Client et sur son téléphone, jamais chez un concurrent.
    const bid = (await db.query("select v.id, v.publication_id from public.bid_versions v join public.bid_items i on i.bid_version_id=v.id join public.award_items a on a.bid_item_id=i.id where a.id=$1", [lot.id])).rows[0];
    await emit(U.clientA, 'bid_received', { workspace: 'client', publication_id: bid.publication_id, bid_version_id: bid.id });
    const [offer] = await claim();
    eq(await one("select coalesce(current_setting('request.jwt.claim.sub',true),'')"), '', 'the server identity is restored ');
    eq(offer.kind, 'bid_received'); eq(offer.targetId, bid.publication_id ?? lot.project_id); eq(offer.sourceId, bid.publication_id ? null : bid.id, 'private offer '); eq(typeof offer.projectTitle, 'string');
    eq((await as('clientA', () => one('select public.my_notifications_s2(50,null,null,false,false)'))).rows.find(n => n.kind === 'bid_received').target_id, bid.publication_id ?? lot.project_id);

    // Déjà lue, plus autorisée, ou trop ancienne : rien ne part, et rien ne reste en file.
    const read = await emit(U.clientA, 'bid_received', { workspace: 'client', publication_id: bid.publication_id, bid_version_id: bid.id });
    await db.query('update public.notifications set read_at=now() where id=$1', [read]);
    await emit(U.clientA, 'bid_received', { workspace: 'client', publication_id: bid.publication_id, bid_version_id: randomUUID() });
    await emit(U.proB, 'bid_received', { workspace: 'client', publication_id: bid.publication_id, bid_version_id: bid.id });
    await emit(U.clientA, 'bid_received', { workspace: 'client', publication_id: bid.publication_id, bid_version_id: bid.id });
    await db.query("update dao_private.push_queue set created_at=now()-interval '2 hours' where created_at=(select max(created_at) from dao_private.push_queue)");
    eq(await one('select count(*)::int from dao_private.push_queue'), 3, 'queued ');
    eq((await claim()).length, 0); eq(await one('select count(*)::int from dao_private.push_queue'), 0);

    // Une notification en erreur ne retient pas les autres et ne revient pas.
    await db.exec('savepoint broken');
    const broken = await emit(U.clientA, 'rating_invited', { workspace: 'client' }); await emit(U.clientA, 'bid_received', { workspace: 'client', publication_id: bid.publication_id, bid_version_id: bid.id });
    await db.exec(`alter function dao_private.push_allowed(public.notifications) rename to push_allowed_real;
      create function dao_private.push_allowed(n public.notifications) returns boolean language plpgsql as $$ begin if n.id='${broken}' then perform 1/0; end if; return dao_private.push_allowed_real(n); end; $$;`);
    eq((await claim()).map(x => x.kind).join(), 'bid_received'); eq(await one('select count(*)::int from dao_private.push_queue'), 0, 'broken line removed ');
    await db.exec('rollback to broken');

    // Deux activités : l'alerte de l'autre espace part aussi.
    await db.query("insert into public.user_roles(user_id,role) values($1,'client') on conflict do nothing", [U.proA]);
    await db.query("update public.profiles set last_workspace='client' where user_id=$1", [U.proA]);
    await emit(U.proA, 'contract_received', { workspace: 'contractor' }); eq((await claim()).length, 1, 'other workspace ');
    await db.query("update public.account_states set status='suspended' where user_id=$1", [U.proA]);
    if (!await one('select dao_private.account_active($1)', [U.proA])) { await emit(U.proA, 'contract_received', { workspace: 'contractor' }); eq((await claim()).length, 0, 'suspended '); }

    // Assistance : l'équipe reçoit la demande, le demandeur reçoit la réponse.
    const ticket = await as('clientA', () => one("select public.create_support_ticket('Mon compte','account','Bonjour',null,null,null,$1)", [`ticket-${randomUUID()}`]));
    const [request, ...none] = await claim(); eq(request.kind, 'support_request'); eq(none.length, 0); eq(request.subscriptions[0].endpoint.endsWith('admin'), true); eq(request.targetId, ticket.id);
    await db.query("update public.support_reads set read_at=now()-interval '1 minute' where ticket_id=$1", [ticket.id]); // Tout le test tient dans une seule transaction.
    await as('admin', () => one('select public.reply_support_ticket($1,$2,$3)', [ticket.id, 'Bonjour, nous regardons.', `reponse-${randomUUID()}`]));
    const [answer] = await claim(); eq(answer.kind, 'support_reply'); eq(answer.subject, 'Mon compte'); eq(answer.subscriptions[0].endpoint.endsWith('clientA'), true);
  });

  await isolated('phone alerts: personal choices, quiet nights, grouped photos and one single reminder', async () => {
    const claim = () => one('select public.push_claim_v1(50)');
    const prefs = (muted, quiet) => one('select public.push_preferences_update_v1($1,$2)', [muted, quiet]);
    const emit = async (user, kind, payload = {}, at = null) => { await db.query("select set_config('request.jwt.claim.sub','',true)"); const id = await one('insert into public.notifications(user_id,kind,event_key,payload,created_at) values($1,$2,$3,$4,coalesce($5::timestamptz,now())) returning id', [user, kind, key(), { project_id: lot.project_id, workspace: 'client', ...payload }, at]); if (at) await db.query('update dao_private.push_queue set created_at=$2 where notification_id=$1', [id, at]); return id; };
    await db.query('delete from dao_private.push_subscriptions'); await db.query('delete from dao_private.push_queue');
    await as('clientA', () => db.query('select public.push_subscribe_v1($1,$2,$3,$4)', ['https://fcm.googleapis.com/fcm/send/x', 'B'.repeat(87), 'a'.repeat(22), 'fr']));
    // Les offres du jeu d'essai ont la même date d'envoi : prendre celle que le rappel tient pour la dernière, pas une au hasard.
    const bid = (await db.query("select l.id, l.publication_id from public.bid_versions v join public.bid_items i on i.bid_version_id=v.id join public.award_items a on a.bid_item_id=i.id join public.bid_versions l on l.project_id=v.project_id and l.publication_id is not distinct from v.publication_id and l.status='submitted' where a.id=$1 order by l.submitted_at desc, l.id desc limit 1", [lot.id])).rows[0];
    const offer = { publication_id: bid.publication_id, bid_version_id: bid.id };

    // Choix : tout est actif au départ ; une famille coupée ne part plus, la cloche garde la notification.
    await as('clientA', async () => {
      const first = await one('select public.push_preferences_v1()'); eq(first.muted.length, 0); eq(first.quiet, true); eq(`${first.quietFrom}-${first.quietUntil}`, '21-7');
      await rejects(() => prefs(['autre'], true), '22023'); await rejects(() => prefs(null, true), '22023'); await rejects(() => db.query('select * from dao_private.push_preferences'), '42501');
      eq((await prefs(['offres', 'offres'], false)).muted.join(), 'offres');
    });
    await emit(U.clientA, 'bid_received', offer); eq((await claim()).length, 0, 'muted family '); eq(await one('select count(*)::int from dao_private.push_queue'), 0);
    eq((await as('clientA', () => one('select public.my_notifications_s2(50,null,null,false,false)'))).rows[0].kind, 'bid_received', 'still in the bell ');
    await as('clientA', () => prefs([], false));

    // Photos envoyées d'affilée : une alerte, avec leur nombre total.
    for (let n = 0; n < 3; n += 1) { let doc; await as('proA', async () => { doc = await upload(); }); await check(doc.documentId, 'approve'); await as('proA', () => entry([doc.documentId], { note: `Photo ${n}` })); }
    eq((await claim()).length, 0); await db.query("update dao_private.push_queue set created_at=now()-interval '3 minutes'");
    const photos = await claim(); eq(photos.length, 1, 'grouped '); eq(photos[0].photos, 3); eq(photos[0].grouped, true); eq(await one('select count(*)::int from dao_private.push_queue'), 0);

    // La nuit : l'alerte attend ; le matin, plus de trois alertes n'en font qu'une.
    const due = at => one("select to_char(dao_private.push_due($1::timestamptz,21,7) at time zone 'Africa/Tunis','DD HH24:MI')", [at]);
    eq(await due('2026-12-29 20:59+01'), '29 20:59'); eq(await due('2026-12-29 21:00+01'), '30 07:00'); eq(await due('2026-12-30 03:00+01'), '30 07:00'); eq(await due('2026-12-30 07:00+01'), '30 07:00');
    eq(await one("select dao_private.push_due(now(),5,5)=now()"), true, 'no quiet hours ');
    const hour = await one("select extract(hour from now() at time zone 'Africa/Tunis')::int"), set = (name, value) => db.query('update dao_private.setting_definitions set default_value=to_jsonb($2::int) where key=$1', [`notifications.quiet_${name}_hour`, (value + 24) % 24]);
    await as('clientA', () => prefs([], true));
    await set('from', hour - 2); await set('until', hour + 2);
    await emit(U.clientA, 'bid_received', offer); eq((await claim()).length, 0, 'night '); eq(await one('select count(*)::int from dao_private.push_queue'), 1, 'kept ');
    await db.query('delete from dao_private.push_queue'); await set('until', hour);
    const night = await one("select date_trunc('hour',now())-interval '30 minutes'");
    for (let n = 0; n < 3; n += 1) await emit(U.clientA, 'bid_received', offer, night);
    eq((await claim()).length, 3, 'three stay apart ');
    for (let n = 0; n < 4; n += 1) await emit(U.clientA, 'bid_received', offer, night);
    const [morning, ...more] = await claim(); eq(more.length, 0); eq(morning.kind, 'night_summary'); eq(morning.count, 4); eq(morning.subscriptions.length, 1);

    // Rappel : une seule fois, seulement si la réponse manque encore.
    await as('clientA', () => prefs([], false)); await db.query('delete from public.notifications where user_id=$1', [U.clientA]);
    const remind = () => one('select public.send_answer_reminders()');
    await as('clientA', () => rejects(remind, '42501'));
    const answered = await emit(U.clientA, 'bid_received', offer, await one("select now()-interval '3 days'")); eq(await remind(), 0, 'lot already awarded ');
    await db.exec('alter table public.award_items disable trigger user'); await db.query('update public.award_items set active=false where project_id=$1', [lot.project_id]); await db.exec('alter table public.award_items enable trigger user');
    await db.query('update public.notifications set read_at=now() where id=$1', [answered]); await db.query('delete from dao_private.push_queue');
    const recent = await emit(U.clientA, 'bid_received', offer); await db.query('delete from dao_private.push_queue');
    eq(await remind(), 1, 'one reminder '); eq(await remind(), 0, 'never twice '); eq(await one('select reminded_at is null from public.notifications where id=$1', [recent]), true, 'too recent ');
    const [again] = await claim(); eq(again.id, answered); eq(again.reminder, true);
    const row = (await as('clientA', () => one('select public.my_notifications_s2(50,null,null,true,false)'))).rows.find(n => n.id === answered); eq(row.reminded, true, 'unread again '); eq(typeof row.project_title, 'string');
  });
}
