// Ce que l'Artisan précise sur ses prix : mêmes mots sur son devis, chez le Client et dans le PDF.
export type QuotePrecision = { price_tax?: string | null; supply?: string | null; quality?: string | null; delivery?: string | null };

export const PRICE_TAX = { ht: 'HT', ttc: 'TTC' } as const;
export const SUPPLY = { included: 'Compris', labour_only: 'Pose seule' } as const;
export const QUALITY = { economy: 'Économique', standard: 'Standard', premium: 'Haut de gamme' } as const;
export const DELIVERY = { included: 'Comprise', extra: 'En plus' } as const;

const TERMS: Record<string, string> = { ht: 'Prix HT', ttc: 'Prix TTC', included: 'Matériaux compris', labour_only: 'Pose seule, sans les matériaux' };
/** Précisions valables pour tout le lot. Rien n'est dit si les postes ne sont pas tous d'accord. */
export function quoteTermsText(lines: QuotePrecision[]): string[] {
  const same = (key: 'price_tax' | 'supply') => { const value = lines[0]?.[key]; return value && lines.every(l => l[key] === value) ? [TERMS[value]] : []; };
  return [...same('price_tax'), ...same('supply')];
}
/** Précisions d'un seul poste. */
export function quoteLineNotes(line: QuotePrecision): string[] {
  return [line.quality && QUALITY[line.quality as keyof typeof QUALITY], line.delivery === 'included' && 'Livraison comprise', line.delivery === 'extra' && 'Livraison en plus'].filter(Boolean) as string[];
}
