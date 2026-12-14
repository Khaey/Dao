// #619 E6 — « Ajout par le besoin » : où placer chaque ouvrage choisi dans le référentiel.
// Fonction pure : le lot est proposé d'après le métier du chemin du référentiel (Lot › Sous-lot › Ouvrage) ;
// s'il manque, un lot est à créer. Pour une réparation (lot unique), le premier ouvrage crée le lot.
// Aucune écriture ici : les droits, verrous et l'immuabilité restent appliqués par la base.
export type NeedWork = { workId: string; lotLabel: string; tradeId: string };
export type NeedLot = { requestId: string; title: string; tradeId: string | null; locked: boolean };
export type NeedTarget = { kind: 'existing'; requestId: string; title: string } | { kind: 'new'; tradeId: string; title: string };
export type NeedGroup = { key: string; target: NeedTarget; workIds: string[] };

export function planNeedPlacement(works: NeedWork[], lots: NeedLot[], projectType?: string | null): NeedGroup[] {
  const editable = lots.filter(l => !l.locked);
  const groups = new Map<string, NeedGroup>();
  const single = projectType === 'repair';
  for (const w of works) {
    let key: string; let target: NeedTarget;
    if (single) {
      const first = editable[0];
      key = first ? first.requestId : 'new:single';
      target = first ? { kind: 'existing', requestId: first.requestId, title: first.title } : { kind: 'new', tradeId: works[0].tradeId, title: works[0].lotLabel };
    } else {
      const lot = editable.find(l => l.tradeId === w.tradeId);
      key = lot ? lot.requestId : `new:${w.tradeId}`;
      target = lot ? { kind: 'existing', requestId: lot.requestId, title: lot.title } : { kind: 'new', tradeId: w.tradeId, title: w.lotLabel };
    }
    const group = groups.get(key) ?? { key, target, workIds: [] };
    if (!group.workIds.includes(w.workId)) group.workIds.push(w.workId);
    groups.set(key, group);
  }
  return [...groups.values()];
}
