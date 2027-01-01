import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Full fresh schema, simulated JWT claims. Real HTTP/JWT remains a separate CI gate.
export async function privateInterventionRealSchema({ db, as, client, other }) {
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
  console.log(JSON.stringify({ suite: 'Phase 3 private lot, invitation without email and cross-account denial', result: 'PASS', scope: 'full PGlite schema, simulated JWT' }));
}
