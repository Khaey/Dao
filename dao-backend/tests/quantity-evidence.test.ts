import test from 'node:test';
import assert from 'node:assert/strict';
import {
  reconcileExecutionQuantities,
  type ValidatedExecutionTakeoff,
  type QuantityIntervention,
  type QuantitySituation,
  type QuantityEvidenceLink,
} from '../src/services/quantityEvidence.js';

const P = 'project-A', O = 'occurrence-1', A = 'awarded-1', E = 'event-1', T = 'takeoff-1', S = 'situation-1', L = 'line-1';
const takeoff: ValidatedExecutionTakeoff = { id: T, projectId: P, projectWorkItemId: O, kind: 'execution', validatedRevision: 3, result: { value: '2.500', unit: 'm2' } };
const event: QuantityIntervention = { id: E, projectId: P, awardItemId: A, requestId: 'request-1', quoteLineId: null, workDate: '2026-11-12', quantityUnit: 'm2', executedQuantityMilli: '2500' };
const situation: QuantitySituation = { id: S, projectId: P, periodStart: '2026-11-01', periodEnd: '2026-11-30', status: 'submitted',
  lines: [{ lineId: L, awardItemId: A, quoteLineId: null, quantityUnit: 'm2', quantityReportedMilli: '2500',
    quantityValidatedMilli: null, sourceEventIds: [E] }] };
const link: QuantityEvidenceLink = { projectId: P, projectWorkItemId: O, takeoffId: T, takeoffRevision: 3, eventId: E, awardItemId: A, situationId: S, situationLineId: L };

function audit(overrides: {
  takeoffs?: ValidatedExecutionTakeoff[]; interventions?: QuantityIntervention[]; situations?: QuantitySituation[]; links?: QuantityEvidenceLink[];
} = {}) {
  return reconcileExecutionQuantities({ projectId: P, takeoffs: overrides.takeoffs ?? [takeoff],
    interventions: overrides.interventions ?? [event], situations: overrides.situations ?? [situation],
    links: overrides.links ?? [link] });
}

test('#634: a linked execution measurement, intervention and period situation is traceable without side effects', () => {
  const result = audit()[0];
  assert.equal(result.status, 'linked');
  assert.equal(result.interventionStatus, 'linked');
  assert.equal(result.takeoffStatus, 'linked');
  assert.equal(result.quantityComparison, 'equal');
  assert.deepEqual(result.workItemIds, [O]);
  assert.equal(result.validatedMilli, null, 'technical validation is NOT inferred');
});

test('#634: historical situations with no event or measurement remain unlinked, not invalid', () => {
  const line = { ...situation.lines[0], sourceEventIds: [] };
  const result = audit({ situations: [{ ...situation, lines: [line] }], links: [] })[0];
  assert.equal(result.status, 'unlinked');
  assert.equal(result.interventionStatus, 'unlinked');
  assert.equal(result.takeoffStatus, 'unlinked');
  assert.deepEqual(result.reasons, []);
});

test('#634: an event can corroborate a declaration without proving a validated takeoff', () => {
  const result = audit({ links: [] })[0];
  assert.equal(result.interventionStatus, 'linked');
  assert.equal(result.takeoffStatus, 'unlinked');
  assert.equal(result.status, 'unlinked');
});

test('#634: incorrect event amount cannot be presented as reconciled', () => {
  const result = audit({ interventions: [{ ...event, executedQuantityMilli: '2400' }] })[0];
  assert.equal(result.interventionStatus, 'mismatched');
  assert.equal(result.status, 'mismatched');
  assert.ok(result.reasons.includes('intervention_sum_differs'));
});

test('#634: incompatible units, different award and unvalidated revision fail closed', () => {
  const incompatible = audit({ interventions: [{ ...event, quantityUnit: 'm3' }] })[0];
  assert.equal(incompatible.status, 'mismatched');
  const wrongAward = audit({ interventions: [{ ...event, awardItemId: 'awarded-other' }] })[0];
  assert.equal(wrongAward.status, 'mismatched');
  const stale = audit({ links: [{ ...link, takeoffRevision: 2 }] })[0];
  assert.equal(stale.takeoffStatus, 'mismatched');
});

test('#634: no cross-project takeoff or work occurrence is silently associated', () => {
  assert.equal(audit({ takeoffs: [{ ...takeoff, projectId: 'other-project' }] })[0].status, 'mismatched');
  assert.equal(audit({ links: [{ ...link, projectWorkItemId: 'other-occurrence' }] })[0].status, 'mismatched');
});

test('#634: the same event reused across two situation periods is ambiguous, not double counted', () => {
  const later: QuantitySituation = { ...situation, id: 'later', periodStart: '2026-12-01', periodEnd: '2026-12-31',
    lines: [{ ...situation.lines[0], lineId: 'later-line' }] };
  const r = audit({ situations: [situation, later], links: [link, { ...link, situationId: 'later', situationLineId: 'later-line' }] });
  assert.equal(r.length, 2);
  assert.notEqual(r[0].status, 'linked');
  assert.notEqual(r[1].status, 'linked');
  assert.ok(r[0].reasons.includes('event_reused_across_lines'));
});

test('#634: one validated takeoff cited by two interventions is counted ONCE', () => {
  const second: QuantityIntervention = { ...event, id: 'event-two', executedQuantityMilli: '1000' };
  const first: QuantityIntervention = { ...event, executedQuantityMilli: '1500' };
  const multi: QuantitySituation = { ...situation, lines: [{ ...situation.lines[0],
    sourceEventIds: [E, second.id] }] };
  const otherLink: QuantityEvidenceLink = { ...link, eventId: second.id };
  const result = audit({ interventions: [first, second], situations: [multi], links: [link, otherLink] })[0];
  assert.equal(result.interventionStatus,'linked');
  assert.equal(result.takeoffStatus,'linked');
  assert.equal(result.quantityComparison,'equal','same 2.5m2 takeoff must NOT sum to 5m2');
  assert.deepEqual(result.takeoffIds,[T]);
  assert.equal(result.status,'linked');
});

test('#634: two different measurements for the same event are ambiguous, never summed', () => {
  const alternate: ValidatedExecutionTakeoff = { ...takeoff, id: 'alternative',
    result: { value:'1.500',unit:'m2' } };
  const result = audit({ takeoffs:[takeoff,alternate],
    links:[link,{ ...link,takeoffId:'alternative' }] })[0];
  assert.equal(result.takeoffStatus,'ambiguous');
  assert.equal(result.status,'ambiguous');
  assert.equal(result.quantityComparison,'not_comparable');
  assert.ok(result.reasons.includes('incomplete_or_duplicate_measurement_link'));
});

test('#634: optional quote line inherits existing P12 contract without widening a specified quote', () => {
  const specialised = { ...event, quoteLineId: 'quote-line-A' };
  const untargeted = audit({ interventions: [specialised] })[0];
  assert.equal(untargeted.status, 'linked','a P12 line without quoteLineId may cite a more-specific awarded event');
  const specific: QuantitySituation = { ...situation, lines: [{ ...situation.lines[0],
    quoteLineId: 'quote-line-B' }] };
  const refused = audit({ interventions: [specialised], situations: [specific] })[0];
  assert.equal(refused.status, 'mismatched','explicit quote line must match exactly');
});

test('#634: reusing a validated takeoff on DIFFERENT lines is ambiguous, not double counted', () => {
  const otherEvent: QuantityIntervention = { ...event, id:'other-intervention', executedQuantityMilli:'2500' };
  const s2: QuantitySituation = { ...situation, id:'other-situation',
    lines:[{ ...situation.lines[0], lineId:'other-line', sourceEventIds:['other-intervention'] }] };
  const secondLink: QuantityEvidenceLink = { ...link, eventId:otherEvent.id,
    situationId:s2.id,situationLineId:'other-line' };
  const r = audit({ interventions:[event,otherEvent], situations:[situation,s2],
    links:[link,secondLink] });
  assert.equal(r.length,2);
  assert.deepEqual(r.map(x=>x.takeoffStatus),['ambiguous','ambiguous']);
  assert.deepEqual(r.map(x=>x.quantityComparison),['not_comparable','not_comparable']);
  assert.ok(r.every(x=>x.reasons.includes('measurement_reused_across_lines_or_periods')));
  // One line with several distinct intervention IDs sharing the SAME
  // validated takeoff remains allowed and deduplicated (separate test).
});

test('#634: technical validation is compared separately without mutating measured or declared quantity', () => {
  const validatedEqual: QuantitySituation = { ...situation, lines: [{ ...situation.lines[0],
    quantityValidatedMilli: '2500' }] };
  const same = audit({ situations: [validatedEqual] })[0];
  assert.equal(same.quantityComparison, 'equal');
  assert.equal(same.validatedComparison, 'equal');
  assert.equal(same.status, 'linked');
  const validatedDifferent: QuantitySituation = { ...situation, lines: [{ ...situation.lines[0],
    quantityValidatedMilli: '2200' }] };
  const difference = audit({ situations: [validatedDifferent] })[0];
  assert.equal(difference.status, 'linked', 'explicit provenance link is not a quantity equality certificate');
  assert.equal(difference.quantityComparison, 'equal');
  assert.equal(difference.validatedComparison, 'different');
  assert.equal(difference.validatedMilli, '2200', 'canonical technical approval stays unchanged');
  assert.ok(difference.reasons.includes('measurement_differs_from_validated'));
  assert.equal(audit()[0].validatedComparison, 'not_comparable',
    'no technical validation must never be invented from a measured takeoff');
});

test('#634: a measurement and declaration difference is visible, without altering validated quantity', () => {
  const out = audit({ takeoffs: [{ ...takeoff, result: { value: '2.400', unit: 'm2' } }] })[0];
  assert.equal(out.quantityComparison, 'different');
  assert.equal(out.status, 'linked');
  assert.ok(out.reasons.includes('measurement_differs_from_reported'));
});

test('#634: reject fractional milli values instead of using floating point', () => {
  const r = audit({ takeoffs: [{ ...takeoff, result: { value: '2.5001', unit: 'm2' } }] })[0];
  assert.equal(r.takeoffStatus, 'mismatched');
  assert.ok(r.reasons.includes('takeoff_scope_revision_or_unit_mismatch'));
});

test('#634: two occurrences of the same catalog work keep distinct evidence links', () => {
  const other: ValidatedExecutionTakeoff = { ...takeoff, id: 'takeoff-2', projectWorkItemId: 'occurrence-2' };
  const otherEvent: QuantityIntervention = { ...event, id: 'event-2', awardItemId: 'awarded-2' };
  const otherSituation: QuantitySituation = { ...situation, id: 'situation-2', lines: [{
    ...situation.lines[0], lineId: 'line-2', awardItemId: 'awarded-2', sourceEventIds: ['event-2']
  }] };
  const secondLink: QuantityEvidenceLink = { ...link, projectWorkItemId: 'occurrence-2', takeoffId: 'takeoff-2', eventId: 'event-2',
    awardItemId: 'awarded-2', situationId: 'situation-2', situationLineId: 'line-2' };
  const r = audit({ takeoffs: [takeoff, other], interventions: [event, otherEvent], situations: [situation, otherSituation],
    links: [link, secondLink] });
  assert.deepEqual(r.map(x => x.workItemIds), [[O], ['occurrence-2']]);
  assert.deepEqual(r.map(x => x.status), ['linked','linked']);
});
