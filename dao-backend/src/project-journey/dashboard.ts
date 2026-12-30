// #619 Tableau de bord global : agrégation de synthèses de chantier déjà lues (project_today_v1, schedule_delays_v1).
// Module pur, sans réseau. Lecture seule : aucun calcul contractuel ou financier, aucune valeur inventée.
import { shownPercent, todayProofLabel, type ProjectToday, type TodayLot, type TodayProof } from './today.js';

export type DashboardInput = {
  projectId: string; title: string; today: ProjectToday; projectType?: string;
  /** Retard maximal du chantier en jours ; null quand la lecture des retards a échoué (inconnu, pas zéro). */
  maxDelayDays: number | null;
  /** Décisions qui attendent la personne (project_decisions_v1) ; null quand la lecture a échoué. Absent : compteur de la synthèse. */
  decisions?: number | null;
};
export type DashboardRow = { projectId: string; title: string; projectType: string | null; percent: number; lots: TodayLot[]; delayDays: number | null; decisions: number | null; proof: string | null };

/** Niveau de preuve d'un chantier : le plus fort de ses lots (justificatif joint > déclaré) ; null tant que rien n'a démarré. */
export function projectProofLabel(lots: Pick<TodayLot, 'evidence_count' | 'status' | 'percent'>[]): string | null {
  const labels = lots.map(todayProofLabel);
  return labels.includes('Justificatif joint') ? 'Justificatif joint' : labels.includes('Déclaré') ? 'Déclaré' : null;
}
export type DashboardProof = TodayProof & { projectId: string; projectTitle: string; lotTitle: string | null; level: 'Justificatif joint' };
export type DashboardOverview = {
  projects: number; percent: number; lotsRunning: number; lotsDone: number; lotsTotal: number; decisions: number | null;
  maxDelayDays: number | null; delayProject: string | null; delayKnown: boolean; delayCoverage: { knownProjects: number; totalProjects: number }; rows: DashboardRow[]; proofs: DashboardProof[]; headline: string;
};

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** Moyenne pondérée par les montants attribués, tous chantiers confondus ; 0 seulement s'il n'y a aucun montant. */
export function weightedPercent(lots: Pick<TodayLot, 'agreed_millimes' | 'percent'>[]): number {
  const total = lots.reduce((sum, lot) => sum + Number(lot.agreed_millimes), 0);
  if (total <= 0) return lots.length ? Math.round(lots.reduce((sum, lot) => sum + lot.percent, 0) / lots.length) : 0;
  return Math.round(lots.reduce((sum, lot) => sum + Number(lot.agreed_millimes) * lot.percent, 0) / total);
}

const decisionsOf = (item: DashboardInput) => item.decisions === undefined ? item.today.decisions_pending : item.decisions;

export function aggregateDashboard(inputs: DashboardInput[], proofLimit = 3): DashboardOverview {
  const live = inputs.filter(item => item.today.lots_total > 0);
  const rows: DashboardRow[] = live.map(item => ({
    projectId: item.projectId, title: item.title, projectType: item.projectType ?? null, percent: shownPercent(item.today.global_percent, item.today.lots), lots: item.today.lots,
    delayDays: item.maxDelayDays, decisions: decisionsOf(item), proof: projectProofLabel(item.today.lots),
  }));
  const allLots = live.flatMap(item => item.today.lots);
  const known = live.filter(item => item.maxDelayDays !== null);
  const worst = known.reduce<DashboardInput | null>((best, item) => (!best || (item.maxDelayDays ?? 0) > (best.maxDelayDays ?? 0)) ? item : best, null);
  const maxDelayDays = worst ? worst.maxDelayDays : null;
  const lotTitle = new Map(allLots.map(lot => [lot.award_item_id, lot.title]));
  const proofs = live.flatMap(item => item.today.latest_proofs.map(proof => ({
    ...proof, projectId: item.projectId, projectTitle: item.title, lotTitle: lotTitle.get(proof.award_item_id) ?? null, level: 'Justificatif joint' as const,
  }))).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, proofLimit);
  // Un seul chantier illisible rend le total inconnu : jamais un zéro rassurant.
  const decisions = live.reduce<number | null>((sum, item) => { const count = decisionsOf(item); return sum === null || count === null ? null : sum + count; }, 0);
  const percent = shownPercent(weightedPercent(allLots), allLots);
  const delayCoverage = { knownProjects: known.length, totalProjects: live.length };
  const delayPart = maxDelayDays && maxDelayDays > 0 && worst
    ? ` Retard maximal connu : ${plural(maxDelayDays, 'jour', 'jours')} (${worst.title}), sur ${known.length} chantier${known.length > 1 ? 's' : ''} vérifié${known.length > 1 ? 's' : ''} sur ${live.length}.`
    : '';
  const decisionPart = decisions && decisions > 0 ? ` ${plural(decisions, 'décision vous attend', 'décisions vous attendent')}.` : '';
  const headline = live.length === 0
    ? 'Aucun lot attribué pour le moment : le suivi démarre dès la première attribution.'
    : `${plural(live.length, 'chantier suivi', 'chantiers suivis')} à ${percent} % d’avancement moyen pondéré par les montants.${delayPart}${decisionPart}`;
  return {
    projects: live.length, percent, lotsRunning: live.reduce((s, i) => s + i.today.lots_running, 0), lotsDone: live.reduce((s, i) => s + i.today.lots_done, 0),
    lotsTotal: live.reduce((s, i) => s + i.today.lots_total, 0), decisions, maxDelayDays, delayProject: worst && maxDelayDays ? worst.title : null,
    delayKnown: known.length === live.length && live.length > 0, delayCoverage, rows, proofs, headline,
  };
}
