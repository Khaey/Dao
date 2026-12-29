'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, CheckCheck } from 'lucide-react';
import { MainButton, panel, SideButton } from './parts';
import { cn } from '../../lib/utils';
import { ALERT_OFFER, alertState, enableAlerts, type AlertState } from '../../lib/phone';

const LATER = 'dao:alertes:plus-tard', PAUSE_MS = 30 * 86_400_000;
const paused = () => { try { return Date.now() - Number(localStorage.getItem(LATER) ?? 0) < PAUSE_MS; } catch { return true; } };
/** Proposition d'activer les alertes, au téléphone seulement et une fois par mois au plus. Elle ne bloque jamais l'écran. */
export default function AlertOffer() {
  const router = useRouter();
  const [moment, setMoment] = useState<'publication' | 'offre' | null>(null), [state, setState] = useState<AlertState>('off'), [busy, setBusy] = useState(false), [error, setError] = useState('');
  useEffect(() => {
    const show = (event: Event) => {
      if (!window.matchMedia('(pointer: coarse)').matches || paused()) return;
      const asked = (event as CustomEvent<'publication' | 'offre'>).detail;
      void alertState().then(current => { if (current === 'off' || current === 'install-first') { setState(current); setError(''); setMoment(asked); } }).catch(() => undefined);
    };
    window.addEventListener(ALERT_OFFER, show);
    return () => window.removeEventListener(ALERT_OFFER, show);
  }, []);
  const close = () => { try { localStorage.setItem(LATER, String(Date.now())); } catch { /* Navigation privée : proposée de nouveau plus tard. */ } setMoment(null); };
  async function enable() {
    if (state === 'install-first') { close(); router.push('/app/telephone'); return; }
    setBusy(true); setError('');
    try { const next = await enableAlerts(); if (next === 'off') close(); else setState(next); } catch (exception) { setError((exception as Error).message); }
    setBusy(false);
  }
  useEffect(() => { if (moment && state === 'on') { const timer = setTimeout(() => setMoment(null), 4000); return () => clearTimeout(timer); } }, [moment, state]);
  if (!moment) return null;
  const done = state === 'on';
  return <section role="region" aria-label="Alertes sur ce téléphone" className={cn(panel, 'fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[53] mx-auto max-w-md p-4 shadow-[0_18px_48px_rgba(16,27,26,0.22)] lg:bottom-6')}>
    <div className="flex items-start gap-3"><span aria-hidden="true" className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-[#FFE3CF] text-teal">{done ? <CheckCheck size={21} /> : <Bell size={21} />}</span>
      <div className="min-w-0 flex-1" role="status"><p className="text-base font-bold leading-snug text-ink">{done ? 'C’est activé' : moment === 'publication' ? 'Être prévenu quand une offre arrive ?' : 'Être prévenu de la réponse du Client ?'}</p>
        <p className="mt-0.5 text-sm leading-snug text-ink/75">{done ? 'Vos notifications D.A.O. arrivent sur ce téléphone.' : state === 'blocked' ? 'Bloquées dans les réglages du téléphone. Autorisez D.A.O. pour les recevoir.' : 'Une alerte sur ce téléphone, même quand D.A.O. est fermé.'}</p></div></div>
    {error && <p role="alert" className="mt-2 text-sm font-semibold text-red-700">{error}</p>}
    {!done && <div className="mt-3 flex gap-2">{state !== 'blocked' && <MainButton type="button" className="flex-1" disabled={busy} onClick={() => void enable()}>{state === 'install-first' ? 'Voir comment' : 'Activer'}</MainButton>}<SideButton type="button" className="flex-1" onClick={close}>{state === 'blocked' ? 'Fermer' : 'Plus tard'}</SideButton></div>}
  </section>;
}
