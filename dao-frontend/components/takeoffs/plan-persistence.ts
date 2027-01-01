import { projectApi } from '../../lib/collaboration';
import type { PlanWork } from './plan-work';

export type PlanSummary = { id: string; requestId: string; familyId: string; page: number; currentRevision: number; documentRevisionId: string };
export type PlanLink = { traceId: string; quantityKey: string; takeoffId: string; takeoffRevision: number; planRevision: number;
  workItemId: string; status: string; currentTakeoffRevision: number };
export type SavedPlan = PlanSummary & { projectId: string; revision: number; work: PlanWork; createdAt: string;
  history: { revision: number; documentRevisionId: string; createdAt: string }[]; links: PlanLink[] };
const path = '/api/btp/takeoffs';
export const planPersistence = {
  list: (projectId: string) => projectApi<PlanSummary[]>(path + '?plan_project_id=' + encodeURIComponent(projectId)),
  read: (id: string, revision?: number) => projectApi<SavedPlan>(path + '?plan_workspace_id=' + encodeURIComponent(id) +
    (revision === undefined ? '' : '&revision=' + revision)),
  save: (projectId: string, requestId: string, expected: number, work: PlanWork) =>
    projectApi<SavedPlan>(path, { action: 'plan_save', project_id: projectId, request_id: requestId, expected_revision: expected, work }),
  integrate: (id: string, revision: number, traceId: string, quantityKey: string, itemId: string, expected?: number) =>
    projectApi<SavedPlan>(path, { action: 'plan_integrate', workspace_id: id, revision, trace_id: traceId,
      quantity_key: quantityKey, work_item_id: itemId, expected_takeoff_revision: expected ?? null }),
};
