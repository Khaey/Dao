/**
 * #634: forensic read model, NOT a quantity engine.
 * Forecasts, execution takeoffs, interventions and situations retain separate
 * authoritative storage and approval workflows. Nothing here writes an object,
 * assigns a work item by matching a label, or authorises a payment.
 *
 * A link is explicit provenance supplied by a future audited persistence layer.
 * In its absence the read model deliberately says "unlinked".
 */
export type EvidenceStatus = 'linked' | 'unlinked' | 'ambiguous' | 'mismatched';
export type QuantityComparison = 'equal' | 'different' | 'not_comparable';

export type ValidatedExecutionTakeoff = {
  id: string;
  projectId: string;
  projectWorkItemId: string;
  kind: 'execution';
  validatedRevision: number;
  result: { value: string; unit: string } | null;
};

export type QuantityIntervention = {
  id: string;
  projectId: string;
  awardItemId: string;
  requestId: string;
  quoteLineId: string | null;
  workDate: string;
  quantityUnit: string | null;
  executedQuantityMilli: string | null;
};

export type SituationQuantityLine = {
  lineId: string;
  label?: string;
  awardItemId: string;
  quoteLineId: string | null;
  quantityUnit: string;
  quantityReportedMilli: string;
  quantityValidatedMilli: string | null;
  sourceEventIds: string[];
};

export type QuantitySituation = {
  id: string;
  projectId: string;
  periodStart: string;
  periodEnd: string;
  status: string;
  lines: SituationQuantityLine[];
};

/** Explicit association of an awarded occurrence, validated measurement and intervention.
 * An inferred association is NEVER a valid QuantityEvidenceLink.
 */
export type QuantityEvidenceLink = {
  projectId: string;
  projectWorkItemId: string;
  takeoffId: string;
  takeoffRevision: number;
  eventId: string;
  awardItemId: string;
  situationId: string;
  situationLineId: string;
};

export type QuantityLineAudit = {
  situationId: string;
  label: string;
  quantityUnit: string;
  lineId: string;
  periodStart: string;
  periodEnd: string;
  awardItemId: string;
  status: EvidenceStatus;
  interventionStatus: EvidenceStatus;
  takeoffStatus: EvidenceStatus;
  quantityComparison: QuantityComparison;
  validatedComparison: QuantityComparison;
  reportedMilli: string;
  validatedMilli: string | null;
  eventIds: string[];
  workItemIds: string[];
  takeoffIds: string[];
  reasons: string[];
};

const isExactInteger = (v: string) => /^(?:0|[1-9][0-9]*)$/.test(v);
function exactMilli(value: string): bigint | null {
  // A measured decimal can be compared only when expressed in thousandths.
  // Never use floating point for quantities, and never convert units implicitly.
  if (!/^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,3})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * BigInt(1000) + BigInt(fraction.padEnd(3, '0') || '0');
}
function indexById<T extends { id: string }>(items: readonly T[]): Map<string, T[]> {
  const index = new Map<string, T[]>();
  for (const item of items) index.set(item.id, [...(index.get(item.id) ?? []), item]);
  return index;
}
const unique = (values: readonly string[]) => [...new Set(values)].sort();
/** An unqualified P12 situation line may cite a more-specific quote line,
 * but a quote-specific situation must never cite a different quote line. */
function compatibleQuoteLine(eventQuote: string | null, situationQuote: string | null) {
  return situationQuote === null || eventQuote === situationQuote;
}

export function reconcileExecutionQuantities(input: {
  projectId: string;
  takeoffs: readonly ValidatedExecutionTakeoff[];
  interventions: readonly QuantityIntervention[];
  situations: readonly QuantitySituation[];
  links: readonly QuantityEvidenceLink[];
  /** Other situations that cite these events, detected under server-side access rules. */
  reusedEventIds?: readonly string[];
  /** A validated takeoff is attested again on another situation/line. */
  reusedTakeoffIds?: readonly string[];
}): QuantityLineAudit[] {
  const events = indexById(input.interventions);
  const takeoffs = indexById(input.takeoffs);
  const uses = new Map<string, string[]>();
  const measurementUses = new Map<string, Set<string>>();
  for (const link of input.links) {
    const scope = link.situationId + ':' + link.situationLineId;
    const set = measurementUses.get(link.takeoffId) ?? new Set<string>();
    set.add(scope);
    measurementUses.set(link.takeoffId, set);
  }

  for (const s of input.situations) {
    for (const line of s.lines) {
      for (const id of line.sourceEventIds) {
        uses.set(id, [...(uses.get(id) ?? []), s.id + ':' + line.lineId]);
      }
    }
  }

  return input.situations.flatMap(s => s.lines.map(line => {
    const reasons: string[] = [];
    const scope = s.id + ':' + line.lineId;
    const ids = unique(line.sourceEventIds);
    let interventionStatus: EvidenceStatus = 'unlinked';
    let takeoffStatus: EvidenceStatus = 'unlinked';
    let quantityComparison: QuantityComparison = 'not_comparable';
    let validatedComparison: QuantityComparison = 'not_comparable';

    if (s.projectId !== input.projectId) reasons.push('situation_other_project');
    if (!isExactInteger(line.quantityReportedMilli)) reasons.push('invalid_reported_milli');
    if (line.quantityValidatedMilli !== null && !isExactInteger(line.quantityValidatedMilli)) reasons.push('invalid_validated_milli');
    if (line.sourceEventIds.length !== ids.length) reasons.push('duplicate_event_on_line');

    const selected: QuantityIntervention[] = [];
    for (const id of ids) {
      const match = events.get(id) ?? [];
      if (match.length !== 1) {
        reasons.push(match.length ? 'ambiguous_event_id' : 'missing_event');
        continue;
      }
      const event = match[0];
      if (event.projectId !== input.projectId || event.awardItemId !== line.awardItemId ||
          !compatibleQuoteLine(event.quoteLineId, line.quoteLineId) ||
          event.quantityUnit !== line.quantityUnit || event.executedQuantityMilli === null ||
          !isExactInteger(event.executedQuantityMilli)) {
        reasons.push('event_scope_or_unit_mismatch');
        continue;
      }
      if (event.workDate < s.periodStart || event.workDate > s.periodEnd) {
        // A prior intervention may legitimately be billed in another period;
        // it must be reviewed, not silently counted as a matched period.
        reasons.push('event_outside_period');
      }
      if ((uses.get(id) ?? []).some(other => other !== scope)) reasons.push('event_reused_across_lines');
      if (input.reusedEventIds?.includes(id)) reasons.push('event_reused_across_periods');
      selected.push(event);
    }
    if (ids.length > 0) {
      if (selected.length !== ids.length || reasons.some(r => r.includes('mismatch') || r.includes('missing') || r.includes('invalid') || r.includes('duplicate'))) {
        interventionStatus = 'mismatched';
      } else if (reasons.some(r => r.includes('reused') || r.includes('ambiguous') || r === 'event_outside_period')) {
        interventionStatus = 'ambiguous';
      } else {
        const sum = selected.reduce((total, e) => total + BigInt(e.executedQuantityMilli!), BigInt(0));
        interventionStatus = sum.toString() === line.quantityReportedMilli ? 'linked' : 'mismatched';
        if (interventionStatus === 'mismatched') reasons.push('intervention_sum_differs');
      }
    }

    const related = input.links.filter(l => l.projectId === input.projectId &&
      l.situationId === s.id && l.situationLineId === line.lineId);
    const valid: Array<{ link: QuantityEvidenceLink; takeoff: ValidatedExecutionTakeoff }> = [];
    for (const link of related) {
      if (!ids.includes(link.eventId) || link.awardItemId !== line.awardItemId) {
        reasons.push('evidence_link_wrong_award_or_event');
        continue;
      }
      const ms = takeoffs.get(link.takeoffId) ?? [];
      if (ms.length !== 1) {
        reasons.push(ms.length ? 'ambiguous_takeoff_id' : 'missing_takeoff');
        continue;
      }
      const measure = ms[0];
      if (measure.kind !== 'execution' || measure.projectId !== input.projectId ||
          measure.projectWorkItemId !== link.projectWorkItemId ||
          measure.validatedRevision !== link.takeoffRevision ||
          !measure.result || measure.result.unit !== line.quantityUnit ||
          exactMilli(measure.result.value) === null) {
        reasons.push('takeoff_scope_revision_or_unit_mismatch');
        continue;
      }
      valid.push({ link, takeoff: measure });
    }
    if (related.length) {
      if (valid.length !== related.length || reasons.some(r => r.startsWith('evidence_link') || r.startsWith('missing_takeoff') || r.startsWith('takeoff_scope'))) {
        takeoffStatus = 'mismatched';
      } else if (unique(valid.map(v => v.link.eventId)).length !== ids.length ||
                 valid.length !== unique(valid.map(v => v.link.eventId)).length) {
        takeoffStatus = 'ambiguous';
        reasons.push('incomplete_or_duplicate_measurement_link');
      } else if (valid.some(v => (measurementUses.get(v.takeoff.id)?.size ?? 0) > 1
        || input.reusedTakeoffIds?.includes(v.takeoff.id))) {
        takeoffStatus = 'ambiguous';
        reasons.push('measurement_reused_across_lines_or_periods');
      } else {
        takeoffStatus = 'linked';
        // Several interventions may refer to a single validated measurement.
        // Never sum the same takeoff twice, even if it is linked to two events.
        const distinct = new Map(valid.map(v => [v.takeoff.id, v.takeoff]));
        const measured = [...distinct.values()].reduce((acc, t) => acc + exactMilli(t.result!.value)!, BigInt(0));
        quantityComparison = measured.toString() === line.quantityReportedMilli ? 'equal' : 'different';
        if (quantityComparison === 'different') reasons.push('measurement_differs_from_reported');
        // Presentation and technical validation are independent values. An
        // explicit proof link may be valid even when validated != measured;
        // surface the discrepancy without changing either source or payment.
        if (line.quantityValidatedMilli !== null && isExactInteger(line.quantityValidatedMilli)) {
          validatedComparison = measured.toString() === line.quantityValidatedMilli ? 'equal' : 'different';
          if (validatedComparison === 'different') reasons.push('measurement_differs_from_validated');
        }
      }
    }

    let status: EvidenceStatus;
    if (interventionStatus === 'mismatched' || takeoffStatus === 'mismatched' ||
        reasons.some(r => r.startsWith('invalid_') || r === 'situation_other_project')) status = 'mismatched';
    else if (interventionStatus === 'ambiguous' || takeoffStatus === 'ambiguous') status = 'ambiguous';
    else if (interventionStatus === 'linked' && takeoffStatus === 'linked') status = 'linked';
    else status = 'unlinked';

    return {
      situationId: s.id, lineId: line.lineId, label: line.label || 'Ouvrage déclaré', quantityUnit: line.quantityUnit,
      periodStart: s.periodStart, periodEnd: s.periodEnd,
      awardItemId: line.awardItemId, status, interventionStatus, takeoffStatus,
      quantityComparison, validatedComparison,
      reportedMilli: line.quantityReportedMilli, validatedMilli: line.quantityValidatedMilli,
      eventIds: ids, workItemIds: unique(valid.map(v => v.link.projectWorkItemId)),
      takeoffIds: unique(valid.map(v => v.takeoff.id)), reasons: unique(reasons),
    };
  }));
}
