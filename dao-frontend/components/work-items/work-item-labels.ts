import type { WorkItem, WorkItemLot } from './workItemsApi';

/** Un chevauchement de pages peut répéter un ID. Deux IDs distincts restent deux occurrences. */
export function uniqueWorkItems(items: WorkItem[]): WorkItem[] {
  const byId = new Map<string, WorkItem>();
  for (const item of items) {
    const previous = byId.get(item.id);
    if (!previous || item.revision > previous.revision) byId.set(item.id, item);
  }
  return [...byId.values()];
}

/** Étiquette de contexte, jamais une déduction de l’identité métier à partir du nom. */
export function repeatedWorkLabels(items: WorkItem[], lots: Array<Pick<WorkItemLot, 'requestId' | 'subLots'>>) {
  const groups = new Map<string, WorkItem[]>();
  for (const item of uniqueWorkItems(items)) {
    const key = JSON.stringify([item.requestId, item.label.trim().toLocaleLowerCase('fr')]);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const result = new Map<string, string>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    // Deux identités dans le même lot sans sous-lots distincts peuvent être un doublon métier.
    // Ne pas leur inventer une différence : l’arbitrage porte sur les données sources.
    const subIds = group.map(item => item.subLotCurrent ? item.subLotId : null);
    if (subIds.some(id => !id) || new Set(subIds).size !== group.length) continue;
    if (group.some(item => !lots.find(l => l.requestId === item.requestId)?.subLots.some(s => s.id === item.subLotId))) continue;
    group.sort((a, b) => a.ordinal - b.ordinal || a.id.localeCompare(b.id));
    group.forEach((item, index) => {
      const sub = lots.find(l => l.requestId === item.requestId)?.subLots.find(s => s.id === item.subLotId);
      const place = sub ? `Sous-lot : ${sub.title}` : item.subLotId ? 'Sous-lot remplacé' : 'Directement dans le lot';
      result.set(item.id, `${place} · occurrence ${index + 1}`);
    });
  }
  return result;
}
