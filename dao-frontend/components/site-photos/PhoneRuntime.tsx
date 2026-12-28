'use client';
import { useEffect } from 'react';
import { markNotificationRead } from '../../lib/notifications';
import { preparePhone } from '../../lib/phone';
import { flushEntries } from '../../lib/site-photos';

/** À chaque ouverture ou retour dans D.A.O., les envois gardés sur le téléphone repartent. */
export default function PhoneRuntime() {
  // Ouvert depuis une alerte : la notification correspondante est lue, sans détour par la liste.
  useEffect(() => {
    const url = new URL(window.location.href), alert = url.searchParams.get('alerte');
    if (!alert) return;
    url.searchParams.delete('alerte');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    void markNotificationRead(alert, new AbortController().signal).catch(() => undefined);
  }, []);
  useEffect(() => {
    const stop = preparePhone();
    const flush = () => { if (navigator.onLine && document.visibilityState === 'visible') void flushEntries(); };
    flush();
    window.addEventListener('online', flush); document.addEventListener('visibilitychange', flush);
    const timer = setInterval(flush, 60_000);
    return () => { stop(); window.removeEventListener('online', flush); document.removeEventListener('visibilitychange', flush); clearInterval(timer); };
  }, []);
  return null;
}
