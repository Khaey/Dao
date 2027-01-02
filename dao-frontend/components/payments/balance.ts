import { formatMillimes } from '../../lib/money';
import type { BalanceParts } from '../../../dao-backend/src/project-journey/balance';

/** Trop versé d'un ensemble de lots, à dire à côté du reste à payer ; `null` s'il n'y en a pas. */
export const overpaid = (parts: BalanceParts) => parts.overpaidMillimes === '0' ? null : `${formatMillimes(parts.overpaidMillimes)} versés en plus`;
/** Solde net, montré seulement à côté d'un trop versé. */
export const overpaidNet = (parts: BalanceParts) => parts.netMillimes.startsWith('-') ? `${formatMillimes(parts.netMillimes.slice(1))} versés en plus` : formatMillimes(parts.netMillimes);

/** Trop-versé certain d'un lot (même historique incomplet) : confirmé moins engagé, jamais compensé entre lots. */
export function lotExcess(s: { revisedMillimes: string; confirmedMillimes: string }) {
  const excess = BigInt(s.confirmedMillimes) - BigInt(s.revisedMillimes);
  if (excess <= BigInt(0)) return null;
  // Sans engagement (zéro), aucun pourcentage n'est inventé.
  const percent = BigInt(s.revisedMillimes) > BigInt(0) ? Number((excess * BigInt(1000)) / BigInt(s.revisedMillimes)) / 10 : null;
  return { millimes: String(excess), percent };
}

export const excessText = (excess: NonNullable<ReturnType<typeof lotExcess>>) =>
  `${formatMillimes(excess.millimes)} versés en plus${excess.percent === null ? '' : ` (+${String(excess.percent).replace('.', ',')} %)`}`;

/** Les versements en attente couvrent déjà ce qui reste : ce qui se passerait si tous étaient confirmés. */
export function pendingCover(s: { revisedMillimes: string; confirmedMillimes: string; pendingMillimes: string }) {
  const pending = BigInt(s.pendingMillimes);
  const left = BigInt(s.revisedMillimes) - BigInt(s.confirmedMillimes);
  if (pending <= BigInt(0) || pending < left) return null;
  return { excessMillimes: String(pending - (left > BigInt(0) ? left : BigInt(0))) };
}
