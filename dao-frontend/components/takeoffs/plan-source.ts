// Avertissement de lecture uniquement : aucune modification des quantités ni de l’historique.
type PlanSource = { documentId: string; revisionId: string; version: number; page: number };
type VisibleFamily = { revisions: { id: string; revisionNo: number; isCurrent: boolean; document: { id: string } | null }[] };

export function parsePlanSource(reference?: string): PlanSource | null {
  const match = /^Plan ([0-9a-f-]{36}) · révision ([0-9a-f-]{36}) V(\d+) · p\. (\d+)/i.exec(reference ?? '');
  return match ? { documentId: match[1], revisionId: match[2], version: Number(match[3]), page: Number(match[4]) } : null;
}

export function replacedPlan(families: VisibleFamily[], origin: PlanSource): boolean {
  return families.some(family => {
    const original = family.revisions.find(revision => revision.id === origin.revisionId && revision.document?.id === origin.documentId && revision.revisionNo === origin.version);
    const current = family.revisions.find(revision => revision.isCurrent && revision.document);
    return Boolean(original && current && current.revisionNo > original.revisionNo && current.document?.id !== origin.documentId);
  });
}
