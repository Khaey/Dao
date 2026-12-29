// Analyse D.A.O. d'une offre (#1012) : chaque prix de l'Artisan situé dans la fourchette D.A.O., HT et matériaux compris.
// Une donnée absente reste absente : rien n'est estimé sans quantité, sans fourchette ou sans savoir ce que le prix comprend.
import type { ComparedOffer, ComparedWork } from '../components/offers/OfferComparison';

export type WorkRange = { workId: string; low: number; high: number; trust: 'medium' | 'low' };
export type AnalysisState = { state: 'off' } | { state: 'locked'; works: number } | { state: 'open'; vatPercent: number; prices: WorkRange[]; reachable: string[] };
export type Verdict = 'in' | 'high' | 'low' | 'missing' | 'no_range' | 'tax' | 'labour' | 'supply' | 'delivery';
export type Amount = { low: number; high: number };
export type AnalysedWork = { id: string; label: string; unit: string | null; quantityMilli: number | null; range: WorkRange | null; ht: number | null; verdict: Verdict };
export type OfferAnalysis = {
  detailed: boolean; works: AnalysedWork[]; compared: number; inside: number; missing: AnalysedWork[];
  /** Fourchette D.A.O. du lot, dans la même taxe que l'offre ; `lotWorks` ouvrages sur le total y sont comptés. */
  lot: Amount | null; lotWorks: number; tax: 'ht' | 'ttc' | null;
  /** Coût probable des ouvrages oubliés, seulement s'ils sont tous estimables. */
  added: Amount | null; probable: Amount | null; trust: 'medium' | 'low' | null; questions: Question[];
};
export type Question = { kind: 'detail' | 'tax' | 'supply' | 'missing' | 'delivery' | 'high' | 'low' | 'exclusions'; labels: string[]; price?: number; unit?: string };

const same = <T,>(values: T[]) => values.length > 0 && values.every(value => value === values[0]) ? values[0] : null;
const median = (values: number[]) => { if (!values.length) return null; const sorted = [...values].sort((a, b) => a - b), middle = sorted.length >> 1; return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2); };
const lineOf = (offer: ComparedOffer, id: string) => offer.lines.find(line => line.work_item_id === id);
/** Montants estimés : au dinar, une précision au millime serait trompeuse. */
const dinar = (millimes: number) => Math.round(millimes / 1000) * 1000;

export function analyseOffer(offer: ComparedOffer, exclusions: string | null, all: ComparedOffer[], works: ComparedWork[], ranges: WorkRange[], vatPercent: number): OfferAnalysis {
  const detailed = offer.lines.some(line => line.work_item_id), vat = 1 + vatPercent / 100;
  const said = same(offer.lines.map(line => line.price_tax)), tax = said === 'ht' || said === 'ttc' ? said : null;
  const supplied = same(offer.lines.map(line => line.supply)) === 'included';
  const rows = works.map((work): AnalysedWork => {
    const line = lineOf(offer, work.id), range = ranges.find(item => item.workId === work.id) ?? null;
    const others = all.flatMap(item => { const other = lineOf(item, work.id); return other ? [other] : []; });
    const quantityMilli = line ? Number(line.quantity_milli) : median(others.map(other => Number(other.quantity_milli)).filter(value => value > 0));
    const price = line ? Number(line.unit_price_millimes) : null;
    const ht = price == null || !line?.price_tax ? null : line.price_tax === 'ttc' ? Math.round(price / vat) : price;
    const verdict: Verdict = !line ? 'missing' : !range ? 'no_range' : line.supply === 'labour_only' ? 'labour' : line.supply !== 'included' ? 'supply' : line.delivery === 'extra' ? 'delivery' : ht == null ? 'tax'
      : ht > range.high ? 'high' : ht < range.low ? 'low' : 'in';
    return { id: work.id, label: work.label, unit: line?.unit ?? others[0]?.unit ?? null, quantityMilli, range, ht, verdict };
  });
  const missing = detailed ? rows.filter(row => row.verdict === 'missing') : [];
  const cost = (list: AnalysedWork[]): Amount | null => list.length && list.every(row => row.range && row.quantityMilli) ? (['low', 'high'] as const).reduce((sum, key) => ({ ...sum, [key]: dinar(list.reduce((total, row) => total + row.range![key] * row.quantityMilli! / 1000, 0) * (tax === 'ttc' ? vat : 1)) }), { low: 0, high: 0 }) : null;
  const known = rows.filter(row => row.range && row.quantityMilli);
  const added = tax && supplied ? cost(missing) : null, compared = rows.filter(row => ['in', 'high', 'low'].includes(row.verdict));
  const lines = rows.filter(row => row.verdict !== 'missing'), named = (verdict: Verdict) => lines.filter(row => row.verdict === verdict);
  const priced = (kind: 'high' | 'low') => named(kind).map((row): Question => ({ kind, labels: [row.label], price: Number(lineOf(offer, row.id)!.unit_price_millimes), unit: lineOf(offer, row.id)!.unit }));
  const questions: Question[] = [
    ...(detailed ? [] : [{ kind: 'detail' as const, labels: [] }]),
    ...(detailed && offer.lines.some(line => !line.price_tax) ? [{ kind: 'tax' as const, labels: [] }] : []),
    ...(detailed && offer.lines.some(line => !line.supply) ? [{ kind: 'supply' as const, labels: [] }] : []),
    ...missing.map(row => ({ kind: 'missing' as const, labels: [row.label] })),
    ...(named('delivery').length ? [{ kind: 'delivery' as const, labels: named('delivery').map(row => row.label) }] : []),
    ...priced('high'), ...priced('low'),
    ...(exclusions?.trim() ? [{ kind: 'exclusions' as const, labels: [exclusions.trim()] }] : []),
  ];
  return { detailed, works: rows, compared: compared.length, inside: compared.filter(row => row.verdict === 'in').length, missing, lot: cost(known), lotWorks: known.length, tax, added,
    probable: added && { low: dinar(offer.priceMillimes + added.low), high: dinar(offer.priceMillimes + added.high) },
    trust: rows.some(row => row.range?.trust === 'low') ? 'low' : rows.some(row => row.range) ? 'medium' : null, questions };
}

/** Une offre complète, plus chère au départ, que celle-ci peut rattraper une fois les oublis comptés. */
export function caughtUp(offer: ComparedOffer, analysis: OfferAnalysis, all: ComparedOffer[], works: ComparedWork[]) {
  if (!analysis.probable || !analysis.tax) return null;
  const complete = (item: ComparedOffer) => works.every(work => lineOf(item, work.id)) && item.lines.every(line => line.price_tax === analysis.tax && line.supply === 'included');
  return all.filter(item => item.itemId !== offer.itemId && item.priceMillimes > offer.priceMillimes && item.priceMillimes <= analysis.probable!.high && complete(item)).sort((a, b) => a.priceMillimes - b.priceMillimes)[0] ?? null;
}
