import { createHash, randomBytes } from 'node:crypto';

export const VISIT_PAGES = ['accueil', 'simulateur', 'demonstration', 'professionnels', 'inscription', 'connexion', 'espace', 'autres'] as const;
export type VisitPage = typeof VISIT_PAGES[number];
export type VisitBatch = { day: string; visitors: number; views: Partial<Record<VisitPage, number>> };

const MAX_VISITORS = 50_000, MAX_VIEWS_PER_VISITOR = 300;
const ROBOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|monitor|curl|wget|python/i;
const tunisDay = (at: number) => new Date(at).toLocaleDateString('en-CA', { timeZone: 'Africa/Tunis' });

/**
 * Compte les visites sans suivre personne. Pour ne pas compter deux fois la même visite d'un jour, une empreinte
 * reste en mémoire : elle dépend d'une clé tirée au hasard chaque jour, jamais écrite, donc inexploitable ensuite.
 * Seuls des totaux partent en base. Un redémarrage du serveur peut recompter un visiteur du jour.
 */
export function createVisitCounter(save: (batch: VisitBatch) => Promise<void>, now: () => number = Date.now) {
  let day = '', key = randomBytes(32), seen = new Map<string, number>();
  let waiting: VisitBatch[] = [], saving = false;
  return {
    record(page: unknown, address: string | null, agent: string | null) {
      if (!VISIT_PAGES.includes(page as VisitPage) || !address || !agent || ROBOT.test(agent)) return false;
      const today = tunisDay(now());
      if (today !== day) { day = today; key = randomBytes(32); seen = new Map(); }
      const mark = createHash('sha256').update(key).update(`${address}\n${agent}`).digest('base64url').slice(0, 22);
      const views = seen.get(mark) ?? 0;
      if (views >= MAX_VIEWS_PER_VISITOR || (!views && seen.size >= MAX_VISITORS)) return false;
      seen.set(mark, views + 1);
      let batch = waiting.find(item => item.day === today);
      if (!batch) waiting.push(batch = { day: today, visitors: 0, views: {} });
      if (!views) batch.visitors++;
      batch.views[page as VisitPage] = (batch.views[page as VisitPage] ?? 0) + 1;
      return true;
    },
    /** Écrit les totaux en attente ; un échec les garde pour la minute suivante, sauf s'ils datent de plus d'un jour. */
    async flush() {
      if (saving || !waiting.length) return;
      saving = true;
      const batches = waiting; waiting = [];
      const yesterday = tunisDay(now() - 86_400_000);
      for (const batch of batches) {
        if (batch.day < yesterday) continue;
        try { await save(batch); }
        catch {
          console.error('DAO site visits: unavailable');
          const next = waiting.find(item => item.day === batch.day);
          if (!next) waiting.push(batch);
          else { next.visitors += batch.visitors; for (const [page, n] of Object.entries(batch.views)) next.views[page as VisitPage] = (next.views[page as VisitPage] ?? 0) + n; }
        }
      }
      saving = false;
    },
  };
}
