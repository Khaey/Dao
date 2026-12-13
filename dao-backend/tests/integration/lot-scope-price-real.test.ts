import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

// #619 C7 — incidence prix d'une modification de périmètre, vrais JWT sur la pile Supabase jetable :
// parties au lot seules, montant proposé/accepté distincts, refus Client B / Artisan concurrent / gestionnaire non affecté,
// aucun effet sur le montant attribué.
test('C7 scope change price: real JWT, parties only, proposed vs accepted, award untouched', async () => {
  const url = process.env.DAO_SUPABASE_URL!;
  assert.equal(url, 'http://127.0.0.1:54321', 'Only disposable Supabase is authorized');
  const key = process.env.DAO_SUPABASE_PUBLISHABLE_KEY!, secret = process.env.DAO_SUPABASE_SECRET_KEY!;
  assert.ok(key); assert.ok(secret);
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, secret, opts);
  const insert = async (table: string, data: any) => { const r = await admin.from(table).insert(data).select('*').single(); assert.ifError(r.error); return r.data; };
  const users: any = {};
  for (const role of ['client', 'clientB', 'pro', 'competitor', 'manager']) {
    const email = `c7-${role}-${randomUUID()}@example.invalid`, password = 'C7!' + randomUUID();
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
  const v = await insert('project_versions', { project_id: p.id, version_no: 1, title: 'C7 ' + randomUUID(), description: 'safe', governorate_id: gov, status: 'approved' });
  const pub = await insert('publications', { project_id: p.id, project_version_id: v.id, visibility: 'public', safe_title: v.title, safe_description: 'safe', governorate_id: gov, project_type: 'renovation', published_at: new Date().toISOString() });
  const lot = await insert('project_requests', { project_id: p.id });
  const rv = await insert('project_request_versions', { project_id: p.id, request_id: lot.id, version_no: 1, title: 'Lot C7', scope: 'safe', trade_id: trade });
  const pr = await insert('publication_requests', { publication_id: pub.id, request_version_id: rv.id, safe_title: rv.title, safe_scope: 'safe', trade_id: trade });
  const rpc = async (who: string, name: string, args: any) => users[who].db.rpc(name, args);
  const draft = await rpc('pro', 'create_bid_draft', { p_publication_id: pub.id }); assert.ifError(draft.error);
  const item = await rpc('pro', 'upsert_bid_item', { p_publication_id: pub.id, p_version_id: draft.data.id, p_publication_request_id: pr.id, p_price_millimes: 1001000, p_duration_days: 2, p_inclusions: 'x', p_exclusions: null }); assert.ifError(item.error);
  assert.ifError((await rpc('pro', 'submit_bid_version', { p_version_id: draft.data.id })).error);
  const awarded = await rpc('client', 'award_bid_item_atomic', { p_idempotency_key: randomUUID(), p_bid_item_id: item.data.id }); assert.ifError(awarded.error);
  const awardItemId = awarded.data.award_item_id as string;
  const before = (await admin.from('award_items').select('agreed_millimes').eq('id', awardItemId).single()).data!.agreed_millimes;

  const scope = (who: string, action: string, input: any) => rpc(who, 'lot_scope_change_command_v1', { p_action: action, p_input: input, p_idempotency_key: 'c7-' + randomUUID() });
  const price = (who: string, action: string, input: any) => rpc(who, 'lot_scope_change_price_command_v1', { p_action: action, p_input: input, p_idempotency_key: 'c7-' + randomUUID() });
  const proposed = await scope('client', 'propose', { awardItemId, reason: 'Ajout d’une terrasse', items: [{ label: 'Terrasse bois' }] }); assert.ifError(proposed.error);
  const changeId = proposed.data.changeId as string;

  // Refus : Client B, Artisan concurrent, gestionnaire non affecté, anonyme.
  for (const who of ['clientB', 'competitor', 'manager']) {
    const r = await price(who, 'price_propose', { changeId, effect: 'plus_value', amountMillimes: '1000' });
    assert.equal(r.error?.code, '42501', who);
  }
  const anon = createClient(url, key, opts);
  assert.ok((await anon.rpc('lot_scope_change_price_command_v1', { p_action: 'price_propose', p_input: { changeId, effect: 'plus_value', amountMillimes: '1000' }, p_idempotency_key: 'c7-anon-0001' })).error);
  assert.ok((await users.clientB.db.from('lot_scope_change_price_events').select('*')).error);

  // Le Client propose, l'Artisan accepte ; périmètre toujours en attente de décision séparée.
  const a = await price('client', 'price_propose', { changeId, effect: 'plus_value', amountMillimes: '2800000' }); assert.ifError(a.error);
  const pendingId = a.data.lots[0].changes.find((c: any) => c.id === changeId).price.pending.id;
  assert.equal((await price('client', 'price_accept', { changeId, priceId: pendingId })).error?.code, '42501');
  const b = await price('pro', 'price_accept', { changeId, priceId: pendingId }); assert.ifError(b.error);
  const c = b.data.lots[0].changes.find((x: any) => x.id === changeId);
  assert.equal(c.state, 'pending'); assert.equal(c.price.acceptedMillimes, '2800000'); assert.equal(c.price.counted, false);
  assert.equal((await scope('pro', 'accept', { changeId })).error, null);
  const read = await rpc('client', 'lot_scope_changes_snapshot_v1', { p_project_id: p.id }); assert.ifError(read.error);
  const after = read.data.lots[0].changes.find((x: any) => x.id === changeId);
  assert.equal(after.price.counted, true); assert.equal(after.price.signedAcceptedMillimes, '2800000');
  // Append-only et attribution inchangée.
  assert.ok((await admin.from('lot_scope_change_price_events').update({ amount_millimes: 1 }).eq('scope_change_id', changeId)).error);
  assert.ok((await admin.from('lot_scope_change_price_events').delete().eq('scope_change_id', changeId)).error);
  assert.equal((await admin.from('award_items').select('agreed_millimes').eq('id', awardItemId).single()).data!.agreed_millimes, before);
});
