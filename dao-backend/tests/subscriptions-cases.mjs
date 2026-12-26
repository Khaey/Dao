// Abonnements : éteints par défaut, limites sur les nouvelles actions seulement, virement confirmé par l'Admin, rien n'est coupé sans lui.
import { randomUUID } from 'node:crypto';

export async function subscriptionsCases(db, test, { U, C, gov }) {
  const eq = (a, b, label = '') => { if (a !== b) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const rejects = async (fn, code, hint) => { await db.exec('savepoint refused'); try { await fn(); } catch (e) { await db.exec('rollback to savepoint refused'); eq(e.code, code, `[${e.message}] `); if (hint) eq(e.hint, hint, `[${e.message}] `); return; } throw Error('Unexpected success'); };
  // Rôle et identité posés dans la transaction : le retour au point de reprise les annule aussi après un refus.
  const as = async (who, fn) => { await db.exec(`set local role authenticated; select set_config('request.jwt.claim.sub','${U[who]}',true)`); const r = await fn(); await db.exec('reset role'); return r; };
  const isolated = (name, fn) => test(`subscriptions: ${name}`, async () => { await db.exec('begin'); try { await fn(); } finally { await db.exec('rollback'); } });
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const key = () => `sub-${randomUUID()}`;
  const mine = who => as(who, () => one('select public.subscription_mine_v1()'));
  const profile = async (who, name) => (await mine(who)).profiles.find(p => p.profile === name);
  const cmd = (who, action, input, k = key()) => as(who, () => one('select public.subscription_command_v1($1,$2::jsonb,$3)', [action, JSON.stringify(input), k]));
  const admin = (action, input, k = key(), who = 'admin') => as(who, () => one('select public.subscription_admin_command_v1($1,$2::jsonb,$3)', [action, JSON.stringify(input), k]));
  const rules = { enabled: true, trialDays: 30, reminderDays: 7, graceDays: 15, accountHolder: 'D.A.O.', rib: '10006035183598478831' };
  const open = async (...charged) => { await admin('set_rules', rules); for (const p of charged) await admin('set_profile', { profile: p, charged: true }); };
  const inDays = n => one(`select ((now() at time zone 'Africa/Tunis')::date + $1::int)::text`, [n]);
  // Insertion sous l'identité du Client sans passer par la RLS : le déclencheur est le seul point testé.
  const create = async who => { await db.query(`select set_config('request.jwt.claim.sub',$1,true)`, [U[who]]); return one('insert into public.projects(client_id) values($1) returning id', [U[who]]); };
  const pro = { profile: 'contractor', plan: 'pro' };
  const pay = { ...pro, months: 3, amountMillimes: '117000' };

  await isolated('off by default: no limit, no menu entry, no account shown', async () => {
    const all = await mine('clientA'); eq(all.profiles.length > 0, true);
    for (const p of all.profiles) { eq(p.charged, false); eq(p.account, null); eq(p.canTry, false); }
    eq(await as('clientA', () => one('select public.subscription_menu_v1()')), false);
    await create('clientA'); await create('clientA');
    await rejects(() => cmd('proA', 'declare_payment', pay), '23514', 'subscription_closed');
    await rejects(() => cmd('proA', 'start_trial', pro), '23514', 'subscription_closed');
  });

  await isolated('only the Admin reads and changes the settings', async () => {
    for (const who of ['clientA', 'proA']) {
      await rejects(() => as(who, () => one('select public.subscription_admin_v1()')), '42501');
      await rejects(() => admin('set_rules', rules, key(), who), '42501');
      await rejects(() => as(who, () => one('select dao_private.subscription_limit($1,$2)', [U[who], 'client'])), '42501');
      await rejects(() => as(who, () => one('select count(*) from dao_private.subscription_payments')), '42501');
    }
    await rejects(() => admin('set_rules', { ...rules, rib: '10006035183598478832' }), '23514');
    await rejects(() => admin('set_rules', { ...rules, rib: null }), '23514');
    await rejects(() => admin('set_profile', { profile: 'supplier', charged: true }), '23514');
    await rejects(() => admin('set_plan', { ...pro, priceMillimes: '0' }), '23514');
    eq((await admin('set_plan', { ...pro, priceMillimes: '45000' })).profiles[0].plans.find(p => p.plan === 'pro').priceMillimes, '45000');
    eq((await profile('proA', 'contractor')).plans.some(p => p.plan === 'company'), false, 'unbuilt plan hidden ');
  });

  await isolated('a free Client keeps every project and only a new one needs a plan', async () => {
    await open('client');
    const before = (await profile('clientA', 'client')).used; eq(before > 1, true);
    await rejects(() => create('clientA'), 'P0001', 'subscription_limit');
    eq((await profile('clientA', 'client')).used, before, 'nothing removed ');
    await db.query(`update public.projects set status='archived' where client_id=$1`, [U.clientA]);
    const first = await create('clientA'); await rejects(() => create('clientA'), 'P0001', 'subscription_limit');
    await db.query(`insert into public.project_closure_events(project_id,actor_id,event_type,remaining) values($1,$2,'closed','{}')`, [first, U.clientA]);
    await create('clientA');
    // Un chantier ouvert par quelqu'un d'autre n'est jamais refusé.
    await db.query(`select set_config('request.jwt.claim.sub',$1,true)`, [U.proB]); await db.query('insert into public.projects(client_id) values($1)', [U.clientA]);
    await cmd('clientA', 'start_trial', { profile: 'client', plan: 'pro' }); await create('clientA');
  });

  await isolated('a free Artisan is limited on new public offers, never on invitations or revisions', async () => {
    await open('contractor'); await admin('set_plan', { profile: 'contractor', plan: 'free', limit: 1 });
    const offer = async (visibility, invited = false) => {
      const p = await one('insert into public.projects(client_id) values($1) returning id', [U.clientB]);
      const v = await one(`insert into public.project_versions(project_id,version_no,title,description,governorate_id,status) values($1,1,'T','T',$2,'approved') returning id`, [p, gov]);
      const pub = await one(`insert into public.publications(project_id,project_version_id,visibility,safe_title,safe_description,governorate_id) values($1,$2,$3,'T','T',$4) returning id`, [p, v, visibility, gov]);
      if (invited) await db.query(`insert into public.publication_recipients(publication_id,contractor_id,source) values($1,$2,'invitation')`, [pub, C.proB]);
      const bid = await one('insert into public.bids(project_id,contractor_id) values($1,$2) returning id', [p, C.proB]);
      const version = n => one(`insert into public.bid_versions(bid_id,project_id,version_no,contractor_id,publication_id,expires_at) values($1,$2,$3,$4,$5,now()+interval '9 days') returning id`, [bid, p, n, C.proB, pub]);
      return { version, send: async n => { const id = await version(n); await db.query(`update public.bid_versions set status='superseded' where bid_id=$1 and status='submitted'`, [bid]); await db.query(`update public.bid_versions set status='submitted',submitted_at=now() where id=$1`, [id]); } };
    };
    const used = (await profile('proB', 'contractor')).used;
    await admin('set_plan', { profile: 'contractor', plan: 'free', limit: used + 1 });
    const first = await offer('public'); await first.send(1); await first.send(2);
    eq((await profile('proB', 'contractor')).used, used + 1, 'revision counted once ');
    const second = await offer('public'); await rejects(() => second.send(1), 'P0001', 'subscription_limit');
    await (await offer('targeted', true)).send(1); await (await offer('public', true)).send(1);
    await cmd('proB', 'start_trial', pro); await second.send(1);
  });

  await isolated('a transfer opens the plan only once the Admin confirms it', async () => {
    await open('contractor');
    eq(await as('proA', () => one('select public.subscription_menu_v1()')), true);
    const start = await profile('proA', 'contractor'); eq(start.account.rib, rules.rib);
    await rejects(() => cmd('proA', 'declare_payment', { ...pay, amountMillimes: '1' }), '23514', 'subscription_changed');
    await rejects(() => cmd('proA', 'declare_payment', { ...pay, plan: 'company' }), '22023');
    await rejects(() => cmd('clientB', 'declare_payment', pay), '42501');
    const k = key(); await cmd('proA', 'declare_payment', pay, k); await cmd('proA', 'declare_payment', pay, k);
    await rejects(() => cmd('proA', 'declare_payment', pay), '23514', 'subscription_changed');
    let p = await profile('proA', 'contractor'); eq(p.payments.length, 1); eq(p.payments[0].reference, start.account.reference); eq(p.current, null, 'not open yet ');
    const row = (await as('admin', () => one('select public.subscription_admin_v1()'))).rows.find(r => r.userId === U.proA); eq(row.pending.amountMillimes, '117000');
    await rejects(() => admin('reject', { paymentId: row.pending.id }), '22023');
    await admin('reject', { paymentId: row.pending.id, reason: 'Montant non reçu' });
    p = await profile('proA', 'contractor'); eq(p.payments[0].reason, 'Montant non reçu'); eq(p.account.reference === start.account.reference, false, 'new reference ');
    const year = await cmd('proA', 'declare_payment', { ...pro, months: 12, amountMillimes: '390000' });
    const paymentId = year.profiles.find(x => x.profile === 'contractor').payments[0].id, ck = key();
    const done = await admin('confirm', { paymentId }, ck); eq((await admin('confirm', { paymentId }, ck)).receivedMillimes, done.receivedMillimes, 'replay ');
    eq(done.receivedMillimes, '390000'); await rejects(() => admin('confirm', { paymentId }), '23514', 'subscription_changed');
    p = await profile('proA', 'contractor'); eq(p.current.state, 'paid'); eq(p.current.endsOn, await one(`select (((now() at time zone 'Africa/Tunis')::date + interval '12 months')::date)::text`));
    eq(p.canTry, false);
    const seen = await as('proA', async () => (await one('select public.my_notifications_s2(50,null,null,false,false)')).rows.filter(n => String(n.kind).startsWith('subscription_')).map(n => n.kind).sort().join());
    eq(seen, 'subscription_confirmed,subscription_rejected');
  });

  await isolated('an overdue plan stays open until the Admin decides; one reminder before the end', async () => {
    await open('contractor'); await cmd('proA', 'start_trial', pro);
    await rejects(() => cmd('proA', 'start_trial', pro), '23514', 'subscription_trial_used');
    const ends = async (n, state) => { await db.query(`update dao_private.subscriptions set ends_on=$1 where user_id=$2`, [await inDays(n), U.proA]); eq((await profile('proA', 'contractor')).current.state, state); };
    const limit = () => one(`select dao_private.subscription_limit($1,'contractor')`, [U.proA]);
    await ends(30, 'trial'); await ends(-1, 'grace'); await ends(-15, 'grace'); await ends(-16, 'late'); eq(await limit(), null, 'still open ');
    await admin('extend', { userId: U.proA, profile: 'contractor', days: 15 }); eq((await profile('proA', 'contractor')).current.endsOn, await inDays(15));
    await ends(5, 'ending');
    await rejects(() => as('proA', () => one('select public.send_subscription_reminders()')), '42501');
    const sent = () => one(`select count(*)::int from public.notifications where user_id=$1 and kind='subscription_ending'`, [U.proA]);
    await one('select public.send_subscription_reminders()'); await one('select public.send_subscription_reminders()'); eq(await sent(), 1);
    await rejects(() => admin('end', { userId: U.proA, profile: 'contractor' }), '22023');
    await admin('end', { userId: U.proA, profile: 'contractor', reason: 'Virement jamais reçu' });
    const p = await profile('proA', 'contractor'); eq(p.current, null); eq(p.canTry, false, 'one trial only '); eq(await limit(), 3);
    await rejects(() => db.query('delete from dao_private.subscription_events'), '42501');
  });

  await isolated('technical missions: limit on a new acceptance, local representative always free', async () => {
    await open('engineering'); await admin('set_plan', { profile: 'engineering', plan: 'free', limit: 1 });
    await db.query('insert into public.engineering_professionals(user_id) values($1) on conflict do nothing', [U.general]);
    await db.query(`insert into public.engineering_qualifications(user_id,specialty,declared_label) values($1,'architecture','Architecte')`, [U.general]);
    await db.query(`update public.engineering_mandates set status='completed',closed_at=now() where professional_id=$1 and status='active'`, [U.general]);
    const target = await one('insert into public.projects(client_id) values($1) returning id', [U.clientB]);
    const mandate = kind => one(`insert into public.engineering_mandates(project_id,professional_id,issued_by,responsibility,capabilities,mandate_kind) values($1,$2,$3,$4,array['view_technical_scope'],$5) returning id`,
      [target, U.general, U.clientB, kind === 'local_representative' ? 'local_representative' : 'architect', kind]);
    const accept = id => db.query(`update public.engineering_mandates set status='active',responded_at=now() where id=$1`, [id]);
    await accept(await mandate('technical')); await accept(await mandate('local_representative'));
    const next = await mandate('technical'); await rejects(() => accept(next), 'P0001', 'subscription_limit');
  });
}
