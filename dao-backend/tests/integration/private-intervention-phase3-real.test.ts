import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

// Phase 3 end-to-end invariants on disposable Supabase with real Auth JWTs.
test('phase 3 private intervention: dispute, immutable history, replacement and active lots', async () => {
  const url = process.env.DAO_SUPABASE_URL!;
  assert.equal(url, 'http://127.0.0.1:54321', 'Disposable local Supabase only');
  const publishable = process.env.DAO_SUPABASE_PUBLISHABLE_KEY!, secret = process.env.DAO_SUPABASE_SECRET_KEY!;
  assert.ok(publishable); assert.ok(secret);
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, secret, opts);
  const suffix = randomUUID(), password = 'P3!' + randomUUID();
  async function actor(label: string, role: 'client' | 'contractor' | 'dao_admin') {
    const safeLabel = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const email = `phase3-${safeLabel}-${suffix}@example.invalid`;
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true }); assert.ifError(created.error);
    const id = created.data.user!.id;
    assert.ifError((await admin.from('profiles').insert({ user_id: id, display_name: label, last_workspace: role === 'contractor' ? 'contractor' : 'client' })).error);
    assert.ifError((await admin.from('user_roles').insert({ user_id: id, role })).error);
    if (role === 'contractor') assert.ifError((await admin.from('contractor_profiles').insert({ user_id: id, business_name: label, verification_status: 'pending' })).error);
    const login = createClient(url, publishable, opts);
    const signed = await login.auth.signInWithPassword({ email, password }); assert.ifError(signed.error);
    return { id, email, db: createClient(url, publishable, {
      ...opts, global: { headers: { Authorization: `Bearer ${signed.data.session!.access_token}` } },
    }) };
  }
  const client = await actor('Client', 'client'), other = await actor('Autre client', 'client');
  const a = await actor('Artisan A', 'contractor'), b = await actor('Artisan B', 'contractor');
  const c = await actor('Artisan C', 'contractor'), d = await actor('Artisan D', 'contractor');
  const operator = await actor('Admin recette', 'dao_admin');
  const call = async (who: any, name: string, args: Record<string, unknown>) => {
    const result = await who.db.rpc(name, args);
    if (result.error) throw new Error(`${name}: ${result.error.code} ${result.error.message}`);
    return result.data;
  };
  const deny = async (who: any, name: string, args: Record<string, unknown>) => {
    const result = await who.db.rpc(name, args); assert.ok(result.error, `${name} must be refused`);
    assert.equal(result.error.code, '42501');
  };
  const gov = await admin.from('governorates').select('id').eq('code', 'E2E_TEST').single(); assert.ifError(gov.error);
  const masonry = await admin.from('trades').select('id').eq('code', 'plumbing').single(); assert.ifError(masonry.error);
  const electricity = await admin.from('trades').select('id').eq('code', 'electrical').single(); assert.ifError(electricity.error);
  const setting = { key: 'client.existing_team_notebook', scope: 'account', user_id: client.id,
    reason: 'Synthetic Phase 3 disposable integration test', valid_until: '2099-01-01T00:00:00Z' };
  const enabled = await call(operator, 'admin_setting_command', { p_action: 'set', p_input: { ...setting, value: true, expected_override_id: null } });
  const projectId = randomUUID(), team = [{ id: randomUUID(), name: 'Artisan A', lots: [{
    id: randomUUID(), title: 'Maçonnerie', trade_id: masonry.data!.id, price_millimes: 10_000_000,
  }] }];
  try {
    const created = await call(client, 'create_existing_team_v2', { p_project_id: projectId,
      p_title: 'Phase 3 litige synthétique', p_governorate_id: gov.data!.id,
      p_delegation_id: null, p_locality_id: null, p_team: team });
    assert.equal(created.id, projectId);
    assert.ifError((await admin.from('projects').update({ project_stage: 'in_progress' }).eq('id', projectId)).error);
    const snapshot = await call(client, 'existing_team_v2_snapshot', { p_project_id: projectId });
    const groupA = snapshot.artisans.find((x: any) => x.name === 'Artisan A');
    const lotA = groupA.lots[0].id;
    const invitationA = await call(client, 'invite_existing_team_v2', { p_artisan_id: groupA.id, p_email: a.email });
    await call(a, 'claim_direct_invitation_1114', { p_token: invitationA.token });
    await call(client, 'review_direct_invitation_claim_1114', { p_invitation_id: invitationA.id, p_claimant_id: a.id, p_confirm: true });
    await call(a, 'respond_project_invitation', { p_token: invitationA.token, p_accept: true });
    const offerA = await call(a, 'submit_direct_offer_v1', { p_idempotency_key: 'phase3-a-' + suffix,
      p_request_id: lotA, p_price_millimes: 10_000_000, p_duration_days: 30, p_inclusions: 'Maçonnerie', p_exclusions: null });
    const awardedA = await call(client, 'award_bid_item_atomic', { p_idempotency_key: 'phase3-award-a-' + suffix, p_bid_item_id: offerA.bid_item_id });
    const awardA = awardedA.award_item_id;
    const parentAward = (await admin.from('award_items').select('award_id').eq('id', awardA).single()); assert.ifError(parentAward.error);

    const contract = await call(client, 'work_contract_command_v1', { p_action: 'prepare',
      p_input: { awardId: parentAward.data!.award_id, clauses: 'Contrat papier synthétique, sans signature réelle.' }, p_idempotency_key: 'phase3-contract-' + suffix });
    const contractId = contract.contract.id, contractHash = contract.contract.contentHash, documentId = randomUUID();
    assert.ifError((await admin.from('documents').insert({ id: documentId, project_id: projectId, owner_id: a.id,
      object_path: `project/${projectId}/${documentId}.pdf`, original_name: 'contrat-test.pdf', mime_type: 'application/pdf',
      size_bytes: 10, status: 'approved', share_scope: 'project_members' })).error);
    await call(a, 'work_contract_command_v1', { p_action: 'deposit', p_input: { contractId, documentId }, p_idempotency_key: 'phase3-deposit-' + suffix });
    const signed = await call(client, 'work_contract_command_v1', { p_action: 'confirm', p_input: { contractId }, p_idempotency_key: 'phase3-confirm-' + suffix });
    assert.equal(signed.contract.state, 'confirmed');

    const payment = await call(client, 'lot_payment_command_v1', { p_action: 'declare', p_input: {
      awardItemId: awardA, kind: 'advance', amountMillimes: '13000000', paidOn: '2026-12-10', method: 'transfer', historyComplete: true,
    }, p_idempotency_key: 'phase3-payment-' + suffix });
    await call(a, 'lot_payment_command_v1', { p_action: 'confirm', p_input: { paymentId: payment.paymentId, historyComplete: true }, p_idempotency_key: 'phase3-payment-confirm-' + suffix });
    const first = await call(a, 'record_site_progress_v2', { p_award_item_id: awardA, p_previous_event_id: null,
      p_status: 'in_progress', p_percent: 30, p_reason: 'Étape antérieure reconnue', p_document_ids: [], p_idempotency_key: 'phase3-progress-30-' + suffix });
    await call(client, 'record_site_observation', { p_event_id: first.id, p_outcome: 'acknowledged', p_reason: 'Reconnu', p_idempotency_key: 'phase3-ack-' + suffix });
    const disputed = await call(a, 'record_site_progress_v2', { p_award_item_id: awardA, p_previous_event_id: null,
      p_status: 'in_progress', p_percent: 70, p_reason: 'Avancement déclaré, à vérifier', p_document_ids: [], p_idempotency_key: 'phase3-progress-70-' + suffix });
    await call(client, 'record_site_observation', { p_event_id: disputed.id, p_outcome: 'disputed', p_reason: 'Mesure à vérifier', p_idempotency_key: 'phase3-dispute-' + suffix });
    const proofId = randomUUID();
    assert.ifError((await admin.from('documents').insert({ id: proofId, project_id: projectId, owner_id: a.id,
      object_path: `project/${projectId}/${proofId}.jpg`, original_name: 'preuve-intervention.jpg', mime_type: 'image/jpeg',
      size_bytes: 10, status: 'approved', share_scope: 'project_members' })).error);
    assert.ifError((await admin.from('site_log_evidence').insert({ event_id: disputed.id, project_id: projectId, document_id: proofId, actor_id: a.id })).error);

    const membership = await admin.from('project_members').select('id').eq('project_id', projectId).eq('user_id', a.id).eq('status', 'accepted').single(); assert.ifError(membership.error);
    await call(client, 'update_project_member', { p_member_id: membership.data!.id, p_revoke: true, p_can_view_private_details: false });
    const interrupted = await call(client, 'interrupt_private_intervention_v1', { p_award_item_id: awardA, p_operation_id: randomUUID(), p_reason: 'Litige ouvert' });
    assert.ok(interrupted);
    const history = await call(client, 'private_interventions_v1', { p_project_id: projectId });
    assert.equal(history.find((x: any) => x.awardItemId === awardA).active, true);
    assert.equal(history.find((x: any) => x.awardItemId === awardA).summary.confirmedMillimes, '13000000');
    assert.equal((await admin.from('award_items').select('agreed_millimes').eq('id', awardA).single()).data!.agreed_millimes, 10_000_000);
    const retainedContract = await call(a, 'work_contracts_v1', { p_award_id: parentAward.data!.award_id });
    assert.equal(retainedContract.contract.contentHash, contractHash);
    assert.equal(retainedContract.contract.state, 'confirmed');
    const snapshotAfter = await call(client, 'site_execution_snapshot_v2', { p_project_id: projectId, p_before_created_at: null, p_before_id: null, p_limit: 50 });
    const retainedEvent = snapshotAfter.events.find((x: any) => x.id === disputed.id);
    assert.equal(retainedEvent.percent, 70); assert.ok(retainedEvent.observations.some((x: any) => x.outcome === 'disputed'));
    assert.ok(retainedEvent.evidence.some((x: any) => x.document_id === proofId || x.name === 'preuve-intervention.jpg'));
    assert.ok((await a.db.rpc('record_site_progress_v2', { p_award_item_id: awardA, p_previous_event_id: null,
      p_status: 'in_progress', p_percent: 75, p_reason: 'Après interruption', p_document_ids: [], p_idempotency_key: 'phase3-after-' + suffix })).error);
    await deny(other, 'private_interventions_v1', { p_project_id: projectId });
    await deny(other, 'interrupt_private_intervention_v1', { p_award_item_id: awardA, p_operation_id: randomUUID(), p_reason: 'Tiers' });

    const overlap = await call(client, 'prepare_private_replacement_v1', { p_award: awardA, p_operation: randomUUID(),
      p_scope: 'Maçonnerie', p_millimes: 4_500_000, p_artisan: 'Artisan B' });
    const rejected = await client.db.rpc('release_private_replacement_v1', { p_proposal: overlap });
    assert.equal(rejected.error?.code, '23514'); assert.equal(rejected.error?.hint, 'replacement_overlap');
    const proposal = await call(client, 'prepare_private_replacement_v1', { p_award: awardA, p_operation: randomUUID(),
      p_scope: 'Travaux restants distincts', p_millimes: 4_500_000, p_artisan: 'Artisan B' });
    const released = await call(client, 'release_private_replacement_v1', { p_proposal: proposal });
    assert.equal(await call(client, 'release_private_replacement_v1', { p_proposal: proposal }), released);
    assert.equal((await admin.from('award_items').select('active,agreed_millimes').eq('id', awardA).single()).data!.active, true);
    const after = await call(client, 'existing_team_v2_snapshot', { p_project_id: projectId });
    const groupB = after.artisans.find((x: any) => x.name === 'Artisan B'); assert.ok(groupB);
    const inviteB = await call(client, 'invite_existing_team_v2', { p_artisan_id: groupB.id, p_email: b.email });
    await call(b, 'claim_direct_invitation_1114', { p_token: inviteB.token });
    await call(client, 'review_direct_invitation_claim_1114', { p_invitation_id: inviteB.id, p_claimant_id: b.id, p_confirm: true });
    await call(b, 'respond_project_invitation', { p_token: inviteB.token, p_accept: true });
    const offerB = await call(b, 'submit_direct_offer_v1', { p_idempotency_key: 'phase3-offer-b-' + suffix,
      p_request_id: released, p_price_millimes: 4_500_000, p_duration_days: 15, p_inclusions: 'Restant distinct', p_exclusions: null });
    const awardB = await call(client, 'award_bid_item_atomic', { p_idempotency_key: 'phase3-award-b-' + suffix, p_bid_item_id: offerB.bid_item_id });
    assert.notEqual(awardB.award_item_id, awardA);
    assert.equal((await call(b, 'lot_payments_snapshot_v1', { p_project_id: projectId })).lots.find((x: any) => x.awardItemId === awardB.award_item_id).summary.confirmedMillimes, '0');

    const addAndAward = async (who: any, name: string, tradeId: string, title: string, price: number) => {
      const request = await call(client, 'add_private_active_lot_v1', { p_project_id: projectId, p_operation_id: randomUUID(),
        p_trade_id: tradeId, p_title: title, p_scope: `${title} — périmètre distinct`, p_artisan_name: name });
      const state = await call(client, 'existing_team_v2_snapshot', { p_project_id: projectId });
      const group = state.artisans.find((x: any) => x.name === name); assert.ok(group);
      const invite = await call(client, 'invite_existing_team_v2', { p_artisan_id: group.id, p_email: who.email });
      const notice = await call(who, 'my_notifications', { p_limit: 20, p_before: null, p_before_id: null, p_unread: false });
      assert.ok(notice.some((x: any) => x.kind === 'invitation_received' && x.target_id === invite.id));
      await call(who, 'claim_direct_invitation_1114', { p_token: invite.token });
      await call(client, 'review_direct_invitation_claim_1114', { p_invitation_id: invite.id, p_claimant_id: who.id, p_confirm: true });
      await call(who, 'respond_project_invitation', { p_token: invite.token, p_accept: true });
      const offer = await call(who, 'submit_direct_offer_v1', { p_idempotency_key: `phase3-${name}-${suffix}`,
        p_request_id: request, p_price_millimes: price, p_duration_days: 10, p_inclusions: title, p_exclusions: null });
      return call(client, 'award_bid_item_atomic', { p_idempotency_key: `phase3-award-${name}-${suffix}`, p_bid_item_id: offer.bid_item_id });
    };
    const awardC = await addAndAward(c, 'Artisan C', electricity.data!.id, 'Électricité', 6_000_000);
    const awardD = await addAndAward(d, 'Artisan D', masonry.data!.id, 'Peinture', 1_500_000);
    assert.notEqual(awardC.award_item_id, awardD.award_item_id);
    const budget = await call(client, 'project_budget_v1', { p_project_id: projectId });
    assert.equal(budget.awarded.count, 4); assert.equal(String(budget.awarded.amountMillimes), '22000000');
    for (const [who, id] of [[b, awardB.award_item_id], [c, awardC.award_item_id], [d, awardD.award_item_id]] as any[]) {
      const payments = await call(who, 'lot_payments_snapshot_v1', { p_project_id: projectId });
      assert.deepEqual(payments.lots.map((x: any) => x.awardItemId), [id]);
      assert.equal(payments.lots[0].summary.confirmedMillimes, '0');
    }
    await deny(other, 'lot_payments_snapshot_v1', { p_project_id: projectId });
  } finally {
    await call(operator, 'admin_setting_command', { p_action: 'clear', p_input: { ...setting, expected_override_id: enabled.override_id } });
  }
});
