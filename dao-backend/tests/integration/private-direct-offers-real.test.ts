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

  // #1114 reference BEFORE onboarding V2: the old engine already permits three lots
  // to share an accepted member after invitation. This is intentionally not a proof
  // that V2 multi-lot preparation, consent or phone-only linking exists yet.
  await t.test('#1114: three private lots, one accepted artisan, one separate marketplace lot', async () => {
    const trades = await admin.from('trades').select('id,code').in('code', ['trade_demolition', 'trade_masonry']);
    assert.ifError(trades.error);
    const tradeIds = new Map(trades.data!.map(row => [row.code, row.id]));
    assert.equal(tradeIds.size, 2);
    const plan = [
      { title: 'Démolition', price: 2_000_000, tradeId: tradeIds.get('trade_demolition')! },
      { title: 'Fondations', price: 8_000_000, tradeId: tradeIds.get('trade_masonry')! },
      { title: 'Maçonnerie', price: 15_000_000, tradeId: tradeIds.get('trade_masonry')! },
    ];
    const created = await command(client.db, 'create_client_existing_team_project', {
      p_title: 'Chantier mixte de référence', p_description: 'Travaux de recette synthétiques',
      p_governorate_id: governorate.data!.id, p_delegation_id: null, p_locality_id: null,
      p_stage: 'not_started', p_payment_status: 'not_set',
      p_project_id: randomUUID(),
      p_team: [{ recipient_name: 'Artisan connu', recipient_email: known.email,
        trade_id: plan[0].tradeId, lot_title: plan[0].title, budget_millimes: plan[0].price,
        can_view_private_details: false }],
    });
    const projectId = created.id as string;
    const invitation = created.invitations[0];
    const add = (title: string, budget: number | null, tradeId = trade.data!.id) => command(client.db, 'add_project_request', {
      p_project_id: projectId, p_trade_id: tradeId,
      p_title: title, p_scope: title, p_budget_millimes: budget,
    });
    const directIds = [invitation.request_id, (await add(plan[1].title, plan[1].price, plan[1].tradeId)).id,
      (await add(plan[2].title, plan[2].price, plan[2].tradeId)).id] as string[];
    const plumbing = await add('Plomberie', null);
    await denied(known.db, 'submit_direct_offer_v1', {
      p_idempotency_key: 'reference-unaccepted-' + suffix, p_request_id: directIds[0],
      p_price_millimes: plan[0].price, p_duration_days: 10, p_inclusions: 'Scope',
    }, '42501');
    await command(known.db, 'respond_project_invitation', { p_token: invitation.token, p_accept: true });
    const membership = await admin.from('project_members').select('id').eq('project_id', projectId)
      .eq('user_id', known.id).eq('participation_role', 'contractor').eq('status', 'accepted').single();
    assert.ifError(membership.error);
    for (const id of directIds.slice(1)) {
      await command(client.db, 'assign_project_request_member', { p_request_id: id, p_member_id: membership.data!.id });
    }
    const accepted = await admin.from('project_requests').select('id,contractor_member_id').eq('project_id', projectId);
    assert.ifError(accepted.error); assert.equal(accepted.data!.length, 4);
    assert.equal(accepted.data!.filter(row => row.contractor_member_id === membership.data!.id).length, 3);
    const invitations = await admin.from('project_invitations').select('id,status').eq('project_id', projectId);
    assert.ifError(invitations.error); assert.equal(invitations.data!.length, 1);
    assert.equal(invitations.data![0].status, 'accepted');
    const beforeAward = await command(client.db, 'project_budget_v1', { p_project_id: projectId });
    assert.equal(beforeAward.awarded.count, 0, 'acceptance is not attribution');
    assert.equal(Number(beforeAward.awarded.amountMillimes), 0);
    const ownLots = await command(known.db, 'direct_offers_v1', { p_project_id: projectId });
    assert.deepEqual(new Set(ownLots.eligible_lots.map((lot: any) => lot.request_id)), new Set(directIds));
    assert.equal(ownLots.offers.length, 0);

    // Revue du dossier, puis sélection explicite de la plomberie uniquement.
    const staffEmail = `direct-reviewer-${suffix}@example.invalid`;
    const staffUser = await admin.auth.admin.createUser({ email: staffEmail, password, email_confirm: true });
    assert.ifError(staffUser.error);
    const staff = createClient(url!, key, opts);
    assert.ifError((await staff.auth.signInWithPassword({ email: staffEmail, password })).error);
    const staffId = staffUser.data.user!.id;
    assert.ifError((await admin.from('profiles').insert({ user_id: staffId, display_name: 'Gestionnaire recette' })).error);
    assert.ifError((await admin.from('user_roles').insert({ user_id: staffId, role: 'dao_reviewer' })).error);
    await command(client.db, 'submit_project_for_review', { p_project_id: projectId });
    await command(staff, 'backoffice_command', { p_action: 'claim', p_input: { project_id: projectId }, p_key: randomUUID() });
    await command(staff, 'review_project', { p_project_id: projectId, p_approve: true, p_comment: null });
    const afterReview = await admin.from('publications').select('id', { count: 'exact', head: true }).eq('project_id', projectId);
    assert.ifError(afterReview.error); assert.equal(afterReview.count, 0, 'review is not publication');
    const publication = await command(staff, 'publish_project', {
      p_project_id: projectId, p_visibility: 'public', p_request_ids: [plumbing.id],
    });
    const visible = await rival.db.from('publication_requests').select('safe_title').eq('publication_id', publication.id);
    assert.ifError(visible.error); assert.deepEqual(visible.data!.map(row => row.safe_title), ['Plomberie']);
    const privateLots = await rival.db.from('project_request_versions').select('request_id,budget_millimes').eq('project_id', projectId);
    assert.ifError(privateLots.error);
    assert.equal(privateLots.data!.some(row => directIds.includes(row.request_id)), false);

    // Le même moteur d’offre et d’attribution reste responsable des montants.
    for (let i = 0; i < directIds.length; i++) {
      const proposed = await offer(known.db, `reference-${i}-${suffix}`, directIds[i], plan[i].price);
      assert.ifError(proposed.error);
      await command(client.db, 'award_bid_item_atomic', { p_idempotency_key: `reference-award-${i}-${suffix}`, p_bid_item_id: proposed.data.bid_item_id });
    }
    const snapshot = await command(client.db, 'project_budget_v1', { p_project_id: projectId });
    assert.equal(snapshot.awarded.count, 3);
    assert.equal(Number(snapshot.awarded.amountMillimes), 25_000_000);
    assert.equal(snapshot.lots.filter((lot: any) => lot.awarded).length, 3);
    assert.equal(snapshot.lots.find((lot: any) => lot.requestId === plumbing.id).awarded, null);
    const contracts = await admin.from('contracts').select('id', { count: 'exact', head: true }).eq('project_id', projectId);
    assert.ifError(contracts.error); assert.equal(contracts.count, 0);
    await denied(rival.db, 'direct_offers_v1', { p_project_id: projectId }, '42501');
  });
});
