import { supabaseBrowser } from './supabase-browser';

/** Décisions qui attendent la personne connectée : même lecture que l'onglet Décisions (`project_decisions_v1`). `null` si illisible. */
export async function pendingDecisions(projectId: string): Promise<number | null> {
  const { data, error } = await supabaseBrowser().rpc('project_decisions_v1', { p_project_id: projectId });
  const count = (data as { mineCount?: unknown } | null)?.mineCount;
  return !error && Number.isInteger(count) && (count as number) >= 0 ? count as number : null;
}
