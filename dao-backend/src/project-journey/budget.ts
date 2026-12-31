// #619 lot Budget — quatre états lisibles du budget des lots : aucun, partiel, complet, zéro saisi.
// Un lot sans budget saisi n'est jamais compté comme 0 : « inconnu » et « 0 TND saisi » sont distincts.
// Aucun montant n'est inventé ni recalculé : la somme ne porte que sur les budgets saisis.

export type LotBudgetState = 'none' | 'partial' | 'complete' | 'zero';

export type LotBudgetSummary = {
  state: LotBudgetState;
  /** Somme des budgets saisis (millimes). */
  total: number;
  lots: number;
  /** Lots avec un budget saisi (0 compris). */
  known: number;
  /** Lots sans budget saisi. */
  unknown: number;
  /** Lots dont le budget saisi est exactement 0. */
  zero: number;
  /** Ce total ne peut être comparé au budget du projet que si tous les budgets sont saisis. */
  comparable: boolean;
};

export function summarizeLotBudgets(requests: ReadonlyArray<{ budget_millimes?: number | string | null }>): LotBudgetSummary {
  const values = requests.map(request => request.budget_millimes == null || request.budget_millimes === '' ? null : Number(request.budget_millimes));
  const entered = values.filter((value): value is number => value !== null && Number.isFinite(value));
  const total = entered.reduce((sum, value) => sum + value, 0);
  const lots = values.length;
  const known = entered.length;
  const unknown = lots - known;
  const zero = entered.filter(value => value === 0).length;
  let state: LotBudgetState;
  if (known === 0) state = 'none';
  else if (unknown > 0) state = 'partial';
  else if (zero === lots) state = 'zero';
  else state = 'complete';
  return { state, total, lots, known, unknown, zero, comparable: state === 'complete' };
}

/** Texte de synthèse : `format` met en forme un montant en millimes (ex. formatTnd). */
export function describeLotBudgets(summary: LotBudgetSummary, format: (millimes: number) => string): string {
  switch (summary.state) {
    case 'none': return 'Non renseigné';
    case 'partial': return `${format(summary.total)} · ${summary.unknown} lot${summary.unknown > 1 ? 's' : ''} sans budget`;
    case 'zero': return `${format(0)} · saisi à zéro`;
    default: return format(summary.total);
  }
}

/** A single current lot, keyed by its stable request/draft identity.
 * The caller resolves the latest authorized snapshot before grouping.
 * artisanId identifies the known artisan record, not a trade or a name.
 * A null artisanId denotes a separate unassigned/consultation pool.
 */
export type ArtisanBudgetLot = {
  lotId: string;
  artisanId: string | null;
  budget_millimes?: number | string | null;
};

export type ArtisanLotBudgetSummary = {
  project: LotBudgetSummary;
  artisans: ReadonlyArray<{ artisanId: string; budget: LotBudgetSummary }>;
  unassigned: LotBudgetSummary;
};

/** Reuse the canonical budget states; never sum the same lot twice.
 * Equal duplicates can occur when a list joins several trades/documents.
 * Conflicting snapshots are a caller error, rather than choosing a price
 * or artisan silently. No price, assignment or commercial state is created.
 */
export function summarizeArtisanLotBudgets(lots: ReadonlyArray<ArtisanBudgetLot>): ArtisanLotBudgetSummary {
  const unique = new Map<string, ArtisanBudgetLot>();
  for (const lot of lots) {
    if (!lot.lotId.trim() || (lot.artisanId !== null && !lot.artisanId.trim())) {
      throw new Error('Invalid lot or artisan identity');
    }
    const value = lot.budget_millimes;
    const normalized = value == null || value === '' ? null : Number(value);
    if (normalized !== null && (!Number.isSafeInteger(normalized) || normalized < 0)) {
      throw new Error('Invalid lot budget in millimes');
    }
    const previous = unique.get(lot.lotId);
    if (previous) {
      if (previous.artisanId !== lot.artisanId || previous.budget_millimes !== normalized) {
        throw new Error('Conflicting snapshots for the same lot');
      }
      continue;
    }
    unique.set(lot.lotId, { lotId: lot.lotId, artisanId: lot.artisanId, budget_millimes: normalized });
  }
  const groups = new Map<string, ArtisanBudgetLot[]>();
  const unassigned: ArtisanBudgetLot[] = [];
  for (const lot of unique.values()) {
    if (lot.artisanId === null) unassigned.push(lot);
    else {
      const group = groups.get(lot.artisanId) ?? [];
      group.push(lot);
      groups.set(lot.artisanId, group);
    }
  }
  const checkedSummary = (rows: ReadonlyArray<ArtisanBudgetLot>) => {
    const summary = summarizeLotBudgets(rows);
    if (!Number.isSafeInteger(summary.total)) throw new Error('Lot budget total exceeds safe integer range');
    return summary;
  };
  return {
    project: checkedSummary([...unique.values()]),
    artisans: [...groups].map(([artisanId, rows]) => ({ artisanId, budget: checkedSummary(rows) })),
    unassigned: checkedSummary(unassigned),
  };
}
