// #619 E4 — Import tableur des ouvrages : collage depuis un tableur ou fichier CSV.
// Module pur (aucun accès réseau ni base) : il produit un aperçu ligne par ligne. L'écriture passe ensuite
// par la commande groupée `add_many` (tout ou rien) ; la base reste l'autorité (unités, sous-lots, verrous).
// Aucune quantité ni prix n'est lu ici : seules les colonnes Ouvrage, Unité et Sous-lot existent.
export const IMPORT_MAX_LINES = 500;

export const UNIT_ALIASES: Record<string, string> = {
  m: 'm', ml: 'm', 'm.l': 'm', 'm.l.': 'm', metre: 'm', mètre: 'm', 'mètre linéaire': 'm', 'metre lineaire': 'm',
  m2: 'm2', 'm²': 'm2', 'metre carre': 'm2', 'mètre carré': 'm2', m3: 'm3', 'm³': 'm3', 'metre cube': 'm3', 'mètre cube': 'm3',
  u: 'unit', unit: 'unit', unite: 'unit', 'unité': 'unit', piece: 'unit', 'pièce': 'unit', pce: 'unit', nb: 'unit', ens: 'unit',
  kg: 'kg', h: 'hour', hr: 'hour', heure: 'hour', heures: 'hour', hour: 'hour',
  ff: 'package', forfait: 'package', fft: 'package', package: 'package',
};

export type ImportRow = { line: number; label: string; unitCode: string | null; subLotId: string | null; errors: string[] };
export type ImportPreview = { rows: ImportRow[]; hasHeader: boolean; delimiter: string; errors: string[]; valid: number; invalid: number };
export type ImportSubLot = { id: string; title: string };

export const fold = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const HEADER_LABEL = /^(ouvrage|ouvrages|libelle|designation|description|travaux|article)$/;
const HEADER_UNIT = /^(unite|unit|u)$/;
const HEADER_SUB = /^(sous-?lot|sous lot|zone|piece)$/;

/** Découpe une ligne CSV/TSV en respectant les guillemets (RFC 4180 simplifiée). */
export function splitLine(text: string, delimiter: string): string[] {
  const out: string[] = []; let cell = ''; let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delimiter) { out.push(cell.trim()); cell = ''; } else cell += ch;
  }
  out.push(cell.trim());
  return out;
}

export function detectDelimiter(text: string): string {
  const first = text.split(/\r?\n/).find(l => l.trim()) ?? '';
  for (const d of ['\t', ';']) if (first.includes(d)) return d;
  return ',';
}

export function parseWorkImport(text: string, subLots: ImportSubLot[] = []): ImportPreview {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).map((raw, index) => ({ raw, line: index + 1 })).filter(l => l.raw.trim());
  const empty = { rows: [], hasHeader: false, delimiter: ',', valid: 0, invalid: 0 };
  if (lines.length === 0) return { ...empty, errors: ['Collez au moins une ligne : un ouvrage par ligne, unité et sous-lot facultatifs.'] };
  const delimiter = detectDelimiter(text);
  const cells = lines.map(l => ({ line: l.line, cells: splitLine(l.raw, delimiter) }));
  const head = cells[0].cells.map(fold);
  const hasHeader = head.some(c => HEADER_LABEL.test(c)) && !head.every(c => c === '');
  let labelCol = 0; let unitCol = 1; let subCol = 2;
  if (hasHeader) {
    labelCol = head.findIndex(c => HEADER_LABEL.test(c));
    unitCol = head.findIndex(c => HEADER_UNIT.test(c));
    subCol = head.findIndex(c => HEADER_SUB.test(c));
  }
  const body = hasHeader ? cells.slice(1) : cells;
  const errors: string[] = [];
  if (body.length > IMPORT_MAX_LINES) errors.push(`Trop de lignes (${body.length}) : l’import est limité à ${IMPORT_MAX_LINES} lignes. Découpez le fichier.`);
  const bySub = new Map(subLots.map(s => [fold(s.title), s.id]));
  const rows: ImportRow[] = body.map(({ line, cells: c }) => {
    const label = (c[labelCol] ?? '').replace(/\s+/g, ' ').trim();
    const errs: string[] = [];
    if (label.length < 2 || label.length > 200) errs.push('Libellé de 2 à 200 caractères requis.');
    else if (/[<>{}]/.test(label)) errs.push('Caractères < > { } interdits dans le libellé.');
    let unitCode: string | null = null;
    const unit = unitCol >= 0 ? (c[unitCol] ?? '').trim() : '';
    if (unit) { unitCode = UNIT_ALIASES[fold(unit)] ?? UNIT_ALIASES[unit.toLowerCase()] ?? null; if (!unitCode) errs.push(`Unité inconnue « ${unit} ».`); }
    let subLotId: string | null = null;
    const sub = subCol >= 0 ? (c[subCol] ?? '').trim() : '';
    if (sub) { subLotId = bySub.get(fold(sub)) ?? null; if (!subLotId) errs.push(`Sous-lot inconnu « ${sub} » dans ce lot.`); }
    return { line, label, unitCode, subLotId, errors: errs };
  });
  const invalid = rows.filter(r => r.errors.length).length;
  return { rows, hasHeader, delimiter, errors, valid: rows.length - invalid, invalid };
}

/** Lignes prêtes pour `add_many` : uniquement si tout l’aperçu est valide (tout ou rien). */
export function importItems(preview: ImportPreview) {
  if (preview.errors.length || preview.invalid > 0 || preview.rows.length === 0) return null;
  return preview.rows.map(r => ({ label: r.label, line: r.line, ...(r.unitCode ? { unitCode: r.unitCode } : {}), ...(r.subLotId ? { subLotId: r.subLotId } : {}) }));
}
