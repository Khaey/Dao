import { DomainError } from './errors.js';

/** E.164 : « + », indicatif pays, 7 à 15 chiffres au total (#617). */
export const PHONE_E164 = /^\+[1-9][0-9]{6,14}$/;

/**
 * Normalise un téléphone facultatif. +216 reste le défaut : 8 chiffres seuls
 * deviennent +216XXXXXXXX ; « 00 » devient « + ». Tout autre numéro doit être
 * international (E.164), sinon la saisie est refusée avec un message clair.
 */
export function normalizeOptionalPhone(value: unknown, field = 'Téléphone'): string | null {
  if (value == null) return null;
  if (typeof value !== 'string') throw new DomainError(`${field} : numéro invalide.`, 'BAD_REQUEST');
  const compact = value.trim().replace(/[\s().-]/g, '');
  if (!compact) return null;
  let phone = compact;
  if (/^\d{8}$/.test(compact)) phone = `+216${compact}`;
  else if (/^00\d+$/.test(compact)) phone = `+${compact.slice(2)}`;
  if (!PHONE_E164.test(phone)) {
    throw new DomainError(`${field} : saisissez 8 chiffres pour la Tunisie ou un numéro international commençant par + et l’indicatif du pays.`, 'BAD_REQUEST');
  }
  return phone;
}
