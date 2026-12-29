import { useEffect, useRef, useState } from 'react';
import { LANGUAGE_CHANGE } from './language';

/**
 * Changer de langue recharge la page. Une saisie en cours est gardée le temps de ce rechargement seulement, dans
 * l'onglet, puis effacée dès qu'elle est relue. `kept` sert d'état initial ; `keep` reçoit la saisie à chaque affichage.
 */
export function useKeptInput<T>(key: string): [Partial<T>, (value: T) => void] {
  const name = `dao:saisie:${key}`;
  const [kept] = useState<Partial<T>>(() => {
    try { return JSON.parse(window.sessionStorage.getItem(name) ?? '{}'); } catch { return {}; }
  });
  const latest = useRef<T | null>(null);
  useEffect(() => {
    try { sessionStorage.removeItem(name); } catch { /* stockage indisponible */ }
    const save = () => { try { sessionStorage.setItem(name, JSON.stringify(latest.current)); } catch { /* stockage indisponible */ } };
    window.addEventListener(LANGUAGE_CHANGE, save);
    return () => window.removeEventListener(LANGUAGE_CHANGE, save);
  }, [name]);
  return [kept, value => { latest.current = value; }];
}
