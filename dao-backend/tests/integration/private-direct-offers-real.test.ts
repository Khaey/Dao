import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

// C9 (#619) : circuit court des interventions privées sur la pile Supabase jetable.
test('private direct offers: short circuit, atomic award and A/B isolation', async t => {
  const url = process.env.DAO_SUPABASE_URL;
  assert.equal(url, 'http://127.0.0.1:54321', 'direct offers integration requires disposable local Supabase');
  const key = process.env.DAO_SUPABASE_PUBLISHABLE_KEY!, secret = process.env.DAO_SUPABASE_SECRET_KEY!;
  assert.ok(key); assert.ok(secret);
  const admin = createClient(url!, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const suffix = randomUUID(), password = 'D!ao-' + randomUUID();
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  async function command(db: any, name: string, args: Record<string, unknown>) {
    const r = await db.rpc(name, args);
    if (r.error) throw new Error(`${name}: ${r.error.code} ${r.error.message}`);
    return r.data;
  }
  async function denied(db: any, name: string, args: Record<string, unknown>, code?: string) {
    const r = await db.rpc(name, args); assert.ok(r.error, `${name} must be denied`);
    if (code) assert.equal(r.error.code, code);
  }
  async function actor(label: string, role: 'client' | 'contractor') {
    const email = `direct-${label}-${suffix}@example.invalid`;
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true }); assert.ifError(created.error);
    const session = createClient(url!, key, opts);
    const signed = await session.auth.signInWithPassword({ email, password }); assert.ifError(signed.error);
    const db = createClient(url!, key, { global: { headers: { Authorization: 'Bearer ' + signed.data.session!.access_token } }, ...opts });
    await command(db, 'initialize_my_account', { p_display_name: label, p_phone_e164: null, p_account_type: role, p_business_name: role === 'contractor' ? 'Atelier ' + label : null });
    return { id: created.data.user!.id, email, db };
  }
  const client = await actor('client', 'client'), otherClient = await actor('other', 'client');
  const known = await actor('known', 'contractor'), rival = await actor('rival', 'contractor'), second = await actor('second', 'contractor');
  const anon = createClient(url!, key, opts);
  const governorate = await admin.from('governorates').select('id').eq('code', 'E2E_TEST').single(); assert.ifError(governorate.error);
  const trade = await admin.from('trades').select('id').eq('code', 'plumbing').single(); assert.ifError(trade.error);

  const team = await command(client.db, 'create_client_existing_team_project', {
    p_title: 'Circuit court', p_description: 'Professionnels connus', p_governorate_id: governorate.data!.id,
    p_delegation_id: null, p_locality_id: null, p_stage: 'not_started', p_payment_status: 'not_set',
    p_team: [{ recipient_name: 'Connu', recipient_email: known.email, trade_id: trade.data!.id, lot_title: 'Plomberie', budget_millimes: 2500000, can_view_private_details: false }],
  });
  const project = team.id as string, lot = team.invitations[0].request_id as string;
  // Avant acceptation du rattachement : aucune offre directe possible.
  await denied(known.db, 'submit_direct_offer_v1', { p_idempotency_key: 'direct-early-' + suffix, p_request_id: lot, p_price_millimes: 1000, p_duration_days: 10, p_inclusions: 'x' }, '42501');
  const invite = team.invitations[0];
  await command(known.db, 'respond_project_invitation', { p_token: invite.token, p_accept: true });
  const second_lot = await command(client.db, 'add_project_request', { p_project_id: project, p_trade_id: trade.data!.id, p_title: 'Lot non rattaché', p_scope: 'Scope', p_budget_millimes: 1000 });
  const offer = (db: any, k: string, req: string, price = 175000000) => db.rpc('submit_direct_offer_v1', { p_idempotency_key: k, p_request_id: req, p_price_millimes: price, p_duration_days: 30, p_inclusions: 'Fourniture et pose', p_exclusions: null });

  let first: any;
  await t.test('le professionnel rattaché dépose une offre directe sans publication', async () => {
    const r = await offer(known.db, 'direct-1-' + suffix, lot); assert.ifError(r.error);
    first = r.data; assert.equal(first.status, 'submitted'); assert.equal(first.price_millimes, 175000000);
    const bid = await admin.from('bids').select('publication_id,direct_request_id').eq('id', first.bid_id).single();
    assert.equal(bid.data!.publication_id, null); assert.equal(bid.data!.direct_request_id, lot);
    const pubs = await admin.from('publications').select('id', { count: 'exact', head: true }).eq('project_id', project);
    assert.equal(pubs.count, 0);
    const replay = await offer(known.db, 'direct-1-' + suffix, lot); assert.ifError(replay.error);
    assert.equal(replay.data.bid_version_id, first.bid_version_id);
    const reused = await offer(known.db, 'direct-1-' + suffix, lot, 1); assert.ok(reused.error);
  });
  await t.test('refus : lot non rattaché, concurrent, autre Client, anon', async () => {
    assert.ok((await offer(known.db, 'direct-2-' + suffix, second_lot.id)).error);
    for (const who of [rival, second, otherClient, client]) assert.ok((await offer(who.db, 'direct-3-' + who.id.slice(0, 8), lot)).error);
    assert.ok((await offer(anon, 'direct-4-' + suffix, lot)).error);
    assert.ok((await anon.rpc('direct_offers_v1', { p_project_id: project })).error);
  });
  await t.test('aucun tiers ne voit l\'offre (concurrent, autre Client, gestionnaire non affecté, anon)', async () => {
    for (const who of [rival, otherClient]) {
      for (const table of ['bids', 'bid_versions', 'bid_items']) {
        const r = await who.db.from(table).select('id').eq('project_id', project); assert.ifError(r.error); assert.equal(r.data!.length, 0, `${table} hidden`);
      }
      await denied(who.db, 'direct_offers_v1', { p_project_id: project }, '42501');
    }
    assert.equal(((await anon.from('bids').select('id')).data ?? []).length, 0);
    const own = await known.db.from('bid_items').select('id').eq('request_id', lot); assert.equal(own.data!.length, 1);
    const view = await command(client.db, 'direct_offers_v1', { p_project_id: project });
    assert.equal(view.viewer_role, 'client'); assert.equal(view.offers.length, 1); assert.equal(view.offers[0].can_accept, true);
    const mine = await command(known.db, 'direct_offers_v1', { p_project_id: project });
    assert.equal(mine.viewer_role, 'contractor'); assert.equal(mine.offers.length, 1);
  });
  await t.test('seul le Client attribue ; attribution normale, atomique et unique', async () => {
    const item = first.bid_item_id as string;
    for (const who of [known, rival, otherClient]) await denied(who.db, 'award_bid_item_atomic', { p_idempotency_key: 'award-x-' + who.id.slice(0, 8), p_bid_item_id: item });
    const results = await Promise.all([
      client.db.rpc('award_bid_item_atomic', { p_idempotency_key: 'award-a-' + suffix, p_bid_item_id: item }),
      client.db.rpc('award_bid_item_atomic', { p_idempotency_key: 'award-b-' + suffix, p_bid_item_id: item }),
    ]);
    assert.equal(results.filter(r => !r.error).length, 1);
    const active = await admin.from('award_items').select('agreed_millimes,contractor_id').eq('request_id', lot).eq('active', true);
    assert.equal(active.data!.length, 1); assert.equal(active.data![0].agreed_millimes, 175000000);
    assert.ok((await offer(known.db, 'direct-5-' + suffix, lot)).error, 'lot attribué fermé aux nouvelles offres');
    const contracts = await admin.from('contracts').select('id', { count: 'exact', head: true }).eq('project_id', project);
    assert.equal(contracts.count, 0, 'aucun contrat, signature ou paiement automatique');
  });
});
