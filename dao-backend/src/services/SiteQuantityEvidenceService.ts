import { DomainError } from '../lib/errors.js';
import {
  reconcileExecutionQuantities,
  type ValidatedExecutionTakeoff,
  type QuantityIntervention,
  type QuantitySituation,
  type QuantityEvidenceLink,
} from './quantityEvidence.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9._:-]{8,120}$/;

function id(value: unknown, name: string) {
  if (typeof value !== 'string' || !UUID.test(value)) throw new DomainError(name + ' must be a UUID', 'BAD_REQUEST');
  return value.toLowerCase();
}
function revision(value: unknown, name: string) {
  if (!Number.isSafeInteger(value) || Number(value) < 1) throw new DomainError(name + ' must be a positive revision', 'BAD_REQUEST');
  return value as number;
}
function boundedReason(value: unknown) {
  if (typeof value !== 'string' || value.trim().length < 8 || value.trim().length > 500) {
    throw new DomainError('reason must contain 8–500 characters', 'BAD_REQUEST');
  }
  return value.trim();
}
function array<T>(value: unknown): T[] { return Array.isArray(value) ? value as T[] : []; }
function normalizedInteger(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value);
  return /^(0|[1-9][0-9]*)$/.test(text) ? text : null;
}

/**
 * Read/command facade for the SINGLE quantity evidence association.
 * RLS/permissions and checks against awards, situations and validated
 * execution revisions are enforced in the SQL RPC, never inferred in TS.
 */
export class SiteQuantityEvidenceService {
  constructor(private readonly db: { rpc(name: string, args: Record<string, unknown> ): PromiseLike<{ data: any; error: any }> }) {}

  private async rpc(name: string, args: Record<string, unknown>) {
    const { data, error } = await this.db.rpc(name, args);
    if (error) throw error;
    if (!data) throw new DomainError('Quantity evidence unavailable', 'UNAVAILABLE');
    return data;
  }

  async snapshot(projectId: unknown, situationId: unknown) {
    const project = id(projectId, 'project_id');
    const situation = id(situationId, 'situation_id');
    const source = await this.rpc('site_quantity_evidence_snapshot_v1',
      { p_project_id: project, p_situation_id: situation });
    const details = source.situation;
    if (!details || details.id !== situation || details.projectId !== project) {
      throw new DomainError('Invalid quantity evidence snapshot', 'UNAVAILABLE');
    }
    const normalizedSituation: QuantitySituation = {
      id: details.id, projectId: details.projectId,
      periodStart: details.periodStart, periodEnd: details.periodEnd, status: details.status,
      lines: array<Record<string, unknown>>(details.lines).map(line => ({
        lineId: String(line.lineId), label: String(line.label ?? 'Ouvrage déclaré'), awardItemId: String(line.awardItemId),
        quoteLineId: typeof line.quoteLineId === 'string' ? line.quoteLineId : null,
        quantityUnit: String(line.quantityUnit),
        quantityReportedMilli: String(line.quantityReportedMilli),
        quantityValidatedMilli: normalizedInteger(line.quantityValidatedMilli),
        sourceEventIds: array<string>(line.sourceEventIds).map(String),
      })),
    };
    const interventions: QuantityIntervention[] = array<Record<string, unknown>>(source.interventions).map(e => ({
      id: String(e.id), projectId: String(e.projectId), awardItemId: String(e.awardItemId),
      requestId: String(e.requestId), quoteLineId: typeof e.quoteLineId === 'string' ? e.quoteLineId : null,
      workDate: String(e.workDate), quantityUnit: typeof e.quantityUnit === 'string' ? e.quantityUnit : null,
      executedQuantityMilli: normalizedInteger(e.executedQuantityMilli),
    }));
    const takeoffs: ValidatedExecutionTakeoff[] = array<Record<string, unknown>>(source.takeoffs).map(t => ({
      id: String(t.id), projectId: String(t.projectId),
      projectWorkItemId: String(t.projectWorkItemId), kind: 'execution',
      validatedRevision: Number(t.validatedRevision),
      result: t.result && typeof t.result === 'object'
        ? { value: String((t.result as Record<string, unknown>).value), unit: String((t.result as Record<string, unknown>).unit) } : null,
    }));
    const currentRevision = Number(details.revision);
    const rawLinks = array<Record<string, unknown>>(source.links);
    const links: QuantityEvidenceLink[] = rawLinks
      .filter(x => x.action === 'link' && Number(x.situationRevision) === currentRevision
        && x.awardActive === true && x.workItemActive === true)
      .map(x => ({
        projectId: String(x.projectId), situationId: String(x.situationId),
        situationLineId: String(x.lineId), eventId: String(x.eventId),
        takeoffId: String(x.takeoffId), takeoffRevision: Number(x.takeoffRevision),
        projectWorkItemId: String(x.workItemId), awardItemId: String(x.awardItemId),
      }));
    const audits = reconcileExecutionQuantities({ projectId: project, situations: [normalizedSituation],
      interventions, takeoffs, links, reusedEventIds: array<string>(source.reusedEventIds),
      reusedTakeoffIds: array<string>(source.reusedTakeoffIds) })
      .map(row => {
        // Old evidence is never erased. However a manager may re-attest the
        // SAME line on a later situation revision. That current attestation
        // must supersede (not be invalidated by) its older history.
        const hasCurrentLiveLink = links.some(x => x.situationLineId === row.lineId);
        const obsolete = !hasCurrentLiveLink && rawLinks.some(x =>
          x.action === 'link' && String(x.lineId) === row.lineId
          && Number(x.situationRevision) !== currentRevision);
        const inactive = rawLinks.some(x => x.action === 'link'
          && String(x.lineId) === row.lineId
          && Number(x.situationRevision) === currentRevision
          && x.awardActive === false);
        const removedWork = rawLinks.some(x => x.action === 'link'
          && String(x.lineId) === row.lineId
          && Number(x.situationRevision) === currentRevision
          && x.workItemActive === false);
        if (!obsolete && !inactive && !removedWork) return row;
        // A stale association may coexist with a genuinely mismatched
        // intervention. Never downgrade that stronger warning to "unlinked".
        const severity = inactive || removedWork || row.status === 'mismatched'
          ? 'mismatched' : row.status === 'ambiguous' ? 'ambiguous' : 'unlinked';
        return { ...row, status: severity as typeof row.status,
          reasons: [...new Set([...row.reasons,
            ...(inactive ? ['awarded_lot_inactive'] : []),
            ...(removedWork ? ['project_work_item_removed'] : []),
            ...(obsolete ? ['attestation_revision_obsolete'] : [])])].sort() };
      });
    const canAttest = source.canAttest === true && details.status !== 'withdrawn';
    const candidates = canAttest ? array<Record<string, unknown>>(source.candidates).map(x => ({
      lineId: String(x.lineId), eventId: String(x.eventId),
      takeoffId: String(x.takeoffId), takeoffRevision: Number(x.takeoffRevision),
      workItemId: String(x.workItemId), workLabel: String(x.workLabel),
      scopeKey: String(x.scopeKey), value: String(x.value), unit: String(x.unit),
    })) : [];
    return { projectId: project, situationId: situation, situationRevision: currentRevision,
      status: details.status, lines: audits, associationCount: links.length,
      linkedAssociations: links.map(x => ({ lineId: x.situationLineId, eventId: x.eventId,
        takeoffId: x.takeoffId, takeoffRevision: x.takeoffRevision, workItemId: x.projectWorkItemId })),
      canAttest, candidates, candidatesTruncated: canAttest && source.candidatesTruncated === true,
      semantics: { measurement: 'validated_execution_takeoff', intervention: 'declaration',
        situation: 'reported_vs_technically_validated', missingLink: 'unlinked_not_verified',
        forecastOrPaymentModified: false },
    };
  }

  async command(input: Record<string, unknown>) {
    const allowed = new Set(['action','project_id','situation_id','situation_revision','line_id',
      'event_id','takeoff_id','takeoff_revision','work_item_id','reason','idempotency_key']);
    if (Object.keys(input).some(k => !allowed.has(k))) {
      throw new DomainError('Unsupported evidence command field', 'BAD_REQUEST');
    }
    if (input.action !== 'link' && input.action !== 'unlink') {
      throw new DomainError('Invalid evidence command', 'BAD_REQUEST');
    }
    if (typeof input.idempotency_key !== 'string' || !KEY.test(input.idempotency_key)) {
      throw new DomainError('Invalid idempotency key', 'BAD_REQUEST');
    }
    return this.rpc('site_quantity_evidence_command_v1', {
      p_action: input.action,
      p_input: {
        projectId: id(input.project_id, 'project_id'),
        situationId: id(input.situation_id, 'situation_id'),
        situationRevision: revision(input.situation_revision, 'situation_revision'),
        lineId: id(input.line_id, 'line_id'),
        eventId: id(input.event_id, 'event_id'),
        takeoffId: id(input.takeoff_id, 'takeoff_id'),
        takeoffRevision: revision(input.takeoff_revision, 'takeoff_revision'),
        workItemId: id(input.work_item_id, 'work_item_id'),
        reason: boundedReason(input.reason),
      },
      p_idempotency_key: input.idempotency_key,
    });
  }
}
