'use client';
import { AlertTriangle, ArrowDown, ArrowUp, Equal, ListChecks, Tag, Zap, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { QuotePrecision } from '../../../dao-backend/src/lib/quote-line';
import { formatMillimes } from '../../lib/money';
import { cn } from '../../lib/utils';
import { DataTable, type DataColumn } from '../ui';

export type ComparedLine = QuotePrecision & { work_item_id?: string | null; unit: string; quantity_milli: number; unit_price_millimes: number; total_millimes: number };
export type ComparedOffer = { itemId: string; number: number; priceMillimes: number; durationDays: number; lines: ComparedLine[] };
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

/** Une couleur par offre, la même partout : repères, carte et tableau. Le numéro reste toujours écrit. */
const colors = [
  { fill: 'bg-vif', soft: 'bg-vif/10', edge: 'border-vif' }, { fill: 'bg-deck-water', soft: 'bg-deck-water/10', edge: 'border-deck-water' },
  { fill: 'bg-deck-paint', soft: 'bg-deck-paint/10', edge: 'border-deck-paint' }, { fill: 'bg-deck-brick', soft: 'bg-deck-brick/10', edge: 'border-deck-brick' },
];
export const offerColor = (number: number) => colors[(number - 1) % colors.length];
export function OfferChip({ number }: { number: number }) {
  return <span className={cn('inline-flex items-center whitespace-nowrap rounded-pill px-2 py-0.5 text-xs font-bold text-white', offerColor(number).fill)}>{`Offre ${number}`}</span>;
}

/** Une ligne « Délai : 21 jours » de la carte d'une offre. */
export function OfferFact({ label, icon: Icon, tone = 'plain', children }: { label: string; icon: LucideIcon; tone?: 'plain' | 'best' | 'warn' | 'unknown'; children: ReactNode }) {
  return <div className="flex items-center justify-between gap-3 border-b border-deck-line py-2 last:border-0"><dt className="flex shrink-0 items-center gap-2 text-[13px] text-[#5E584F]"><Icon aria-hidden="true" size={16} className={{ plain: 'text-ink/60', best: 'text-deck-green', warn: 'text-deck-amber', unknown: 'text-ink/35' }[tone]} />{label}</dt>
    <dd className={cn('min-w-0 break-words text-right text-sm font-bold', { plain: 'text-ink', best: 'text-emerald-800', warn: 'text-amber-800', unknown: 'font-normal text-ink/60' }[tone])}>{children}</dd></div>;
}

export const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
/** Flèche verte vers le bas = sous la moyenne des offres, flèche rouge vers le haut = au-dessus. */
export function Trend({ value, mean, full = false }: { value: number; mean: number; full?: boolean }) {
  const gap = mean ? Math.round(((value - mean) / mean) * 100) : 0, Icon = gap < 0 ? ArrowDown : gap > 0 ? ArrowUp : Equal;
  const words = gap < 0 ? 'sous la moyenne' : gap > 0 ? 'au-dessus de la moyenne' : 'Dans la moyenne';
  return <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap', full ? 'text-[13px] font-semibold text-ink/75' : 'text-xs')}>
    <span className={cn('inline-flex items-center gap-0.5 font-bold tabular-nums', full && 'rounded-pill px-2 py-1 text-sm text-white', full ? (gap < 0 ? 'bg-[#1f7a4d]' : gap > 0 ? 'bg-red-700' : 'bg-ink/60') : gap < 0 ? 'text-emerald-800' : gap > 0 ? 'text-red-700' : 'text-ink/60')}>
      <Icon aria-hidden="true" size={full ? 16 : 13} strokeWidth={3} className={gap > 0 ? 'motion-safe:animate-rise' : 'motion-safe:animate-drop'} style={{ animationDelay: '.5s' }} />{gap !== 0 && <bdi>{`${Math.abs(gap)} %`}</bdi>}</span>
    <span className={full ? undefined : 'sr-only'}>{words}</span></span>;
}

/** Longueur de la barre = prix : l'écart se voit avant de se lire. */
export function PriceBar({ price, highest, number, thin = false }: { price: number; highest: number; number: number; thin?: boolean }) {
  return <span aria-hidden="true" className={cn('block overflow-hidden rounded-full bg-black/[0.07]', thin ? 'h-1.5' : 'h-3')}><span className={cn('block h-full rounded-full motion-safe:animate-fill', offerColor(number).fill)} style={{ width: `${highest ? Math.max(4, Math.round((price / highest) * 100)) : 0}%` }} /></span>;
}

/** Un segment par ouvrage : plein s'il a un prix, vide sinon. */
export function WorksGauge({ offer, works }: { offer: ComparedOffer; works: ComparedWork[] }) {
  if (!byWork(offer) || works.length > 12) return null;
  const missing = missingWorks(offer, works);
  return <div aria-hidden="true" className="flex gap-1 pt-1">{works.map(work => <span key={work.id} className={cn('h-2 flex-1 rounded-full', missing.includes(work) ? 'border border-dashed border-deck-amber' : 'bg-deck-green')} />)}</div>;
}

const pricedWorks = (offer: ComparedOffer, works: ComparedWork[]) => byWork(offer) ? works.length - missingWorks(offer, works).length : 0;
/** Les offres en tête sur chaque repère ; personne si toutes sont à égalité. */
export function offerLeaders(offers: ComparedOffer[], works: ComparedWork[]) {
  const lead = (value: (offer: ComparedOffer) => number) => { const best = Math.min(...offers.map(value)); return offers.some(offer => value(offer) > best) ? offers.filter(offer => value(offer) === best) : []; };
  return { price: lead(offer => offer.priceMillimes), delay: lead(offer => offer.durationDays), works: works.length && offers.some(byWork) ? lead(offer => -pricedWorks(offer, works)) : [] };
}
export type OfferSort = 'price' | 'delay' | 'works';
export const sortOffers = (offers: ComparedOffer[], works: ComparedWork[], by: OfferSort) => [...offers].sort((a, b) =>
  (by === 'delay' ? a.durationDays - b.durationDays : by === 'works' ? pricedWorks(b, works) - pricedWorks(a, works) : a.priceMillimes - b.priceMillimes) || a.number - b.number);

/** L'essentiel en trois repères, puis ce qui empêche de comparer les prix tels quels. */
export function OfferSummary({ offers, works }: { offers: ComparedOffer[]; works: ComparedWork[] }) {
  const lowest = Math.min(...offers.map(offer => offer.priceMillimes)), fastest = Math.min(...offers.map(offer => offer.durationDays));
  const detailed = works.length ? offers.filter(byWork) : [], priced = (offer: ComparedOffer) => pricedWorks(offer, works);
  const most = Math.max(0, ...detailed.map(priced));
  const tiles: [LucideIcon, string, string, ComparedOffer[], string][] = [
    [Tag, 'bg-deck-green', 'Le prix le plus bas', offers.filter(offer => offer.priceMillimes === lowest), formatMillimes(lowest)],
    [Zap, 'bg-deck-water', 'Le délai le plus court', offers.filter(offer => offer.durationDays === fastest), `${fastest} jour${fastest > 1 ? 's' : ''}`],
  ];
  if (detailed.length) tiles.push([ListChecks, 'bg-deck-paint', 'Le devis le plus complet', detailed.filter(offer => priced(offer) === most), `${most} sur ${works.length}`]);
  const reasons = [
    !sameTerms(offers, 'price_tax') && 'HT ou TTC : ce n’est pas le même prix partout.',
    !sameTerms(offers, 'supply') && 'Matériaux : ils ne sont pas compris partout.',
    detailed.some(offer => priced(offer) < works.length) && 'Ouvrages : certains n’ont pas de prix.',
  ].filter(Boolean) as string[];
  return <>
    <dl className={cn('grid gap-2 sm:gap-3', tiles.length > 2 ? 'grid-cols-3' : 'grid-cols-2')}>{tiles.map(([Icon, fill, label, who, value], index) => <div key={label} style={{ animationDelay: `${index * 80}ms` }} className="relative min-w-0 overflow-hidden rounded-tile border border-deck-line bg-white px-2 pb-2.5 pt-3 motion-safe:animate-rise sm:p-4">
      <span aria-hidden="true" className={cn('absolute inset-x-0 top-0 h-1', fill)} />
      <span aria-hidden="true" className={cn('pointer-events-none absolute -right-7 -top-7 hidden h-24 w-24 rounded-full opacity-10 sm:block', fill)} />
      <span aria-hidden="true" className={cn('absolute right-3 top-4 hidden h-9 w-9 items-center justify-center rounded-full text-white sm:flex', fill)}><Icon size={18} /></span>
      <dt className="text-[11px] leading-tight text-[#5E584F] sm:pr-12 sm:text-[13px]">{label}</dt>
      <dd className="mt-1"><span className="block text-[15px] font-extrabold leading-tight tracking-tight tabular-nums text-ink sm:text-[26px]">{value}</span><span className="mt-1.5 flex flex-wrap gap-1">{who.map(offer => <OfferChip key={offer.itemId} number={offer.number} />)}</span></dd>
    </div>)}</dl>
    {reasons.length > 0 && <div role="note" className="flex items-start gap-2.5 rounded-field border-l-4 border-deck-amber bg-[#FFF0C9] px-3.5 py-2.5 text-sm text-[#5c4400]"><AlertTriangle aria-hidden="true" size={18} className="mt-0.5 shrink-0" />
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
    ...offers.map((offer): DataColumn<ComparedWork> => ({
      id: offer.itemId, header: <OfferChip number={offer.number} />, align: 'right', cell: work => {
        const line = lineOf(offer, work), prices = detailed.flatMap(item => { const other = lineOf(item, work); return other ? [Number(other.unit_price_millimes)] : []; });
        const best = comparable && line && Math.min(...prices) < Math.max(...prices) && Number(line.unit_price_millimes) === Math.min(...prices);
        return <span className="flex items-baseline justify-between gap-3 min-[701px]:block"><span className="min-[701px]:hidden"><OfferChip number={offer.number} /></span>
          {line ? <span className="text-right"><span className={cn('whitespace-nowrap font-bold tabular-nums', best ? 'inline-block rounded-pill bg-[#1f7a4d] px-2 py-0.5 text-white' : 'text-ink')}><bdi>{formatMillimes(Number(line.unit_price_millimes))}</bdi> / <bdi>{line.unit}</bdi></span>{comparable && prices.length > 1 && <span className="ms-2"><Trend value={Number(line.unit_price_millimes)} mean={average(prices)} /></span>}
            <span className="block whitespace-nowrap text-xs tabular-nums text-[#5E584F]"><bdi>{Number(line.quantity_milli) / 1000} {line.unit}</bdi> = <bdi>{formatMillimes(Number(line.total_millimes))}</bdi></span></span>
            : <span className={cn('text-[13px]', byWork(offer) ? 'text-amber-800' : 'text-ink/60')}>{byWork(offer) ? 'Sans prix' : 'Un seul prix'}</span>}</span>;
      },
    })),
  ];
  return <div className="space-y-2"><h4 className="text-sm font-bold text-ink">Prix par ouvrage</h4>
    <div className="overflow-x-auto max-[700px]:[&_td]:w-full"><DataTable deck label={`Prix par ouvrage du lot ${lotTitle}`} rows={works} rowKey={work => work.id} columns={columns} virtualizeAbove={1000} /></div>
    {comparable && <p className="text-xs text-emerald-800">En vert : le prix le plus bas pour cet ouvrage. Flèches : écart avec la moyenne des offres.</p>}</div>;
}
