'use client';

// #619 E6 — « Ajout par le besoin » : recherche unifiée dans tout le référentiel publié, sans choisir de lot avant.
// Le lot est proposé d'après le métier du chemin du référentiel et créé s'il manque (pour une réparation, le
// premier ouvrage crée le lot unique). Les ouvrages sont ajoutés par la commande groupée existante (sans quantité
// ni prix) ; un lot créé reste un lot ordinaire du chantier. Aucune règle n'est dupliquée : la base décide.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { fieldClass, primaryAction, secondaryAction } from '../../app/app/projects/_components/ProjectUi';
import { UNIT_SYMBOLS } from '../../../dao-backend/src/btp-takeoff-ui/presentation';
import { suggestGuidedWorks, type GuidedCatalog, type GuidedNature } from '../../../dao-backend/src/btp-reference/guided-selection';
import { planNeedPlacement, type NeedGroup, type NeedLot } from '../../../dao-backend/src/work-import/need-placement';
import { loadGuidedCatalog } from './workItemsApi';

const NATURE_OF: Record<string, GuidedNature> = { construction: 'construction', renovation: 'renovation', extension: 'extension', repair: 'repair', other: 'other' };
const sym = (unit?: string | null) => unit ? UNIT_SYMBOLS[unit] ?? unit : '';
const MAX_RESULTS = 60;

export default function NeedSearch({ lots, projectType, busy, canCreateLot, onSubmit, onClose }: {
  lots: NeedLot[]; projectType?: string | null; busy: boolean; canCreateLot: boolean;
  onSubmit: (groups: NeedGroup[]) => Promise<boolean>; onClose: () => void;
}) {
  const [catalog, setCatalog] = useState<GuidedCatalog | null>(null);
  const [loadError, setLoadError] = useState('');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  useEffect(() => { void loadGuidedCatalog().then(setCatalog).catch(e => setLoadError(e?.message ?? 'Référentiel indisponible.')); }, []);
  const text = query.trim();
  const works = useMemo(() => {
    if (!catalog || text.length < 2) return [];
    const nature = projectType ? NATURE_OF[projectType] : undefined;
    const out = [];
    for (const g of suggestGuidedWorks(catalog, { usage: 'free', nature, text, includeWithoutEvidence: true }).groups)
      for (const s of g.subLots) for (const w of s.works) out.push(w);
    return out;
  }, [catalog, text, projectType]);
  const shown = works.slice(0, MAX_RESULTS);
  // Les ouvrages cochés restent dans le plan même si la recherche change.
  const known = useRef(new Map<string, (typeof works)[number]>());
  for (const w of works) known.current.set(w.workId, w);
  const chosen = picked.map(id => known.current.get(id)).filter((w): w is NonNullable<typeof w> => Boolean(w));
  const plan = planNeedPlacement(chosen.map(w => ({ workId: w.workId, lotLabel: w.path.lot.label, tradeId: w.path.lot.tradeId })), lots, projectType);
  const blocked = !canCreateLot && plan.some(g => g.target.kind === 'new');
  const placeOf = (tradeId: string, lotLabel: string) => planNeedPlacement([{ workId: 'x', lotLabel, tradeId }], lots, projectType)[0].target;
  const toggle = (id: string) => setPicked(all => all.includes(id) ? all.filter(x => x !== id) : [...all, id]);

  return <div className="rounded-xl bg-white p-3 ring-1 ring-teal/20" data-testid="need-search">
    <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold text-ink">Ajouter par le besoin</p>
      <button type="button" className={cn(secondaryAction, 'h-11 w-11 px-0')} onClick={onClose} aria-label="Fermer l’ajout par le besoin"><X size={15} aria-hidden="true" /></button></div>
    <p className="mt-1 text-xs text-ink/60">Cherchez ce que vous voulez faire (carrelage, porte, fuite…). D.A.O. propose le lot d’après le métier ; s’il n’existe pas encore, il est créé.{projectType === 'repair' ? ' Pour une réparation, tous les ouvrages vont dans un seul lot.' : ''}</p>
    <label className="relative mt-2 block"><span className="sr-only">Chercher un besoin</span><Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/45" />
      <input className={cn(fieldClass, 'pl-9')} value={query} onChange={e => setQuery(e.target.value)} placeholder="Chercher un besoin : carrelage, enduit, porte…" aria-label="Chercher un besoin" /></label>
    {loadError && <p role="alert" className="mt-2 text-sm text-red-700">{loadError}</p>}
    {!catalog && !loadError && <p role="status" className="mt-2 text-sm text-ink/60">Chargement du référentiel…</p>}
    {catalog && <div className="mt-2 max-h-80 overflow-y-auto pr-1" role="group" aria-label="Résultats du référentiel">
      {text.length < 2 && <p className="text-sm text-ink/60">{catalog.state !== 'available' ? 'Aucun référentiel publié disponible.' : 'Tapez au moins deux lettres.'}</p>}
      {text.length >= 2 && works.length === 0 && <p className="text-sm text-ink/60">Aucun ouvrage correspondant dans le référentiel publié. Utilisez « Ajouter dans » un lot pour un ouvrage hors référentiel.</p>}
      <ul>{shown.map(w => { const t = placeOf(w.path.lot.tradeId, w.path.lot.label); return <li key={w.workId}><label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg px-2 py-2 text-sm hover:bg-sand">
        <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-teal" checked={picked.includes(w.workId)} onChange={() => toggle(w.workId)} />
        <span className="min-w-0"><span className="text-ink">{w.label}</span> <span className="text-xs text-ink/55">· {sym(w.unit.code)}</span>
          <span className="mt-0.5 block text-[11px] text-ink/60">{w.path.lot.label} › {w.path.subLot.label} · {t.kind === 'existing' ? `lot « ${t.title} »` : <span className="text-amber-900">nouveau lot « {t.title} »</span>}</span></span>
      </label></li>; })}</ul>
      {works.length > shown.length && <p className="mt-1 text-xs text-ink/60">{works.length - shown.length} autre(s) résultat(s) : précisez la recherche.</p>}
    </div>}
    {plan.length > 0 && <ul className="mt-2 space-y-1 text-xs text-ink/70" data-testid="need-plan" aria-label="Où seront placés les ouvrages">
      {plan.map(g => <li key={g.key}>{g.workIds.length} ouvrage(s) → {g.target.kind === 'existing' ? `lot « ${g.target.title} »` : `nouveau lot « ${g.target.title} »`}</li>)}</ul>}
    {blocked && <p role="alert" className="mt-2 text-xs text-amber-900">Le chantier n’est plus en préparation : un nouveau lot ne peut pas être créé ici.</p>}
    <div className="mt-3"><button type="button" className={primaryAction} disabled={busy || blocked || plan.length === 0}
      onClick={() => void onSubmit(plan).then(ok => { if (ok) { setPicked([]); setQuery(''); } })}><Plus size={15} aria-hidden="true" />{chosen.length ? `Ajouter ${chosen.length} ouvrage(s)` : 'Ajouter'}</button></div>
  </div>;
}
