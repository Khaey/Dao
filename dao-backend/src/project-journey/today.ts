// #619 « Aujourd'hui » — lecture de synthèse du chantier (RPC project_today_v1).
// Module pur : types du contrat et formulations affichées, sans accès réseau.

export type TodayLotStatus = 'not_started' | 'in_progress' | 'completed';

export type TodayLot = {
  award_item_id: string; request_id: string; title: string; contractor_name: string;
  agreed_millimes: number; percent: number; status: TodayLotStatus;
  declared_percent?: number | null; declared_status?: TodayLotStatus; agreement_status?: 'not_started' | 'pending' | 'confirmed' | 'contested' | 'evidence_requested';
  declared_event_id?: string | null; official_event_id?: string | null;
  progress_at: string | null; evidence_count: number;
};

export type TodayProof = { created_at: string; document_id: string; name: string; mime_type: string; award_item_id: string };

export type ProjectToday = {
  project_id: string; global_percent: number; weighted_by: 'agreed_millimes';
  lots_total: number; lots_running: number; lots_done: number; decisions_pending: number;
  lots: TodayLot[]; latest_proofs: TodayProof[];
};

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** Avancement affiché : l'arrondi pondéré n'annonce jamais 100 % tant qu'un lot n'est pas terminé (#992). */
export const shownPercent = (percent: number, lots: ReadonlyArray<Pick<TodayLot, 'percent'>>) => percent >= 100 && lots.some(lot => lot.percent < 100) ? 99 : percent;

/** Phrase d'accroche du bandeau, déduite uniquement des chiffres lus (aucun retard inventé). */
export function todayHeadline(t: Pick<ProjectToday, 'global_percent' | 'lots_total' | 'lots_running' | 'lots_done' | 'decisions_pending'>): string {
  if (t.lots_total === 0) return 'Aucun lot attribué pour le moment : le suivi démarre dès la première attribution.';
  const parts = [`Avancement global à ${t.global_percent} %`];
  parts.push(t.lots_done === t.lots_total ? 'tous les lots sont terminés' : `${plural(t.lots_running, 'lot en cours', 'lots en cours')} sur ${t.lots_total}`);
  const base = parts.join(', ') + '.';
  return t.decisions_pending > 0 ? `${base} ${plural(t.decisions_pending, 'décision vous attend', 'décisions vous attendent')}.` : base;
}

/** Phrase du bandeau de la Synthèse : comme todayHeadline, avec le retard maximal lu (jamais inventé : null ou 0 = rien à dire). */
export function synthesisHeadline(t: Pick<ProjectToday, 'global_percent' | 'lots_total' | 'lots_running' | 'lots_done' | 'decisions_pending'>, maxDelayDays: number | null): string {
  if (t.lots_total === 0) return todayHeadline(t);
  const parts = [`Avancement global à ${t.global_percent} %`];
  parts.push(t.lots_done === t.lots_total ? 'tous les lots sont terminés' : `${plural(t.lots_running, 'lot en cours', 'lots en cours')} sur ${t.lots_total}`);
  if (maxDelayDays && maxDelayDays > 0) parts.push(`avec ${plural(maxDelayDays, 'jour', 'jours')} de retard`);
  const base = parts.join(', ') + '.';
  return t.decisions_pending > 0 ? `${base} ${plural(t.decisions_pending, 'décision vous attend', 'décisions vous attendent')}.` : base;
}

export const todayStatusLabel: Record<TodayLotStatus, string> = { not_started: 'Non démarré', in_progress: 'En cours', completed: 'Terminé' };

/** Niveau de preuve provisoire, avant C4 : justificatif joint ou simple déclaration. */
export function todayProofLabel(lot: Pick<TodayLot, 'evidence_count' | 'status' | 'percent'>): string | null {
  if (lot.status === 'not_started' && lot.percent === 0) return null;
  return lot.evidence_count > 0 ? 'Justificatif joint' : 'Déclaré';
}
