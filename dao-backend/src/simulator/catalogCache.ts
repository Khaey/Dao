/**
 * Lecture partagée de la façade publique du simulateur (#861) : tous les visiteurs reçoivent le même référentiel,
 * une seule lecture en base suffit donc par période, même en cas d'affluence.
 * Un échec n'est jamais gardé et une valeur expirée n'est jamais resservie : un prix retiré disparaît
 * dès l'expiration. La demande de rapport PDF ne passe pas par ici et relit toujours la base.
 */
export const SIMULATOR_CATALOG_TTL_MS = 10_000;

export function sharedCatalog<T>(read: () => Promise<T>, ttlMs = SIMULATOR_CATALOG_TTL_MS, now: () => number = Date.now) {
  let current: { value: Promise<T>; expiresAt: number } | null = null;
  return (): Promise<T> => {
    if (current && now() < current.expiresAt) return current.value;
    const entry = { value: read(), expiresAt: now() + ttlMs };
    current = entry;
    entry.value.catch(() => { if (current === entry) current = null; });
    return entry.value;
  };
}
