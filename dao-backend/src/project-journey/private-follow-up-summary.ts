// #1114 — V2 private notebook display projection, NOT a payment ledger.
// Only current authorized snapshots enter this function. Do not feed histories,
// award totals, provider transfers, or raw user-supplied data into this projection.
// The existing lot_payments_snapshot_v1 remains the contractual balance authority.

export type NotebookPrice =
  | { state: 'unknown' }
  | { state: 'noted' | 'confirmed'; amount: number }
  | { state: 'contested'; amount: number };

export type NotebookPayment =
  | { id: string; state: 'noted' | 'confirmed'; amount: number }
  | { id: string; state: 'contested'; amount: number; counterpartAmount: number | null };

export type NotebookLot = {
  lotId: string;
  price: NotebookPrice;
  payments: ReadonlyArray<NotebookPayment>;
};

function amount(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid millime amount');
  return value;
}
function add(a: number, b: number): number {
  return amount(a + b);
}
function identity(value: string): void {
  if (!value.trim()) throw new Error('Missing notebook identity');
}

/** A private estimate excludes contested entries entirely, not merely their
 * difference. It never gives a contractual balance or an amount due.
 * No payment of an unpriced lot or excess of another lot reduces the estimate.
 */
export function summarizePrivateFollowUp(lots: ReadonlyArray<NotebookLot>) {
  const lotIds = new Set<string>();
  const paymentIds = new Set<string>();
  let priceConfirmed = 0, priceNoted = 0, priceContested = 0, pricedLots = 0;
  let paidConfirmed = 0, paidNoted = 0, paidContested = 0;
  let differenceToResolve = 0, unknownDisputeDifferences = 0;
  let remaining = 0, overpaid = 0, contestedPayments = 0;
  const perLot = lots.map(lot => {
    identity(lot.lotId);
    if (lotIds.has(lot.lotId)) throw new Error('Duplicate notebook lot');
    lotIds.add(lot.lotId);
    let knownPrice: number | null = null;
    if (lot.price.state === 'confirmed' || lot.price.state === 'noted') {
      knownPrice = amount(lot.price.amount);
      pricedLots++;
      if (lot.price.state === 'confirmed') priceConfirmed = add(priceConfirmed, knownPrice);
      else priceNoted = add(priceNoted, knownPrice);
    } else if (lot.price.state === 'contested') {
      priceContested = add(priceContested, amount(lot.price.amount));
    }
    let confirmed = 0, noted = 0, contested = 0, disputed = 0, unresolved = 0, contestedCount = 0;
    for (const payment of lot.payments) {
      identity(payment.id);
      if (paymentIds.has(payment.id)) throw new Error('Duplicate current notebook payment');
      paymentIds.add(payment.id);
      const value = amount(payment.amount);
      if (payment.state === 'confirmed') confirmed = add(confirmed, value);
      else if (payment.state === 'noted') noted = add(noted, value);
      else if (payment.state === 'contested') {
        contestedCount++;
        contested = add(contested, value);
        if (payment.counterpartAmount === null) unresolved++;
        else disputed = add(disputed, Math.abs(value - amount(payment.counterpartAmount)));
      }
    }
    paidConfirmed = add(paidConfirmed, confirmed);
    paidNoted = add(paidNoted, noted);
    paidContested = add(paidContested, contested);
    differenceToResolve = add(differenceToResolve, disputed);
    unknownDisputeDifferences += unresolved;
    contestedPayments += contestedCount;
    const paidForEstimate = add(confirmed, noted);
    const lotRemaining = knownPrice === null ? null : Math.max(0, knownPrice - paidForEstimate);
    const lotOverpaid = knownPrice === null ? null : Math.max(0, paidForEstimate - knownPrice);
    if (lotRemaining !== null) remaining = add(remaining, lotRemaining);
    if (lotOverpaid !== null) overpaid = add(overpaid, lotOverpaid);
    return { lotId: lot.lotId, knownPrice, confirmed, noted, contested, differenceToResolve: disputed,
      unknownDisputeDifferences: unresolved, contestedPayments: contestedCount, remainingEstimate: lotRemaining, overpaidEstimate: lotOverpaid };
  });
  return { lots: lots.length, pricedLots, excludedLots: lots.length - pricedLots,
    priceConfirmed, priceNoted, priceContested, priceEstimated: pricedLots ? add(priceConfirmed, priceNoted) : null,
    paidConfirmed, paidNoted, paidContested, paidForEstimate: add(paidConfirmed, paidNoted),
    contestedPayments, differenceToResolve, unknownDisputeDifferences,
    remainingEstimate: pricedLots ? remaining : null, overpaidEstimate: pricedLots ? overpaid : null, perLot };
}
