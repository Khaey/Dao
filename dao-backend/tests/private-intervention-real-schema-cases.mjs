import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Full fresh schema, simulated JWT claims. Real HTTP/JWT remains a separate CI gate.
export async function privateInterventionRealSchema({ db, as, client, other, contractor }) {
  const gov = (await db.query("select id from public.governorates where code='E2E_TEST'")).rows[0].id;
  const trade = (await db.query("select id from public.trades where code='plumbing'")).rows[0].id;
  const electricalTrade = (await db.query("select id from public.trades where code='electrical'")).rows[0].id;
  const project = randomUUID(), operation = randomUUID();
  await as(client, () => db.query('select public.create_existing_team_v2($1,$2,$3,null,null,$4)', [
    project, 'Chantier privé de test', gov,
    JSON.stringify([{ id: randomUUID(), name: 'Artisan initial', lots: [{ id: randomUUID(), title: 'Maçonnerie', trade_id: trade }] }])
  ]));
  await db.query("update public.projects set project_stage='in_progress' where id=$1", [project]);
  const add = () => db.query('select public.add_private_active_lot_v1($1,$2,$3,$4,$5,$6) id',
    [project, operation, electricalTrade, 'Électricité', 'Tableau distinct', 'Artisan C']).then(r => r.rows[0].id);
  await as(other, () => assert.rejects(add(), { code: '42501' }));
  const request = await as(client, add);
  assert.equal(await as(client, add), request);
  const rpc = (actor, name, args) => as(actor, () => db.query(
    'select public.' + name + '(' + args.map((_, i) => '$' + (i + 1)).join(',') + ') result', args
  ).then(r => r.rows[0].result));
  const snapshot = await as(client, () => db.query('select public.existing_team_v2_snapshot($1) data', [project]).then(r => r.rows[0].data));
  const artisan = snapshot.artisans.find(a => a.name === 'Artisan C');
  assert.equal(artisan.lots[0].id, request);
  // Notification lookup intentionally resolves only existing, confirmed
  // identities; keep this recipient synthetic and seed it before invitation.
  const contractorC = randomUUID();
  await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())', [contractorC,'artisan-c@example.test']);
  await db.query("insert into public.user_roles(user_id,role) values($1,'contractor')", [contractorC]);
  await db.query("insert into public.profiles(user_id,display_name,last_workspace) values($1,'Artisan C','contractor')", [contractorC]);
  await db.query("insert into public.contractor_profiles(user_id,business_name,verification_status) values($1,'Artisan C','pending')", [contractorC]);
  const invitation = await as(client, () => db.query('select public.invite_existing_team_v2($1,$2) data', [artisan.id,'artisan-c@example.test']).then(r => r.rows[0].data));
  assert.ok(invitation.id && invitation.token);
  const inboxC = await rpc(contractorC, 'my_notifications', [20, null, null, false]);
  assert.ok(inboxC.rows.some(row => row.kind === 'invitation_received' && row.target_id === invitation.id));
  await rpc(contractorC, 'claim_direct_invitation_1114', [invitation.token]);
  await rpc(client, 'review_direct_invitation_claim_1114', [invitation.id, contractorC, true]);
  await rpc(contractorC, 'respond_project_invitation', [invitation.token, true]);
  const intent = (await db.query('select consultation_intent from public.project_requests where id=$1', [request])).rows[0];
  assert.equal(intent.consultation_intent, 'private');
  await as(other, () => assert.rejects(db.query('select public.private_interventions_v1($1)', [project]), { code: '42501' }));
  const initial = snapshot.artisans.find(a => a.name === 'Artisan initial');
  const issue = await rpc(client, 'invite_existing_team_v2', [initial.id, null]);
  await rpc(contractor, 'claim_direct_invitation_1114', [issue.token]);
  await rpc(client, 'review_direct_invitation_claim_1114', [issue.id, contractor, true]);
  await rpc(contractor, 'respond_project_invitation', [issue.token, true]);
  const offer = await rpc(contractor, 'submit_direct_offer_v1', [randomUUID(), initial.lots[0].id, 10000000, 30, 'Maçonnerie', null]);
  const awarded = await rpc(client, 'award_bid_item_atomic', [randomUUID(), offer.bid_item_id]);
  const award = awarded.award_item_id;
  const parentAwardId = (await db.query('select award_id from public.award_items where id=$1', [award])).rows[0].award_id;
  const preparedContract = await rpc(client, 'work_contract_command_v1', ['prepare', JSON.stringify({ awardId: parentAwardId, clauses: 'Accord de test isolé, sans signature réelle.' }), 'phase3-contract-prepare']);
  const contractId = preparedContract.contract.id;
  const contractDocumentId = randomUUID();
  await db.query('insert into public.documents(id,project_id,owner_id,object_path,original_name,mime_type,size_bytes,status,share_scope) values($1,$2,$3,$4,$5,$6,$7,$8,$9)', [
    contractDocumentId, project, contractor, `project/${project}/${contractDocumentId}.pdf`, 'contrat-test.pdf', 'application/pdf', 10, 'approved', 'project_members',
  ]);
  await rpc(contractor, 'work_contract_command_v1', ['deposit', JSON.stringify({ contractId, documentId: contractDocumentId }), 'phase3-contract-deposit']);
  const signedContract = await rpc(client, 'work_contract_command_v1', ['confirm', JSON.stringify({ contractId }), 'phase3-contract-confirm']);
  assert.equal(signedContract.contract.state, 'confirmed');
  const immutableContractHash = signedContract.contract.contentHash;
  const payment = async (actor, action, input) => as(actor, () => db.query(
    'select public.lot_payment_command_v1($1,$2::jsonb,$3) result',
    [action, JSON.stringify(input), 'phase3-' + randomUUID()]
  ).then(r => r.rows[0].result));
  const declared = await payment(client, 'declare', {
    awardItemId: award, kind: 'advance', amountMillimes: '13000000',
    paidOn: '2026-12-10', method: 'transfer', historyComplete: true,
  });
  await payment(contractor, 'confirm', { paymentId: declared.paymentId, historyComplete: true });
  const previousProgress = await rpc(contractor, 'record_site_progress_v2', [
    award, null, 'in_progress', 30, 'Avancement antérieur déclaré', [], randomUUID(),
  ]);
  await rpc(client, 'record_site_observation', [previousProgress.id, 'acknowledged', 'Avancement conservé', randomUUID()]);
  const progress = await rpc(contractor, 'record_site_progress_v2', [
    award, null, 'in_progress', 70, 'Avancement déclaré, à vérifier', [], randomUUID(),
  ]);
  await rpc(client, 'record_site_observation', [progress.id, 'disputed', 'Le 70 % est contesté', randomUUID()]);
  const proofId = randomUUID();
  await db.query('insert into public.documents(id,project_id,owner_id,object_path,original_name,mime_type,size_bytes,status,share_scope) values($1,$2,$3,$4,$5,$6,$7,$8,$9)', [
    proofId, project, contractor, `project/${project}/${proofId}.jpg`, 'preuve-intervention.jpg', 'image/jpeg', 10, 'approved', 'project_members',
  ]);
  await db.query('insert into public.site_log_evidence(event_id,project_id,document_id,actor_id) values($1,$2,$3,$4)', [progress.id, project, proofId, contractor]);
  const membership = (await db.query("select id from public.project_members where project_id=$1 and user_id=$2 and status='accepted' and participation_role='contractor'", [project, contractor])).rows[0];
  assert.ok(membership?.id);
  await rpc(client, 'update_project_member', [membership.id, true, false]);
  assert.equal((await db.query('select status from public.project_members where id=$1', [membership.id])).rows[0].status, 'revoked');
  assert.equal((await db.query('select status from public.project_invitations where id=$1', [issue.id])).rows[0].status, 'accepted');
  assert.equal((await db.query('select active from public.award_items where id=$1', [award])).rows[0].active, true);
  assert.equal((await db.query("select dao_private.lot_money_summary($1)->>'confirmedMillimes' value", [award])).rows[0].value, '13000000');
  const stillSigned = await rpc(contractor, 'work_contracts_v1', [parentAwardId]);
  assert.equal(stillSigned.contract.contentHash, immutableContractHash);
  assert.equal(stillSigned.contract.state, 'confirmed');
  const technical = await rpc(client, 'site_execution_snapshot_v2', [project, null, null, 50]);
  const entry = technical.events.find(e => e.id === progress.id);
  assert.equal(entry.percent, 70);
  assert.equal(entry.observations.some(o => o.outcome === 'disputed'), true);
  assert.equal(entry.evidence.some(e => e.document_id === proofId || e.name === 'preuve-intervention.jpg'), true);
  const priorEntry = technical.events.find(e => e.id === previousProgress.id);
  assert.equal(priorEntry.percent, 30);
  assert.equal(priorEntry.observations.some(o => o.outcome === 'acknowledged'), true);

  await rpc(client, 'interrupt_private_intervention_v1', [award, randomUUID(), 'Litige']);
  const before = await rpc(client, 'private_interventions_v1', [project]);
  assert.equal(before.find(x => x.awardItemId === award).active, true);
  assert.equal(before.find(x => x.awardItemId === award).agreedMillimes, '10000000');
  assert.equal(before.find(x => x.awardItemId === award).summary.confirmedMillimes, '13000000');
  await assert.rejects(rpc(other, 'interrupt_private_intervention_v1', [award, randomUUID(), 'Litige']), { code: '42501' });
  await assert.rejects(rpc(contractor, 'record_site_progress_v2', [
    award, null, 'in_progress', 75, 'Nouvel avancement après interruption', [], randomUUID(),
  ]), error => ['23514', '42501'].includes(error.code));
  const originalScope = (await db.query('select scope from public.project_request_versions where request_id=$1 order by version_no desc limit 1', [initial.lots[0].id])).rows[0].scope;
  const overlap = await rpc(client, 'prepare_private_replacement_v1', [award, randomUUID(), originalScope, 4500000, 'Artisan B']);
  await assert.rejects(rpc(client, 'release_private_replacement_v1', [overlap]), { code: '23514', hint: 'replacement_overlap' });
  const proposal = await rpc(client, 'prepare_private_replacement_v1', [award, randomUUID(), 'Travaux restants, périmètre distinct de la maçonnerie', 4500000, 'Artisan B']);
  const replacement = await rpc(client, 'release_private_replacement_v1', [proposal]);
  assert.equal(await rpc(client, 'release_private_replacement_v1', [proposal]), replacement);
  const old = (await db.query('select active,agreed_millimes from public.award_items where id=$1', [award])).rows[0];
  assert.equal(old.active, true); assert.equal(String(old.agreed_millimes), '10000000');
  const after = await rpc(client, 'private_interventions_v1', [project]);
  assert.equal(after.find(x => x.awardItemId === award).proposal.releasedRequestId, replacement);
  const contractAfterReplacement = await rpc(contractor, 'work_contracts_v1', [parentAwardId]);
  assert.equal(contractAfterReplacement.contract.contentHash, immutableContractHash);
  assert.equal(contractAfterReplacement.contract.state, 'confirmed');
  const replacementUser = randomUUID();
  await db.query('insert into auth.users(id) values($1)', [replacementUser]);
  await db.query("insert into public.user_roles(user_id,role) values($1,'contractor')", [replacementUser]);
  await db.query("insert into public.contractor_profiles(user_id,business_name,verification_status) values($1,'Artisan B','pending')", [replacementUser]);
  const updated = await rpc(client, 'existing_team_v2_snapshot', [project]);
  const replacementGroup = updated.artisans.find(a => a.name === 'Artisan B');
  assert.equal(replacementGroup.lots[0].id, replacement);
  const inviteB = await rpc(client, 'invite_existing_team_v2', [replacementGroup.id, null]);
  await rpc(replacementUser, 'claim_direct_invitation_1114', [inviteB.token]);
  await rpc(client, 'review_direct_invitation_claim_1114', [inviteB.id, replacementUser, true]);
  await rpc(replacementUser, 'respond_project_invitation', [inviteB.token, true]);
  const offerB = await rpc(replacementUser, 'submit_direct_offer_v1', [randomUUID(), replacement, 4500000, 15, 'Restant distinct', null]);
  const awardedB = await rpc(client, 'award_bid_item_atomic', [randomUUID(), offerB.bid_item_id]);
  assert.notEqual(awardedB.award_item_id, award);
  const preserved = (await rpc(client, 'private_interventions_v1', [project])).find(x => x.awardItemId === award);
  assert.equal(preserved.active, true);
  assert.equal(preserved.agreedMillimes, '10000000');
  assert.equal(preserved.summary.confirmedMillimes, '13000000');
  assert.equal((await db.query("select dao_private.lot_money_summary($1)->>'confirmedMillimes' value", [awardedB.award_item_id])).rows[0].value, '0');
  const afterReplacement = await rpc(client, 'site_execution_snapshot_v2', [project, null, null, 50]);
  const preservedProgress = afterReplacement.events.find(e => e.id === progress.id);
  assert.equal(preservedProgress.percent, 70);
  assert.equal(preservedProgress.observations.some(o => o.outcome === 'disputed'), true);
  assert.equal(preservedProgress.evidence.some(e => e.name === 'preuve-intervention.jpg'), true);
  const replacementView = await rpc(replacementUser, 'site_execution_snapshot_v2', [project, null, null, 50]);
  assert.equal(replacementView.events.some(e => e.id === progress.id), false);
  assert.equal(replacementView.events.some(e => e.id === previousProgress.id), false);
  await as(replacementUser, async () => {
    const visible = await db.query('select id from public.project_requests where project_id=$1', [project]);
    assert.ok(visible.rows.some(r => r.id === replacement));
    assert.ok(!visible.rows.some(r => r.id === initial.lots[0].id));
  });

  // D receives a second, non-overlapping lot on the active project.
  const contractorD = randomUUID();
  for (const [user, name] of [[contractorD, 'Artisan D']]) {
    await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())', [user,'artisan-d@example.test']);
    await db.query("insert into public.user_roles(user_id,role) values($1,'contractor')", [user]);
    await db.query("insert into public.profiles(user_id,display_name,last_workspace) values($1,$2,'contractor')", [user, name]);
    await db.query("insert into public.contractor_profiles(user_id,business_name,verification_status) values($1,$2,'pending')", [user, name]);
  }
  const offerC = await rpc(contractorC, 'submit_direct_offer_v1', [randomUUID(), request, 6000000, 20, 'Électricité — tableau distinct', null]);
  const awardC = await rpc(client, 'award_bid_item_atomic', [randomUUID(), offerC.bid_item_id]);

  const requestD = await rpc(client, 'add_private_active_lot_v1', [project, randomUUID(), trade, 'Peinture', 'Murs du bureau, périmètre séparé', 'Artisan D']);
  const groupD = (await rpc(client, 'existing_team_v2_snapshot', [project])).artisans.find(a => a.name === 'Artisan D');
  assert.equal(groupD.lots[0].id, requestD);
  const inviteD = await rpc(client, 'invite_existing_team_v2', [groupD.id, 'artisan-d@example.test']);
  const inboxD = await rpc(contractorD, 'my_notifications', [20, null, null, false]);
  assert.ok(inboxD.rows.some(row => row.kind === 'invitation_received' && row.target_id === inviteD.id));
  await rpc(contractorD, 'claim_direct_invitation_1114', [inviteD.token]);
  await rpc(client, 'review_direct_invitation_claim_1114', [inviteD.id, contractorD, true]);
  await rpc(contractorD, 'respond_project_invitation', [inviteD.token, true]);
  const offerD = await rpc(contractorD, 'submit_direct_offer_v1', [randomUUID(), requestD, 1500000, 10, 'Murs du bureau', null]);
  const awardD = await rpc(client, 'award_bid_item_atomic', [randomUUID(), offerD.bid_item_id]);
  const consolidated = await rpc(client, 'project_budget_v1', [project]);
  assert.equal(consolidated.awarded.count, 4);
  assert.equal(consolidated.awarded.amountMillimes, '22000000');
  assert.equal((await db.query("select dao_private.lot_money_summary($1)->>'confirmedMillimes' value", [awardC.award_item_id])).rows[0].value, '0');
  assert.equal((await db.query("select dao_private.lot_money_summary($1)->>'confirmedMillimes' value", [awardD.award_item_id])).rows[0].value, '0');
  const ownLots = async (user) => (await rpc(user, 'lot_payments_snapshot_v1', [project])).lots.map(lot => lot.awardItemId);
  assert.deepEqual(await ownLots(contractorC), [awardC.award_item_id]);
  assert.deepEqual(await ownLots(contractorD), [awardD.award_item_id]);
  assert.deepEqual(await ownLots(replacementUser), [awardedB.award_item_id]);
  await assert.rejects(rpc(other, 'lot_payments_snapshot_v1', [project]), { code: '42501' });

  console.log(JSON.stringify({ suite: 'Phase 3 10k award, signed-paper contract, 13k confirmed, disputed 70%, non-cancelling replacement and private lots', result: 'PASS', scope: 'full PGlite schema, simulated JWT' }));
}
