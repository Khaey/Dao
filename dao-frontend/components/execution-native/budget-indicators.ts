/** Explication des informations absentes de la synthèse, sans déduire un montant nul. */
export function missingBudgetExplanation(hasEstimate: boolean, hasAward: boolean): string[] {
  return [
    ...(!hasEstimate ? ['Aucune estimation.'] : []),
    ...(!hasAward ? ['Aucun lot attribué, donc aucun montant révisé.'] : []),
  ];
}
