import { expect, test } from '@playwright/test';
import { awardNextStep } from '../../lib/award-next-step';
import { repeatedWorkLabels, uniqueWorkItems } from '../../components/work-items/work-item-labels';
import type { WorkItem } from '../../components/work-items/workItemsApi';
import type { NativeExecutionLotDTO } from '../../../dao-backend/src/native-tracking/contract';
import type { Snapshot } from '../../lib/precontract';

const item = (id: string, subLotId: string | null, ordinal: number, revision = 1): WorkItem => ({
  id, requestId: 'lot', subLotId, ordinal, revision, label: 'Carrelage et faïence', workId: 'catalogue',
  workCode: null, catalogVersionId: null, catalogVersionCode: null, unitCode: 'm2', custom: false,
  confirmation: 'selected', origin: 'manual', status: 'active', catalogPath: null,
  measurable: true, takeoffs: 0, validatedTakeoffs: 0, subLotCurrent: true,
});
const lot: NativeExecutionLotDTO = {
  requestId: 'lot', requestVersionId: null, title: 'Salle de bain', scope: null, status: 'awarded',
  award: { awardId: 'award', awardItemId: 'award-item', contractorId: null, contractorName: null },
  permissions: { canRead: true, canPrepareChange: false, canDeclareProgress: false, canReviewProgress: true, canAcceptEngagingChange: false, canEditActivities: false },
  dates: { proposed: null, agreed: null, plan: null, observed: null }, progress: null, quantities: [],
  officialSubLots: [], executionSubLots: [], milestones: [], dependencies: [], modalities: null,
};
const agreement: Snapshot = {
  agreement: null, reference: null, current_version: null, versions: [], acceptances: [], events: [],
  permissions: { party_role: 'client', can_propose: false, can_accept: false, can_reject: false },
};
test('ouvrages : identité, révision et distinction des occurrences sans mutation', () => {
  const first = item('one', 'bath', 1), updated = item('one', 'bath', 1, 2), second = item('two', 'shower', 2);
  expect(uniqueWorkItems([first, updated, second])).toEqual([updated, second]);
  const labels = repeatedWorkLabels([first, updated, second], [{ requestId: 'lot', subLots: [
    { id: 'bath', title: 'Baignoire', ordinal: 1 }, { id: 'shower', title: 'Douche', ordinal: 2 },
  ] }]);
  expect(labels.get('one')).toContain('Baignoire');
  expect(labels.get('two')).toContain('Douche');
  expect(repeatedWorkLabels([first, updated], []).size).toBe(0);
  expect(repeatedWorkLabels([item('a', null, 1), item('b', null, 2)], []).size).toBe(0);
  expect(repeatedWorkLabels([item('a', 'bath', 1), item('b', 'bath', 2)], [{ requestId: 'lot', subLots: [{ id: 'bath', title: 'Baignoire', ordinal: 1 }] }]).size).toBe(0);
  expect(first.revision).toBe(1);
});
test('après attribution : action selon les permissions et dates, sans contrat imposé', () => {
  const base = { projectId: 'project', awardId: 'award', requestId: 'lot', role: 'client' as const, agreement, contract: null, today: '2027-01-01', lot };
  expect(awardNextStep({ ...base, agreement: { ...agreement, permissions: { ...agreement.permissions, can_accept: true } } }).href).toContain('/awards/award/conditions');
  expect(awardNextStep({ ...base, agreement: { ...agreement, permissions: { ...agreement.permissions, can_propose: true } } }).text).toContain('facultatifs');
  expect(awardNextStep({ ...base, lot: { ...lot, dates: { ...lot.dates, plan: { start: '2027-02-01', end: null, state: 'draft', revision: 1, source: 'dao_lot_plan' } } } }).text).toContain('planifié');
  expect(awardNextStep(base).optional?.href).toContain('request_id=lot');
  expect(awardNextStep({ ...base, agreement: null }).text).toContain('n’ont pas pu être vérifiées');
  const contractor = awardNextStep({ ...base, role: 'contractor', agreement: { ...agreement, permissions: { ...agreement.permissions, party_role: 'contractor' } },
    lot: { ...lot, progress: { eventId: 'event', percent: 10, status: 'in_progress', at: '2027-01-01', observation: null },
      permissions: { ...lot.permissions, canDeclareProgress: true, canReviewProgress: false } } });
  expect(contractor.label).toContain('Ouvrir le carnet');
  expect(contractor.href).toContain('request_id=lot');
});
