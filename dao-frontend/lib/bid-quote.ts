import { UNIT_SYMBOLS } from '../../dao-backend/src/btp-takeoff-ui/presentation';

export type QuoteLine = { id: string; section: 'materials' | 'labor' | 'other'; designation: string; unit: string; quantity: string; unitPrice: string;
  /** Ouvrage du lot publié ; vide pour un poste ajouté par l'Artisan. */ workId?: string; tax?: string; supply?: string; quality?: string; delivery?: string };
export type PublishedWork = { id: string; label: string; unitCode: string | null };

export function decimalToMilli(value: string) { const match = value.trim().replace(/\s/g, '').replace(',', '.').match(/^(\d+)(?:\.(\d{0,3}))?$/); return match ? Number(BigInt(match[1]) * BigInt(1000) + BigInt((match[2] ?? '').padEnd(3, '0'))) : null; }
export function lineTotal(line: QuoteLine) { const quantity = decimalToMilli(line.quantity), price = decimalToMilli(line.unitPrice); return quantity == null || price == null ? 0 : Number((BigInt(quantity) * BigInt(price) + BigInt(500)) / BigInt(1000)); }
export const quoteTotal = (lines: QuoteLine[]) => lines.reduce((sum, line) => sum + lineTotal(line), 0);
export const hasPrice = (line: QuoteLine) => (decimalToMilli(line.unitPrice) ?? 0) > 0;

/** Les ouvrages du lot dans leur ordre, déjà chiffrés ou non, puis les postes ajoutés par l'Artisan. */
export function quoteRows(works: PublishedWork[], lines: QuoteLine[], usualTax?: string): QuoteLine[] {
  // L'habitude de l'Artisan ne sert qu'à un devis vide : un devis commencé garde ce qu'il a dit, ou laissé sans réponse.
  const { tax, supply } = lines[0] ?? { tax: usualTax };
  return [...works.map(work => lines.find(line => line.workId === work.id) ?? { id: work.id, workId: work.id, section: 'other' as const, designation: work.label,
    unit: work.unitCode ? UNIT_SYMBOLS[work.unitCode] ?? work.unitCode : 'u', quantity: work.unitCode === 'package' ? '1' : '', unitPrice: '', tax, supply }), ...lines.filter(line => !line.workId)];
}
/** Première raison de refuser l'enregistrement, ou `null`. Un ouvrage sans prix est permis : il reste hors du devis. */
export function quoteProblem(lines: QuoteLine[]): string | null {
  for (const line of lines) {
    const name = line.designation.trim(), price = line.unitPrice.trim(), quantity = line.quantity.trim();
    if (!line.workId && (!name || !line.unit.trim() || !price)) return 'Complétez les postes ajoutés : nom, unité, quantité et prix.';
    if (price && decimalToMilli(price) == null) return `Le prix de « ${name} » n’est pas un nombre valable.`;
    if ((quantity || hasPrice(line)) && !decimalToMilli(quantity)) return `Indiquez la quantité pour « ${name} ».`;
  }
  return null;
}
/** Un brouillon garde les quantités déjà saisies ; à l'envoi, les ouvrages sans prix sont retirés. */
export function quotePayload(lines: QuoteLine[], submit: boolean) {
  return lines.filter(line => !line.workId || hasPrice(line) || (!submit && decimalToMilli(line.quantity))).map(line => ({
    section: line.section, designation: line.designation, unit: line.unit, quantity_milli: decimalToMilli(line.quantity), unit_price_millimes: decimalToMilli(line.unitPrice) ?? 0,
    work_item_id: line.workId ?? null, price_tax: line.tax || null, supply: line.supply || null, quality: line.quality || null, delivery: line.delivery || null }));
}
export function quoteLineFromRow(row: any): QuoteLine {
  const price = Number(row.unit_price_millimes) / 1000;
  return { id: row.id, section: row.section, designation: row.designation, unit: row.unit, quantity: String(Number(row.quantity_milli) / 1000), unitPrice: row.work_item_id && !price ? '' : String(price),
    workId: row.work_item_id ?? undefined, tax: row.price_tax ?? undefined, supply: row.supply ?? undefined, quality: row.quality ?? undefined, delivery: row.delivery ?? undefined };
}
