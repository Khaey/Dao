'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import { cn } from '../../lib/utils';
import { lotIcon } from '../ui/lot-icon';
import { SidePanel } from '../ui/layout';

// Mise en page de la maquette 5 partagée par toutes les rubriques du Référentiel :
// une carte, des puces, une seule ligne de filtres, un tableau ; la fiche s'ouvre dans le panneau de droite.
export function DeckCard({ label, children }: { label: string; children: ReactNode }) {
  return <section aria-label={label} className="space-y-3 rounded-panel border border-deck-line bg-deck-card p-3 min-[701px]:px-5 min-[701px]:py-[18px]">{children}</section>;
}
export function Chips<K extends string>({ label, value, onChange, options }: { label: string; value: K; onChange: (v: K) => void; options: ReadonlyArray<readonly [K, string, number?]> }) {
  return <div role="group" aria-label={label} className="flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{options.map(([id, text, count]) =>
    <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)} className={cn('flex-none whitespace-nowrap rounded-chip border px-[11px] py-1.5 text-[13.5px] min-[701px]:px-3 min-[701px]:py-1 min-[701px]:text-[12.5px]',
      value === id ? 'border-vif bg-vif font-semibold text-white' : 'border-deck-line bg-transparent text-ink hover:bg-sand')}>{text}{count != null && <> <span className={value === id ? 'text-white' : 'text-ink/55'}>{count}</span></>}</button>)}</div>;
}
/** Recherche, listes puis actions : une seule ligne sur ordinateur, deux sur téléphone. */
export function Toolbar({ search, filters, actions }: { search: ReactNode; filters?: ReactNode; actions?: ReactNode }) {
  return <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 min-[701px]:flex min-[701px]:gap-2.5">
    <div className={cn('min-w-0 min-[701px]:flex-1', !actions && 'col-span-2')}>{search}</div>
    {actions && <div className="flex shrink-0 gap-2 min-[701px]:order-last">{actions}</div>}
    {filters && <div className="col-span-2 flex gap-2 min-[701px]:shrink-0 [&>*]:min-w-0 [&>*]:flex-1 min-[701px]:[&>*]:flex-none">{filters}</div>}
  </div>;
}
export function SearchField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return <label className="relative block"><Search aria-hidden="true" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/55" />
    <input type="search" aria-label={label} placeholder={label} value={value} onChange={e => onChange(e.target.value)} className="min-h-10 w-full rounded-field border border-deck-line bg-transparent pl-9 pr-3 text-sm outline-none focus:ring-4 focus:ring-teal/15" /></label>;
}
/** Liste compacte : son nom est dans la première option (« Lot : tous »), sans libellé au-dessus. */
export function SelectField({ label, all, value, onChange, options }: { label: string; all: string; value: string; onChange: (v: string) => void; options: Array<[string, string]> }) {
  return <select aria-label={label} value={value} onChange={e => onChange(e.target.value)} className="min-h-10 w-full truncate rounded-field border border-deck-line bg-transparent px-2 text-[13px] min-[701px]:w-[9.5rem] min-[701px]:px-3 min-[701px]:text-sm">
    <option value="">{all}</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
}
export function LotTitle({ title }: { title: string }) {
  const [Icon, color] = lotIcon(title);
  return <span className="flex min-w-0 items-center gap-2.5"><Icon size={18} aria-hidden="true" className="flex-none" style={{ color }} /><span className="min-w-0 break-words">{title}</span></span>;
}
/** Repère discret en fin de ligne : la ligne entière ouvre la fiche. */
export const openMark = <ChevronRight size={18} aria-hidden="true" className="ml-auto text-ink/45 max-[700px]:hidden" />;

/** Fiche à droite. `onClose` est figé : une relecture des données ne doit pas reprendre le curseur pendant une saisie. */
export function DetailPanel({ kicker, title, sub, onClose, children }: { kicker: string; title: string; sub?: ReactNode; onClose: () => void; children: ReactNode }) {
  const latest = useRef(onClose); useEffect(() => { latest.current = onClose; });
  const close = useRef(() => latest.current()).current;
  return <SidePanel open onClose={close} label={`${kicker} : ${title}`} title={<><p className="text-xs font-bold uppercase tracking-[0.14em] text-teal">{kicker}</p><h2 className="text-xl font-bold text-ink">{title}</h2>{sub && <div className="text-sm text-black/55">{sub}</div>}</>}>{children}</SidePanel>;
}
