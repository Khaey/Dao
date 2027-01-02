// #619 C4 — Niveaux de preuve, calculés à la lecture depuis les sources existantes (carnet, justificatifs,
// observations Client, contrôles, réception). Aucune donnée nouvelle, aucun effet juridique ou financier.
export type ProofLevel = 'declared' | 'photographed' | 'observed' | 'accepted';
export type ProofInput = {
  /** Justificatifs approuvés joints à l'entrée du carnet. */
  evidenceCount: number;
  /** Issues des observations Client enregistrées sur l'entrée. */
  observations?: readonly ('acknowledged' | 'disputed' | 'technical_validated' | 'question' | 'progress_confirmed' | 'evidence_requested')[];
  /** Contrôle technique du lot validé (source existante). */
  technicalControlPassed?: boolean;
  /** Réception technique acceptée (source existante, pas une réception juridique). */
  receptionAccepted?: boolean;
};
export type ProofResult = { level: ProofLevel; contested: boolean };

export const PROOF_LEVEL_LABELS: Record<ProofLevel, string> = { declared: 'Déclaré', photographed: 'Photographié', observed: 'Constaté', accepted: 'Accepté' };
export const PROOF_LEVEL_ORDER: readonly ProofLevel[] = ['declared', 'photographed', 'observed', 'accepted'];

export function proofLevel(input: ProofInput): ProofResult {
  const observations = input.observations ?? [];
  const contested = observations.includes('disputed');
  let level: ProofLevel = 'declared';
  if (input.evidenceCount > 0) level = 'photographed';
  if (observations.includes('technical_validated') || input.technicalControlPassed) level = 'observed';
  if (input.receptionAccepted) level = 'accepted';
  return { level, contested };
}

/** Teinte de pastille : plus la preuve est forte, plus elle est positive ; une contestation prime. */
export function proofTone(result: ProofResult): 'neutral' | 'waiting' | 'action' | 'success' | 'problem' {
  if (result.contested) return 'problem';
  return ({ declared: 'neutral', photographed: 'waiting', observed: 'action', accepted: 'success' } as const)[result.level];
}
