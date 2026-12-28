'use client';
import { AlertTriangle, CalendarCheck, ListChecks, Tag, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { QuotePrecision } from '../../../dao-backend/src/lib/quote-line';
import { formatMillimes } from '../../lib/money';
import { cn } from '../../lib/utils';
import { DataTable, type DataColumn } from '../ui';

export type ComparedLine = QuotePrecision & { work_item_id?: string | null; unit: string; quantity_milli: number; unit_price_millimes: number; total_millimes: number };
export type ComparedOffer = { itemId: string; priceMillimes: number; durationDays: number; lines: ComparedLine[] };
export type ComparedWork = { id: string; label: string };
type Known = 'price_tax' | 'supply';

/** Valeur commune à tous les postes de l'offre, sinon rien : l'écran dit alors « Non précisé ». */
export function offerTerm(offer: ComparedOffer, key: Known) {
  const value = offer.lines[0]?.[key];
  return value && offer.lines.every(line => line[key] === value) ? value : null;
}
export const byWork = (offer: ComparedOffer) => offer.lines.some(line => line.work_item_id);
export const missingWorks = (offer: ComparedOffer, works: ComparedWork[]) => byWork(offer) ? works.filter(work => !offer.lines.some(line => line.work_item_id === work.id)) : [];
const sameTerms = (offers: ComparedOffer[], key: Known) => new Set(offers.map(offer => offerTerm(offer, key))).size === 1;

/** Une ligne « Délai : 21 jours » de la carte d'une offre. */
export function OfferFact({ label, tone = 'plain', children }: { label: string; tone?: 'plain' | 'best' | 'warn' | 'unknown'; children: ReactNode }) {
  return <div className="flex items-baseline justify-between gap-4 border-b border-deck-line py-2 last:border-0"><dt className="shrink-0 text-[13px] text-[#5E584F]">{label}</dt>
    <dd className={cn('min-w-0 break-words text-right text-sm font-semibold', { plain: 'text-ink', best: 'text-emerald-800', warn: 'text-amber-800', unknown: 'font-normal text-ink/60' }[tone])}>{children}</dd></div>;
}

/** Longueur de la barre = prix : l'écart se voit avant de se lire. */
export function PriceBar({ price, highest, lowest }: { price: number; highest: number; lowest: number }) {
  return <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-sand"><div className={cn('h-full rounded-full', price === lowest ? 'bg-vif' : 'bg-ink/25')} style={{ width: `${highest ? Math.max(4, Math.round((price / highest) * 100)) : 0}%` }} /></div>;
}

/** L'essentiel en trois repères, puis ce qui empêche de comparer les prix tels quels. */
export function OfferSummary({ offers, works }: { offers: ComparedOffer[]; works: ComparedWork[] }) {
  const names = (list: ComparedOffer[]) => list.map(offer => `Offre ${offers.indexOf(offer) + 1}`);
  const lowest = Math.min(...offers.map(offer => offer.priceMillimes)), fastest = Math.min(...offers.map(offer => offer.durationDays));
  const detailed = works.length ? offers.filter(byWork) : [], priced = (offer: ComparedOffer) => works.length - missingWorks(offer, works).length;
  const most = Math.max(0, ...detailed.map(priced));
  const tiles: [LucideIcon, string, string[], string][] = [
    [Tag, 'Le prix le plus bas', names(offers.filter(offer => offer.priceMillimes === lowest)), formatMillimes(lowest)],
    [CalendarCheck, 'Le délai le plus court', names(offers.filter(offer => offer.durationDays === fastest)), `${fastest} jour${fastest > 1 ? 's' : ''}`],
  ];
  if (detailed.length) tiles.push([ListChecks, 'Le devis le plus complet', names(detailed.filter(offer => priced(offer) === most)), `${most} ouvrage${most > 1 ? 's' : ''} sur ${works.length}`]);
  const reasons = [
    !sameTerms(offers, 'price_tax') && 'HT ou TTC : ce n’est pas le même prix partout.',
    !sameTerms(offers, 'supply') && 'Matériaux : ils ne sont pas compris partout.',
    detailed.some(offer => priced(offer) < works.length) && 'Ouvrages : certains n’ont pas de prix.',
  ].filter(Boolean) as string[];
  return <>
    <dl className={cn('grid gap-2 sm:gap-3', tiles.length > 2 ? 'md:grid-cols-3' : 'sm:grid-cols-2')}>{tiles.map(([Icon, label, who, value]) => <div key={label} className="flex items-center gap-3 rounded-field border border-deck-line px-3.5 py-2.5">
      <Icon aria-hidden="true" size={20} className="shrink-0 text-vif" />
      <div className="min-w-0 flex-1"><dt className="text-xs text-[#5E584F]">{label}</dt><dd className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm font-bold text-ink"><span className="flex flex-wrap gap-x-2">{who.map(name => <span key={name}>{name}</span>)}</span><span className="tabular-nums">{value}</span></dd></div>
    </div>)}</dl>
    {reasons.length > 0 && <div role="note" className="flex items-start gap-2.5 rounded-field bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900"><AlertTriangle aria-hidden="true" size={17} className="mt-0.5 shrink-0" />
      <div><p className="font-semibold">Ces prix ne couvrent pas tous la même chose.</p><ul>{reasons.map(reason => <li key={reason}>{reason}</li>)}</ul></div></div>}
  </>;
}

/** Un ouvrage par ligne, une colonne par offre. Le prix le plus bas n'est signalé que si les prix disent la même chose. */
export function WorkPrices({ lotTitle, offers, works }: { lotTitle: string; offers: ComparedOffer[]; works: ComparedWork[] }) {
  const detailed = offers.filter(byWork);
  if (!works.length || detailed.length < 2) return null;
  const comparable = sameTerms(detailed, 'price_tax') && sameTerms(detailed, 'supply');
  const lineOf = (offer: ComparedOffer, work: ComparedWork) => offer.lines.find(line => line.work_item_id === work.id);
  const columns: DataColumn<ComparedWork>[] = [
    { id: 'work', header: 'Ouvrage', cell: work => <span className="font-semibold">{work.label}</span> },
    ...offers.map((offer, index): DataColumn<ComparedWork> => ({
      id: offer.itemId, header: `Offre ${index + 1}`, align: 'right', cell: work => {
        const line = lineOf(offer, work), prices = detailed.flatMap(item => { const other = lineOf(item, work); return other ? [Number(other.unit_price_millimes)] : []; });
        const best = comparable && line && Math.min(...prices) < Math.max(...prices) && Number(line.unit_price_millimes) === Math.min(...prices);
        return <span className="flex items-baseline justify-between gap-3 min-[701px]:block"><span className="text-[13px] text-[#5E584F] min-[701px]:hidden">{`Offre ${index + 1}`}</span>
          {line ? <span className="text-right"><span className={cn('block whitespace-nowrap font-bold tabular-nums', best ? 'text-emerald-800' : 'text-ink')}><bdi>{formatMillimes(Number(line.unit_price_millimes))}</bdi> / <bdi>{line.unit}</bdi></span>
            <span className="block whitespace-nowrap text-xs tabular-nums text-[#5E584F]"><bdi>{Number(line.quantity_milli) / 1000} {line.unit}</bdi> = <bdi>{formatMillimes(Number(line.total_millimes))}</bdi></span></span>
            : <span className={cn('text-[13px]', byWork(offer) ? 'text-amber-800' : 'text-ink/60')}>{byWork(offer) ? 'Sans prix' : 'Un seul prix'}</span>}</span>;
      },
    })),
  ];
  return <div className="space-y-2"><h4 className="text-sm font-bold text-ink">Prix par ouvrage</h4>
    <div className="overflow-x-auto max-[700px]:[&_td]:w-full"><DataTable deck label={`Prix par ouvrage du lot ${lotTitle}`} rows={works} rowKey={work => work.id} columns={columns} virtualizeAbove={1000} /></div>
    {comparable && <p className="text-xs text-emerald-800">En vert : le prix le plus bas pour cet ouvrage.</p>}</div>;
}
