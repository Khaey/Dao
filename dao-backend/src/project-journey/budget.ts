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
