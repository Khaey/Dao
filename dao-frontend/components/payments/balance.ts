import { formatMillimes } from '../../lib/money';
import type { BalanceParts } from '../../../dao-backend/src/project-journey/balance';

/** Trop versé d'un ensemble de lots, à dire à côté du reste à payer ; `null` s'il n'y en a pas. */
export const overpaid = (parts: BalanceParts) => parts.overpaidMillimes === '0' ? null : `${formatMillimes(parts.overpaidMillimes)} versés en plus`;
/** Solde net, montré seulement à côté d'un trop versé. */
export const overpaidNet = (parts: BalanceParts) => parts.netMillimes.startsWith('-') ? `${formatMillimes(parts.netMillimes.slice(1))} versés en plus` : formatMillimes(parts.netMillimes);
