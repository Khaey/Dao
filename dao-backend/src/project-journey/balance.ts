// Solde de plusieurs lots (#992) : un trop versé sur un lot ne paie jamais ce qui reste dû sur un autre.
// Module pur, pour l'affichage : aucun transfert, remboursement ni dette n'en découle.

export type BalanceParts = { remainingMillimes: string; overpaidMillimes: string; netMillimes: string };

/** `null` dès qu'un lot est inconnu : une somme partielle ne se présente jamais comme un total. */
export function balanceParts(balances: ReadonlyArray<string | null | undefined>): BalanceParts | null {
  if (!balances.length) return null;
  const zero = BigInt(0); let remaining = zero, overpaid = zero;
  for (const value of balances) {
    if (value == null) return null;
    const balance = BigInt(value);
    if (balance > zero) remaining += balance; else overpaid -= balance;
  }
  return { remainingMillimes: String(remaining), overpaidMillimes: String(overpaid), netMillimes: String(remaining - overpaid) };
}
