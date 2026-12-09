// Simulation en attente de reprise après inscription ou connexion (#601).
// Stockée uniquement dans le navigateur du visiteur ; rien n'est écrit en base avant son compte.
export const SIMULATION_STORAGE_KEY = 'dao-simulation-en-attente';
export type PendingSimulation = { answers?: unknown; reference?: string; savedAt: string; contact: { name: string; email: string; phone: string } | null };

export function readPendingSimulation(): PendingSimulation | null {
  try {
    const value = JSON.parse(localStorage.getItem(SIMULATION_STORAGE_KEY) ?? 'null');
    if ((!value?.answers && !value?.reference) || typeof value?.savedAt !== 'string') return null;
    // Une simulation de plus de 30 jours n'est plus reprise automatiquement.
    if (Date.now() - new Date(value.savedAt).getTime() > 30 * 86400_000) { localStorage.removeItem(SIMULATION_STORAGE_KEY); return null; }
    return value;
  } catch { return null; }
}
export function clearPendingSimulation() {
  try { localStorage.removeItem(SIMULATION_STORAGE_KEY); } catch { /* rien */ }
}
export function savePendingSimulation(value: Omit<PendingSimulation, 'savedAt'>) {
  try { localStorage.setItem(SIMULATION_STORAGE_KEY, JSON.stringify({ ...value, savedAt: new Date().toISOString() })); } catch { /* stockage indisponible */ }
}
