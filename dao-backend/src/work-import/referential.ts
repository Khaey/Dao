// #836 — Ouvrages du référentiel et leurs prix estimés dans un fichier Excel : export, puis import avec aperçu.
// Module pur : il compare le fichier au référentiel et décrit les changements. La base reste l'autorité et enregistre tout ou rien.
import type { Cell, SheetInput } from '../spreadsheet/xlsx.js';
import { UNIT_ALIASES, fold } from './parse.js';

export const MAX_LINES = 500;
/** Unités pour lesquelles un prix estimé peut exister (contrainte de btp_sim_rates). */
const PRICED_UNITS = ['m', 'm2', 'm3', 'unit', 'package'];
export type RefCatalog = {
  lots: Array<{ id: string; label: string; position: number }>; subLots: Array<{ id: string; lotId: string; label: string; position: number }>;
  works: Array<{ id: string; code: string; subLotId: string; label: string; unitCode: string; position: number; active: boolean }>; units: Array<{ code: string; symbol: string; active: boolean }>;
};
export type RefPrice = { code: string; unitCode: string; label: string; conditions: string; revision: number; amount: number; min: number; max: number };
type Amounts = { amount: number; min: number; max: number; conditions: string };
export type ReferentialChange = { line: number; label: string; kind: 'new' | 'changed' | 'same'; rename: string | null; before: Amounts | null; after: Amounts | null; percent: number | null; errors: string[] };
export type ReferentialImport = {
  prices: Array<Amounts & { code: string; expectedRevision: number }>;
  works: Array<{ id: string; label?: string; price?: Amounts } | { subLotId: string; code: string; label: string; unitCode: string; price?: Amounts }>;
};
export type ReferentialPreview = { lines: ReferentialChange[]; errors: string[]; invalid: number; payload: ReferentialImport | null };

const HEADERS = ['Code (ne pas changer)', 'Lot', 'Sous-lot', 'Ouvrage', 'Unité', 'Prix moyen HT (TND)', 'Minimum HT (TND)', 'Maximum HT (TND)', 'Ce que le prix comprend'];
const COLUMNS: Array<[key: string, pattern: RegExp]> = [['code', /^code\b/], ['lot', /^lots?$/], ['subLot', /^sous[- ]?lots?$/], ['label', /^(ouvrages?|libelle|designation|article|travaux)\b/], ['unit', /^(unites?|u)$/],
  ['min', /^(prix )?min/], ['max', /^(prix )?max/], ['amount', /^(prix|p\.? ?u)\b/], ['conditions', /^(ce que|conditions?|comprend|precisions?)/]];
const EXTRA_LOT = 'Simulateur seulement';
const dinars = (millimes: number) => millimes / 1000;

/** Classeur prêt à modifier : une ligne par ouvrage, listes déroulantes pour le sous-lot et l'unité. */
export function referentialSheets(catalog: RefCatalog, prices: RefPrice[]): SheetInput[] {
  const byCode = new Map(prices.map(p => [p.code, p])), symbol = (code: string) => catalog.units.find(u => u.code === code)?.symbol ?? code;
  const amounts = (p?: RefPrice): Cell[] => p ? [dinars(p.amount), dinars(p.min), dinars(p.max), p.conditions] : [null, null, null, null];
  const lots = [...catalog.lots].sort((a, b) => a.position - b.position), subLots = lots.flatMap(l => catalog.subLots.filter(s => s.lotId === l.id).sort((a, b) => a.position - b.position).map(s => ({ ...s, lot: l.label })));
  const rows = subLots.flatMap(s => catalog.works.filter(w => w.subLotId === s.id && w.active).sort((a, b) => a.position - b.position)
    .map((w): Cell[] => [w.code, s.lot, s.label, w.label, symbol(w.unitCode), ...amounts(byCode.get(w.code))]));
  const extras = prices.filter(p => !p.code.startsWith('btp_work_')).map((p): Cell[] => [p.code, EXTRA_LOT, null, p.label, symbol(p.unitCode), ...amounts(p)]);
  const units = catalog.units.filter(u => u.active && PRICED_UNITS.includes(u.code)).map(u => u.symbol);
  return [
    { name: 'Ouvrages', rows: [HEADERS, ...rows, ...extras], widths: [34, 34, 34, 44, 10, 20, 18, 18, 60], numbers: [5, 6, 7], lists: { 2: `Listes!$A$2:$A$${subLots.length + 1}`, 4: `Listes!$C$2:$C$${units.length + 1}` } },
    { name: 'Listes', rows: [['Sous-lot', 'Lot', 'Unité'], ...Array.from({ length: Math.max(subLots.length, units.length) }, (_, i): Cell[] => [subLots[i]?.label ?? null, subLots[i]?.lot ?? null, units[i] ?? null])], widths: [40, 40, 10] },
  ];
}

const text = (cell: Cell | undefined) => cell == null ? '' : String(cell).replace(/\s+/g, ' ').trim();
/** Dinars → millimes ; `undefined` si la case est vide, `null` si elle n'est pas un montant positif. */
function millimes(cell: Cell | undefined): number | null | undefined {
  const raw = text(cell).replace(/\s|tnd|dt/gi, '').replace(',', '.');
  if (!raw) return undefined;
  const value = Math.round(Number(raw) * 1000);
  return /^\d+(\.\d+)?$/.test(raw) && value > 0 && value < 1e12 ? value : null;
}
/** Une borne suit le prix moyen, au dinar près au-dessus de 10 dinars. */
export function scaleBound(bound: number, from: number, to: number) { const step = to >= 10_000 ? 1000 : 1; return Math.max(1, Math.round(bound * to / from / step) * step); }
const slug = (label: string) => `btp_work_${fold(label).replace(/œ/g, 'oe').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'ouvrage'}`;

export function previewReferentialImport(rows: Cell[][], catalog: RefCatalog, prices: RefPrice[]): ReferentialPreview {
  const fail = (message: string): ReferentialPreview => ({ lines: [], errors: [message], invalid: 0, payload: null });
  const column: Record<string, number> = {};
  const head = rows.slice(0, 10).findIndex(row => (row ?? []).some(c => COLUMNS[3][1].test(fold(text(c)))));
  if (head < 0) return fail('Colonne « Ouvrage » introuvable. Exportez d’abord la liste et partez de ce fichier.');
  rows[head].forEach((cell, x) => { const name = fold(text(cell)), found = name && COLUMNS.find(([key, pattern]) => !(key in column) && pattern.test(name)); if (found) column[found[0]] = x; });
  const body = rows.map((cells, i) => ({ cells: cells ?? [], line: i + 1 })).slice(head + 1).filter(r => r.cells.some(c => text(c)));
  if (!body.length) return fail('Aucune ligne à importer sous les titres de colonnes.');
  if (body.length > MAX_LINES) return fail(`Trop de lignes (${body.length}) : ${MAX_LINES} au maximum. Découpez le fichier.`);

  const priceOf = new Map(prices.map(p => [p.code, p])), seen = new Map<string, number>(), codes = new Set(catalog.works.map(w => w.code));
  const payload: ReferentialImport = { prices: [], works: [] };
  const lines = body.map(({ cells, line }): ReferentialChange => {
    const at = (key: string) => key in column ? cells[column[key]] : undefined, errors: string[] = [];
    const code = text(at('code')), label = text(at('label')), lotName = fold(text(at('lot'))), subName = fold(text(at('subLot'))), unitText = text(at('unit')), note = text(at('conditions'));
    const lotIds = new Set(catalog.lots.filter(l => fold(l.label) === lotName).map(l => l.id));
    let subLots = subName ? catalog.subLots.filter(s => fold(s.label) === subName) : [];
    if (subLots.length > 1 && subLots.some(s => lotIds.has(s.lotId))) subLots = subLots.filter(s => lotIds.has(s.lotId));
    let work = catalog.works.find(w => w.code === code);
    const extra = work ? undefined : prices.find(p => p.code === code && !p.code.startsWith('btp_work_'));
    if (!code && label) {
      const same = catalog.works.filter(w => fold(w.label) === fold(label) && (!subName || subLots.some(s => s.id === w.subLotId)));
      if (same.length > 1) errors.push('Plusieurs ouvrages portent ce nom : précisez le sous-lot.'); else work = same[0];
    }
    if (code && !work && !extra) errors.push('Code inconnu. Pour un nouvel ouvrage, laissez la case Code vide.');
    if (label.length < 2 || label.length > 160) errors.push('Nom de l’ouvrage : 2 à 160 caractères.');
    else if (/[<>{}]/.test(label)) errors.push('Caractères < > { } interdits dans le nom.');
    const unitCode = unitText ? catalog.units.find(u => fold(u.symbol) === fold(unitText) || u.code === unitText)?.code ?? UNIT_ALIASES[fold(unitText)] ?? null : undefined;
    if (unitCode === null) errors.push(`Unité inconnue « ${unitText} ».`);
    const current = work?.unitCode ?? extra?.unitCode;
    if (current && unitCode && unitCode !== current) errors.push('L’unité d’un ouvrage ne change pas : ajoutez un nouvel ouvrage.');
    if (subName && !extra) {
      if (!subLots.length) errors.push(`Sous-lot inconnu « ${text(at('subLot'))} » : voir la feuille Listes.`);
      else if (subLots.length > 1) errors.push('Ce sous-lot existe dans plusieurs lots : précisez le lot.');
      else if (work && subLots[0].id !== work.subLotId) errors.push('Un ouvrage ne change pas de sous-lot : ajoutez un nouvel ouvrage.');
    }
    const isNew = !work && !extra && !code;
    if (isNew && !subName) errors.push('Sous-lot obligatoire pour un nouvel ouvrage.');
    if (isNew && unitCode === undefined) errors.push('Unité obligatoire pour un nouvel ouvrage.');
    if (extra && label !== extra.label) errors.push('Le nom de cette ligne ne change pas.');
    const key = work?.code ?? extra?.code ?? (isNew ? `${subLots[0]?.id}/${fold(label)}` : '');
    if (key && seen.has(key)) errors.push(`Même ouvrage que la ligne ${seen.get(key)}.`); else if (key) seen.set(key, line);

    const price = priceOf.get(work?.code ?? extra?.code ?? '') ?? null, before = price && { amount: price.amount, min: price.min, max: price.max, conditions: price.conditions };
    const amount = millimes(at('amount')); let min = millimes(at('min')), max = millimes(at('max')), after: Amounts | null = null;
    if (amount === null || min === null || max === null) errors.push('Prix : un nombre positif en dinars.');
    else if (amount === undefined) { if (min !== undefined || max !== undefined) errors.push('Prix moyen manquant.'); }
    else {
      // Fourchette vide ou laissée telle quelle : elle suit le nouveau prix moyen ; ±20 % sans prix précédent.
      if (price && amount !== price.amount && (min ?? price.min) === price.min && (max ?? price.max) === price.max) { min = Math.min(amount, scaleBound(price.min, price.amount, amount)); max = Math.max(amount, scaleBound(price.max, price.amount, amount)); }
      min ??= price?.amount === amount ? price.min : Math.min(amount, scaleBound(80, 100, amount)); max ??= price?.amount === amount ? price.max : Math.max(amount, scaleBound(120, 100, amount));
      if (min > amount || amount > max) errors.push('Le prix moyen doit être entre le minimum et le maximum.');
      if (note.length > 300) errors.push('« Ce que le prix comprend » : 300 caractères au maximum.');
      if (!PRICED_UNITS.includes(current ?? unitCode ?? 'm')) errors.push('Pas de prix possible pour cette unité.');
      after = { amount, min, max, conditions: note || price?.conditions || 'Sans précision' };
    }
    const priceChanged = !!after && (!before || (['amount', 'min', 'max', 'conditions'] as const).some(k => after![k] !== before[k]));
    const rename = work && code && label !== work.label ? work.label : null;
    if (!errors.length) {
      if (isNew) {
        const base = slug(label); let next = base;
        for (let n = 2; codes.has(next); n += 1) next = `${base}_${n}`;
        codes.add(next); payload.works.push({ subLotId: subLots[0].id, code: next, label, unitCode: unitCode!, ...(after ? { price: after } : {}) });
      } else {
        if (priceChanged && price) payload.prices.push({ code: price.code, expectedRevision: price.revision, ...after! });
        const first = priceChanged && !price;
        if (work && (rename || first)) payload.works.push({ id: work.id, ...(rename ? { label } : {}), ...(first ? { price: after! } : {}) });
      }
    }
    return { line, label: label || code || '—', kind: isNew ? 'new' : priceChanged || rename ? 'changed' : 'same', rename, before, after: priceChanged ? after : null,
      percent: before && priceChanged ? Math.round((after!.amount / before.amount - 1) * 100) : null, errors };
  });
  const invalid = lines.filter(l => l.errors.length).length;
  return { lines, errors: [], invalid, payload: invalid || !(payload.prices.length + payload.works.length) ? null : payload };
}
