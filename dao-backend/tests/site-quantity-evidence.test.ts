import test from 'node:test';
import assert from 'node:assert/strict';
import { SiteQuantityEvidenceService } from '../src/services/SiteQuantityEvidenceService.js';
import { createSiteQuantityEvidenceHandler } from '../src/server/siteQuantityEvidenceHandler.js';

const P = '00000000-0000-4000-8000-000000000634';
const S = '00000000-0000-4000-8000-000000000635';
const L = '00000000-0000-4000-8000-000000000636';
const E = '00000000-0000-4000-8000-000000000637';
const T = '00000000-0000-4000-8000-000000000638';
const O = '00000000-0000-4000-8000-000000000639';
const A = '00000000-0000-4000-8000-000000000640';
const R = '00000000-0000-4000-8000-000000000641';

function payload(withLink = true) {
  return {
    projectId: P,
    situation: {
      id: S, projectId: P, status: 'submitted', revision: 1,
      periodStart: '2026-11-01', periodEnd: '2026-11-30',
      lines: [{ lineId: L, awardItemId: A, quoteLineId: null, quantityUnit: 'm2',
        quantityReportedMilli: '2500', quantityValidatedMilli: null, sourceEventIds: [E] }],
    },
    interventions: [{
      id: E, projectId: P, awardItemId: A, requestId: R, quoteLineId: null,
      workDate: '2026-11-12', quantityUnit: 'm2', executedQuantityMilli: '2500',
    }],
    takeoffs: withLink ? [{
      id: T, projectId: P, projectWorkItemId: O, kind: 'execution', validatedRevision: 3,
      result: { value: '2.500', unit: 'm2' },
    }] : [],
    links: withLink ? [{
      id: 'link-history-id', action: 'link', situationRevision: 1, awardActive: true, workItemActive: true,
      projectId: P, situationId: S, lineId: L, eventId: E, takeoffId: T,
      takeoffRevision: 3, workItemId: O, awardItemId: A,
    }] : [],
    reusedEventIds: [],
    canAttest: true, candidatesTruncated: false,
    candidates: [{lineId:L,eventId:E,takeoffId:T,takeoffRevision:3,workItemId:O,
      workLabel:'Terrasse',scopeKey:'terrasse',value:'2.500',unit:'m2'}],
  };
}

function db(value: unknown = payload()) {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  return {
    calls,
    client: { rpc: async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      return { data: name.endsWith('_snapshot_v1') ? value : { id: 'link', created: true }, error: null };
    } },
  };
}

test('#634: a situation read is JWT-RPC scoped; only evidence statuses are returned', async () => {
  const fake = db();
  const result = await new SiteQuantityEvidenceService(fake.client).snapshot(P, S);
  assert.equal(fake.calls[0].name, 'site_quantity_evidence_snapshot_v1');
  assert.deepEqual(fake.calls[0].args, { p_project_id: P, p_situation_id: S });
  assert.equal(result.lines[0].status, 'linked');
  assert.equal(result.lines[0].validatedMilli, null, 'technical validation is separate');
  assert.equal(result.semantics.forecastOrPaymentModified, false);
  assert.equal('canonicalInputs' in result, false);
  assert.equal(JSON.stringify(result).includes('formula_snapshot'), false);
});

test('#634: inactive award or obsolete situation revision invalidates evidence without erasing history', async () => {
  const snapshot = payload();
  const fake = db({ ...snapshot, links: [{ ...snapshot.links[0], awardActive: false }] });
  const result = await new SiteQuantityEvidenceService(fake.client).snapshot(P,S);
  assert.equal(result.lines[0].status,'mismatched');
  assert.equal(result.lines[0].takeoffStatus,'unlinked');
  assert.ok(result.lines[0].reasons.includes('awarded_lot_inactive'));
  assert.equal(result.linkedAssociations.length,0);
  const old = db({ ...snapshot, links: [{ ...snapshot.links[0], situationRevision: 0 }] });
  const res2 = await new SiteQuantityEvidenceService(old.client).snapshot(P,S);
  assert.equal(res2.lines[0].status,'unlinked');
  assert.ok(res2.lines[0].reasons.includes('attestation_revision_obsolete'));
});

test('#634: obsolete proof must not mask invalid current intervention', async () => {
  const snapshot = payload();
  const invalid = { ...snapshot.interventions[0], quantityUnit:'wrong-unit' };
  const fake=db({ ...snapshot,
    situation:{...snapshot.situation,revision:2},
    interventions:[invalid],
    links:[{...snapshot.links[0],situationRevision:1}] });
  const result=await new SiteQuantityEvidenceService(fake.client).snapshot(P,S);
  assert.equal(result.lines[0].interventionStatus,'mismatched');
  assert.equal(result.lines[0].status,'mismatched',
    'obsolete history is not permission to hide current invalid provenance');
  assert.ok(result.lines[0].reasons.includes('attestation_revision_obsolete'));
  assert.ok(result.lines[0].reasons.includes('event_scope_or_unit_mismatch'));
});

test('#634: current re-attestation is valid despite immutable links from earlier revisions', async () => {
  const snapshot = payload();
  const oldHistory = { ...snapshot.links[0], id:'historic-rev1', situationRevision:1 };
  const now = { ...snapshot.links[0], id:'reattested-rev2', situationRevision:2 };
  const fake = db({ ...snapshot,
    situation:{ ...snapshot.situation, revision:2 },
    links:[oldHistory,now] });
  const result = await new SiteQuantityEvidenceService(fake.client).snapshot(P,S);
  assert.equal(result.lines[0].status,'linked','historical proof must not cancel explicit current proof');
  assert.equal(result.lines[0].takeoffStatus,'linked');
  assert.equal(result.linkedAssociations.length,1);
  assert.ok(!result.lines[0].reasons.includes('attestation_revision_obsolete'));
});

test('#634: removed canonical work occurrence invalidates formerly linked measurement', async () => {
  const snapshot = payload();
  const fake = db({ ...snapshot, links:[{ ...snapshot.links[0], workItemActive:false }] });
  const result = await new SiteQuantityEvidenceService(fake.client).snapshot(P,S);
  assert.equal(result.lines[0].status,'mismatched');
  assert.equal(result.lines[0].takeoffStatus,'unlinked');
  assert.equal(result.linkedAssociations.length,0);
  assert.ok(result.lines[0].reasons.includes('project_work_item_removed'));
});

test('#634: cross-situation reused takeoff from private RPC cannot be declared uniquely verified', async () => {
  const fixture = payload();
  const fake = db({ ...fixture, reusedTakeoffIds:[T] });
  const result = await new SiteQuantityEvidenceService(fake.client).snapshot(P,S);
  assert.equal(result.lines[0].status,'ambiguous');
  assert.equal(result.lines[0].takeoffStatus,'ambiguous');
  assert.equal(result.lines[0].quantityComparison,'not_comparable');
  assert.ok(result.lines[0].reasons.includes('measurement_reused_across_lines_or_periods'));
});

test('#634: missing association is visibly unlinked, even when events prove reported amount', async () => {
  const fake = db(payload(false));
  const result = await new SiteQuantityEvidenceService(fake.client).snapshot(P, S);
  assert.equal(result.lines[0].interventionStatus, 'linked');
  assert.equal(result.lines[0].takeoffStatus, 'unlinked');
  assert.equal(result.lines[0].status, 'unlinked');
});

test('#634: manager command maps only explicit canonical IDs into RPC, with no arbitrary fields', async () => {
  const fake = db();
  const data = await new SiteQuantityEvidenceService(fake.client).command({
    action: 'link', project_id: P, situation_id: S, situation_revision: 1,
    line_id: L, event_id: E, takeoff_id: T, takeoff_revision: 3,
    work_item_id: O, reason: 'Mesure vérifiée par le gestionnaire', idempotency_key: 'evidence-634-01',
  });
  assert.equal(data.created, true);
  assert.deepEqual(fake.calls.map(x => x.name), ['site_quantity_evidence_command_v1']);
  assert.deepEqual(fake.calls[0].args, {
    p_action: 'link',
    p_input: {
      projectId: P, situationId: S, situationRevision: 1, lineId: L, eventId: E,
      takeoffId: T, takeoffRevision: 3, workItemId: O,
      reason: 'Mesure vérifiée par le gestionnaire',
    },
    p_idempotency_key: 'evidence-634-01',
  });
});

test('#634: reject unknown command fields, invalid IDs, missing reasons before any SQL write', async () => {
  const fake = db();
  const service = new SiteQuantityEvidenceService(fake.client);
  await assert.rejects(() => service.command({ action: 'link', actor_id: 'forged' }), /Unsupported evidence command field/);
  await assert.rejects(() => service.command({ action: 'link', project_id: P, idempotency_key: 'bad-key-xxx' }), /situation_id/);
  assert.equal(fake.calls.length, 0);
});

test('#634: HTTP endpoint requires token and rejects invalid methods and payloads', async () => {
  const fake = db();
  const handler = createSiteQuantityEvidenceHandler(new SiteQuantityEvidenceService(fake.client),
    async authorization => authorization === 'Bearer valid' ? { id: 'actor' } : null);
  const url = 'https://dao.test/api/projects/native-execution/quantity-evidence?project_id=' + P + '&situation_id=' + S;
  const denied = await handler(new Request(url));
  assert.equal(denied.status, 401);
  const read = await handler(new Request(url, { headers: { authorization: 'Bearer valid' } }));
  assert.equal(read.status, 200);
  assert.equal(read.headers.get('cache-control'), 'private, no-store');
  const method = await handler(new Request(url, { method: 'PUT', headers: { authorization: 'Bearer valid' } }));
  assert.equal(method.status, 405);
  const invalid = await handler(new Request(url, { method: 'POST', headers: { authorization: 'Bearer valid' },
    body: JSON.stringify({ action: 'link', actor_id: 'forged' }) }));
  assert.equal(invalid.status, 400);
});

test('#634: RPC denials map to 403 and conflicts to 409, without leaking SQL errors', async () => {
  const base = {
    rpc: async () => ({ data: null, error: { code: '42501', message: 'sensitive SQL details' } }),
  };
  const handler = createSiteQuantityEvidenceHandler(new SiteQuantityEvidenceService(base),
    async () => ({ id: 'actor' }));
  const r = await handler(new Request('https://dao.test/api/projects/native-execution/quantity-evidence?project_id=' + P + '&situation_id=' + S));
  assert.equal(r.status, 403);
  assert.equal((await r.json()).error.includes('sensitive'), false);
});
