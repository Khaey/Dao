import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Full fresh schema, simulated JWT claims. Real HTTP/JWT remains a separate CI gate.
export async function privateInterventionRealSchema({ db, as, client, other, contractor }) {
  const gov = (await db.query("select id from public.governorates where code='E2E_TEST'")).rows[0].id;
  const trade = (await db.query("select id from public.trades where code='plumbing'")).rows[0].id;
  const project = randomUUID(), operation = randomUUID();
  await as(client, () => db.query('select public.create_existing_team_v2($1,$2,$3,null,null,$4)', [
    project, 'Chantier privé de test', gov,
    JSON.stringify([{ id: randomUUID(), name: 'Artisan initial', lots: [{ id: randomUUID(), title: 'Maçonnerie', trade_id: trade }] }])
  ]));
  await db.query("update public.projects set project_stage='in_progress' where id=$1", [project]);
  const add = () => db.query('select public.add_private_active_lot_v1($1,$2,$3,$4,$5,$6) id',
    [project, operation, trade, 'Électricité', 'Tableau distinct', 'Artisan C']).then(r => r.rows[0].id);
  await as(other, () => assert.rejects(add(), { code: '42501' }));
  const request = await as(client, add);
  assert.equal(await as(client, add), request);
  const snapshot = await as(client, () => db.query('select public.existing_team_v2_snapshot($1) data', [project]).then(r => r.rows[0].data));
  const artisan = snapshot.artisans.find(a => a.name === 'Artisan C');
  assert.equal(artisan.lots[0].id, request);
  const invitation = await as(client, () => db.query('select public.invite_existing_team_v2($1,null) data', [artisan.id]).then(r => r.rows[0].data));
  assert.ok(invitation.id && invitation.token);
  const intent = (await db.query('select consultation_intent from public.project_requests where id=$1', [request])).rows[0];
  assert.equal(intent.consultation_intent, 'private');
  await as(other, () => assert.rejects(db.query('select public.private_interventions_v1($1)', [project]), { code: '42501' }));
  const rpc = (actor, name, args) => as(actor, () => db.query(
    'select public.' + name + '(' + args.map((_, i) => '$' + (i + 1)).join(',') + ') result', args
  ).then(r => r.rows[0].result));
  const initial = snapshot.artisans.find(a => a.name === 'Artisan initial');
  const issue = await rpc(client, 'invite_existing_team_v2', [initial.id, null]);
  await rpc(contractor, 'claim_direct_invitation_1114', [issue.token]);
  await rpc(client, 'review_direct_invitation_claim_1114', [issue.id, contractor, true]);
  await rpc(contractor, 'respond_project_invitation', [issue.token, true]);
  const offer = await rpc(contractor, 'submit_direct_offer_v1', [randomUUID(), initial.lots[0].id, 10000000, 30, 'Maçonnerie', null]);
  const awarded = await rpc(client, 'award_bid_item_atomic', [randomUUID(), offer.bid_item_id]);
  const award = awarded.award_item_id;
  const payment = async (actor, action, input) => as(actor, () => db.query(
    'select public.lot_payment_command_v1($1,$2::jsonb,$3) result',
    [action, JSON.stringify(input), 'phase3-' + randomUUID()]
  ).then(r => r.rows[0].result));
  const declared = await payment(client, 'declare', {
    awardItemId: award, kind: 'advance', amountMillimes: '13000000',
    paidOn: '2026-12-10', method: 'transfer', historyComplete: true,
  });
  await payment(contractor, 'confirm', { paymentId: declared.paymentId, historyComplete: true });
  const progress = await rpc(contractor, 'record_site_progress_v2', [
    award, null, 'in_progress', 70, 'Avancement déclaré, à vérifier', [], randomUUID(),
  ]);
  await rpc(client, 'record_site_observation', [progress.id, 'disputed', 'Le 70 % est contesté', randomUUID()]);
  const technical = await rpc(client, 'site_execution_snapshot_v2', [project, null, null, 50]);
  const entry = technical.events.find(e => e.id === progress.id);
  assert.equal(entry.percent, 70);
  assert.equal(entry.observations.some(o => o.outcome === 'disputed'), true);

  await rpc(client, 'interrupt_private_intervention_v1', [award, randomUUID(), 'Litige']);
  const before = await rpc(client, 'private_interventions_v1', [project]);
  assert.equal(before.find(x => x.awardItemId === award).active, true);
  assert.equal(before.find(x => x.awardItemId === award).agreedMillimes, '10000000');
  assert.equal(before.find(x => x.awardItemId === award).summary.confirmedMillimes, '13000000');
  await assert.rejects(rpc(other, 'interrupt_private_intervention_v1', [award, randomUUID(), 'Litige']), { code: '42501' });
  await assert.rejects(rpc(contractor, 'record_site_progress_v2', [
    award, null, 'in_progress', 75, 'Nouvel avancement après interruption', [], randomUUID(),
  ]), { code: '23514' });
  const proposal = await rpc(client, 'prepare_private_replacement_v1', [award, randomUUID(), 'Travaux restants, périmètre distinct de la maçonnerie', 4500000, 'Artisan B']);
  const replacement = await rpc(client, 'release_private_replacement_v1', [proposal]);
  assert.equal(await rpc(client, 'release_private_replacement_v1', [proposal]), replacement);
  const old = (await db.query('select active,agreed_millimes from public.award_items where id=$1', [award])).rows[0];
  assert.equal(old.active, true); assert.equal(String(old.agreed_millimes), '10000000');
  const after = await rpc(client, 'private_interventions_v1', [project]);
  assert.equal(after.find(x => x.awardItemId === award).proposal.releasedRequestId, replacement);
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
  await as(replacementUser, async () => {
    const visible = await db.query('select id from public.project_requests where project_id=$1', [project]);
    assert.ok(visible.rows.some(r => r.id === replacement));
    assert.ok(!visible.rows.some(r => r.id === initial.lots[0].id));
  });

  console.log(JSON.stringify({ suite: 'Phase 3 10k award, 13k confirmed, disputed 70%, non-cancelling replacement and private lot', result: 'PASS', scope: 'full PGlite schema, simulated JWT' }));
}
