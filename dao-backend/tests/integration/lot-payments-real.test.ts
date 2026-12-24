import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

// #850 — cas de recette chiffré, vrais JWT sur la pile Supabase jetable : lot de 10 000 TND, avance de 2 100 TND
// en attente puis confirmée, avenant de 600 TND, situation technique de 4 000 TND, rejeu et confirmations concurrentes.
test('#850 lot payments: real JWT recipe, access refusals, replay and concurrency', async () => {
  const url = process.env.DAO_SUPABASE_URL!;
  assert.equal(url, 'http://127.0.0.1:54321', 'Only disposable Supabase is authorized');
  const key = process.env.DAO_SUPABASE_PUBLISHABLE_KEY!, secret = process.env.DAO_SUPABASE_SECRET_KEY!;
  assert.ok(key); assert.ok(secret);
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, secret, opts);
  const insert = async (table: string, data: any) => { const r = await admin.from(table).insert(data).select('*').single(); assert.ifError(r.error); return r.data; };
  const users: any = {};
  for (const role of ['client', 'clientB', 'pro', 'competitor', 'manager']) {
    const email = `pay-${role}-${randomUUID()}@example.invalid`, password = 'Pay!' + randomUUID();
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true }); assert.ifError(created.error);
    const db = createClient(url, key, opts); assert.ifError((await db.auth.signInWithPassword({ email, password })).error);
    const isPro = ['pro', 'competitor'].includes(role);
    assert.ifError((await db.rpc('initialize_my_account', { p_display_name: role, p_phone_e164: null, p_account_type: isPro ? 'contractor' : 'client', p_business_name: isPro ? role : null })).error);
    if (isPro) assert.ifError((await admin.from('contractor_profiles').update({ verification_status: 'verified' }).eq('user_id', created.data.user!.id)).error);
    if (role === 'manager') assert.ifError((await admin.from('user_roles').insert({ user_id: created.data.user!.id, role: 'dao_reviewer' })).error);
    users[role] = { db, id: created.data.user!.id };
  }
  const gov = (await admin.from('governorates').select('id').eq('code', 'E2E_TEST').single()).data!.id;
  const trade = (await admin.from('trades').select('id').eq('code', 'plumbing').single()).data!.id;
  const p = await insert('projects', { client_id: users.client.id });
  const v = await insert('project_versions', { project_id: p.id, version_no: 1, title: 'Versements ' + randomUUID(), description: 'safe', governorate_id: gov, status: 'approved' });
  const pub = await insert('publications', { project_id: p.id, project_version_id: v.id, visibility: 'public', safe_title: v.title, safe_description: 'safe', governorate_id: gov, project_type: 'renovation', published_at: new Date().toISOString() });
  const lot = await insert('project_requests', { project_id: p.id });
  const rv = await insert('project_request_versions', { project_id: p.id, request_id: lot.id, version_no: 1, title: 'Lot versements', scope: 'safe', trade_id: trade });
  const pr = await insert('publication_requests', { publication_id: pub.id, request_version_id: rv.id, safe_title: rv.title, safe_scope: 'safe', trade_id: trade });
  const rpc = async (who: string, name: string, args: any) => users[who].db.rpc(name, args);
  const draft = await rpc('pro', 'create_bid_draft', { p_publication_id: pub.id }); assert.ifError(draft.error);
  const item = await rpc('pro', 'upsert_bid_item', { p_publication_id: pub.id, p_version_id: draft.data.id, p_publication_request_id: pr.id, p_price_millimes: 10_000_000, p_duration_days: 2, p_inclusions: 'x', p_exclusions: null }); assert.ifError(item.error);
  const quote = await insert('bid_quote_lines', { bid_version_id: draft.data.id, bid_item_id: item.data.id, position: 1, designation: 'Travaux de plomberie', unit: 'u', quantity_milli: 10_000, unit_price_millimes: 1_000_000 });
  assert.ifError((await rpc('pro', 'submit_bid_version', { p_version_id: draft.data.id })).error);
  const awarded = await rpc('client', 'award_bid_item_atomic', { p_idempotency_key: randomUUID(), p_bid_item_id: item.data.id }); assert.ifError(awarded.error);
  const awardItemId = awarded.data.award_item_id as string;
  const before = (await admin.from('award_items').select('agreed_millimes').eq('id', awardItemId).single()).data!.agreed_millimes;


  const pay = (who: string, action: string, input: any, k = 'pay-' + randomUUID()) => rpc(who, 'lot_payment_command_v1', { p_action: action, p_input: input, p_idempotency_key: k });
  const summary = async (who = 'client') => {
    const r = await rpc(who, 'lot_payments_snapshot_v1', { p_project_id: p.id }); assert.ifError(r.error);
    return r.data.lots.find((l: any) => l.awardItemId === awardItemId).summary;
  };
  const expect = async (engaged: string, paid: string | null, balance: string | null, label: string) => {
    for (const who of ['client', 'pro']) {
      const s = await summary(who);
      assert.deepEqual([s.revisedMillimes, s.paidMillimes, s.balanceMillimes], [engaged, paid, balance], label + ' ' + who);
    }
    const b = await rpc('client', 'project_budget_v1', { p_project_id: p.id }); assert.ifError(b.error);
    assert.deepEqual([b.data.revisedAwardedMillimes, b.data.paidMillimes, b.data.balanceMillimes], [engaged, paid, balance], label + ' budget');
  };
  await expect('10000000', null, null, 'aucun historique : montant inconnu');

  // Refus : autre Client, Artisan concurrent, gestionnaire non affecté, anonyme, bénéficiaire qui déclare.
  const input = { awardItemId, kind: 'advance', amountMillimes: '2100000', paidOn: '2026-12-01', method: 'transfer', historyComplete: true };
  for (const who of ['clientB', 'competitor', 'manager', 'pro']) assert.equal((await pay(who, 'declare', input)).error?.code, '42501', who);
  for (const who of ['clientB', 'competitor', 'manager']) assert.equal((await rpc(who, 'lot_payments_snapshot_v1', { p_project_id: p.id })).error?.code, '42501', who);
  const anon = createClient(url, key, opts);
  assert.ok((await anon.rpc('lot_payments_snapshot_v1', { p_project_id: p.id })).error);
  assert.ok((await users.client.db.from('lot_payments').select('*')).error);

  // Avance déclarée : en attente, sans effet sur le versé ni le solde.
  const declared = await pay('client', 'declare', input); assert.ifError(declared.error);
  const paymentId = declared.data.paymentId as string;
  await expect('10000000', null, null, 'avance déclarée');
  assert.equal((await summary()).pendingMillimes, '2100000');
  assert.equal((await pay('client', 'confirm', { paymentId })).error?.code, '42501');

  // Confirmations concurrentes, deux clés différentes : une seule passe, le solde ne bouge qu'une fois.
  const confirmKey = 'pay-' + randomUUID();
  const race = await Promise.all([pay('pro', 'confirm', { paymentId, historyComplete: true }, confirmKey), pay('pro', 'confirm', { paymentId, historyComplete: true })]);
  assert.equal(race.filter(r => !r.error).length, 1, JSON.stringify(race.map(r => r.error)));
  assert.equal(race.find(r => r.error)!.error!.code, '23514');
  await expect('10000000', '2100000', '7900000', 'avance confirmée');
  if (!race[0].error) { const replay = await pay('pro', 'confirm', { paymentId, historyComplete: true }, confirmKey); assert.ifError(replay.error); assert.equal(replay.data.replayed, true); }
  await expect('10000000', '2100000', '7900000', 'rejeu');

  // Double envoi simultané de la même déclaration : un seul versement.
  const same = { ...input, kind: 'settlement', amountMillimes: '1000', historyComplete: false }, sameKey = 'pay-' + randomUUID();
  const twice = await Promise.all([pay('client', 'declare', same, sameKey), pay('client', 'declare', same, sameKey)]);
  for (const r of twice) assert.ifError(r.error);
  assert.equal(twice[0].data.paymentId, twice[1].data.paymentId);
  assert.ifError((await pay('client', 'withdraw', { paymentId: twice[0].data.paymentId })).error);
  await expect('10000000', '2100000', '7900000', 'déclaration retirée');

  // Avenant de 600 TND : proposé, rien ne change ; périmètre et prix acceptés, l'engagement passe à 10 600 TND.
  const scope = (who: string, action: string, i: any) => rpc(who, 'lot_scope_change_command_v1', { p_action: action, p_input: i, p_idempotency_key: 'pay-' + randomUUID() });
  const price = (who: string, action: string, i: any) => rpc(who, 'lot_scope_change_price_command_v1', { p_action: action, p_input: i, p_idempotency_key: 'pay-' + randomUUID() });
  const change = await scope('client', 'propose', { awardItemId, reason: 'Point d’eau supplémentaire', items: [{ label: 'Point d’eau' }] }); assert.ifError(change.error);
  const changeId = change.data.changeId as string;
  const offer = await price('client', 'price_propose', { changeId, effect: 'plus_value', amountMillimes: '600000' }); assert.ifError(offer.error);
  await expect('10000000', '2100000', '7900000', 'avenant en attente');
  const priceId = offer.data.lots[0].changes.find((x: any) => x.id === changeId).price.pending.id;
  assert.ifError((await price('pro', 'price_accept', { changeId, priceId })).error);
  await expect('10000000', '2100000', '7900000', 'prix accepté, périmètre en attente');
  assert.ifError((await scope('pro', 'accept', { changeId })).error);
  await expect('10600000', '2100000', '8500000', 'avenant accepté');

  // Situation technique de 4 000 TND validée : les travaux constatés avancent, pas le versé ni le solde.
  const contractorId = (await admin.from('contractor_profiles').select('id').eq('user_id', users.pro.id).single()).data!.id;
  const lineId = randomUUID();
  const situation = (who: string, action: string, over: any) => rpc(who, 'native_work_situation_command_v1', { p_action: action, p_situation_id: null, p_project_id: p.id, p_contractor_id: contractorId,
    p_period_start: '2026-12-01', p_period_end: '2026-12-07', p_lines: null, p_validated_lines: null, p_note: null, p_expected_revision: null, p_idempotency_key: 'pay-' + randomUUID(), ...over });
  const created = await situation('pro', 'create', { p_lines: [{ lineId, awardItemId, quoteLineId: quote.id, label: 'Travaux de plomberie', quantityUnit: 'u', quantityReportedMilli: '4000', sourceEventIds: [], evidenceDocumentIds: [] }] });
  assert.ifError(created.error);
  const at = { p_situation_id: created.data.situationId };
  assert.ifError((await situation('pro', 'submit', { ...at, p_expected_revision: 1 })).error);
  assert.ifError((await situation('client', 'start_review', { ...at, p_expected_revision: 2 })).error);
  assert.equal((await summary()).works.valuedMillimes, null);
  assert.ifError((await situation('client', 'validate_technical', { ...at, p_expected_revision: 3, p_validated_lines: [{ lineId, quantityValidatedMilli: '4000' }] })).error);
  assert.equal((await summary()).works.valuedMillimes, '4000000');
  await expect('10600000', '2100000', '8500000', 'situation validée');
  for (const [who, kind] of [['client', 'situation_to_check'], ['pro', 'situation_answered']]) {
    const box = await rpc(who, 'my_notifications_s2', { p_limit: 50, p_before: null, p_before_id: null, p_unread: false, p_action: false }); assert.ifError(box.error);
    assert.equal(box.data.rows.filter((n: any) => n.kind === kind).length, 1, kind);
  }

  // Gestionnaire affecté : lecture seule. L'attribution reste intacte et l'historique append-only.
  await insert('review_assignments', { project_id: p.id, reviewer_id: users.manager.id, assigned_at: new Date().toISOString() });
  assert.equal((await summary('manager')).balanceMillimes, '8500000');
  assert.equal((await pay('manager', 'declare', input)).error?.code, '42501');
  assert.ok((await admin.from('lot_payments').update({ amount_millimes: 1 }).eq('id', paymentId)).error);
  assert.ok((await admin.from('lot_payment_events').delete().eq('payment_id', paymentId)).error);
  assert.equal((await admin.from('award_items').select('agreed_millimes').eq('id', awardItemId).single()).data!.agreed_millimes, before);
  const notified = await rpc('client', 'my_notifications_s2', { p_limit: 50, p_before: null, p_before_id: null, p_unread: false, p_action: false }); assert.ifError(notified.error);
  assert.ok(notified.data.rows.some((n: any) => n.kind === 'payment_answered'));

  // #880 — demande de paiement de 1 000 TND : deux envois simultanés n'en font qu'une, le RIB reste entre les parties,
  // et deux virements déclarés en même temps ne peuvent pas dépasser la demande.
  const ask = (who: string, action: string, i: any, k = 'req-' + randomUUID()) => rpc(who, 'lot_payment_request_command_v1', { p_action: action, p_input: i, p_idempotency_key: k });
  const lotFor = async (who: string) => { const r = await rpc(who, 'lot_payments_snapshot_v1', { p_project_id: p.id }); assert.ifError(r.error); return r.data.lots.find((l: any) => l.awardItemId === awardItemId); };
  const rib = '10006035183598478831';
  const wanted = { awardItemId, kind: 'settlement', label: 'Fin des travaux', amountMillimes: '1000000', accountHolder: 'Titulaire fictif', rib };
  for (const who of ['client', 'clientB', 'competitor', 'manager']) assert.equal((await ask(who, 'request', wanted)).error?.code, '42501', who);
  assert.equal((await ask('pro', 'request', { ...wanted, amountMillimes: '8500001' })).error?.hint, 'payment_request_over');
  assert.equal((await ask('pro', 'request', { ...wanted, rib: '10006035183598478832' })).error?.hint, 'payment_request_rib');
  const askKey = 'req-' + randomUUID();
  for (const r of await Promise.all([ask('pro', 'request', wanted, askKey), ask('pro', 'request', wanted, askKey)])) assert.ifError(r.error);
  const seen = await lotFor('client');
  assert.equal(seen.requests.length, 1);
  const requestId = seen.requests[0].id as string;
  assert.equal(seen.requests[0].account.rib, rib);
  assert.ok(!JSON.stringify(await lotFor('manager')).includes(rib));
  assert.ok((await users.client.db.from('lot_payment_requests').select('rib')).error);
  await expect('10600000', '2100000', '8500000', 'demande envoyée');
  const transfer = { awardItemId, requestId, kind: 'settlement', amountMillimes: '1000000', paidOn: '2026-12-10', method: 'transfer' };
  const both = await Promise.all([pay('client', 'declare', transfer), pay('client', 'declare', transfer)]);
  assert.equal(both.filter(r => !r.error).length, 1, JSON.stringify(both.map(r => r.error)));
  assert.ifError((await pay('pro', 'confirm', { paymentId: both.find(r => !r.error)!.data.paymentId })).error);
  await expect('10600000', '3100000', '7500000', 'demande réglée');
  const settled = (await lotFor('client')).requests[0];
  assert.equal(settled.state, 'settled');
  assert.ok(!JSON.stringify(settled).includes(rib));
  const inbox = await rpc('client', 'my_notifications_s2', { p_limit: 50, p_before: null, p_before_id: null, p_unread: false, p_action: false }); assert.ifError(inbox.error);
  assert.ok(inbox.data.rows.some((n: any) => n.kind === 'payment_request_received'));
});
