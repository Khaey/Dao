import type { MoneySummary } from '../payments/model';

/** Les montants viennent du résumé autorisé de chaque attribution. Aucun solde n’est compensé entre lots. */
export function holderSummary(summary: MoneySummary) {
  const complete = summary.history.state === 'complete';
  const max = /^-?\d+$/.test(summary.maxBalanceMillimes) ? BigInt(summary.maxBalanceMillimes) : null;
  return {
    paid: complete ? summary.paidMillimes : null,
    balance: complete ? summary.balanceMillimes : null,
    overpaid: max !== null && max < BigInt(0) ? (-max).toString() : null,
  };
}
