'use client';
import { useEffect } from 'react';
import { preparePhone } from '../../lib/phone';
import { flushEntries } from '../../lib/site-photos';

/** À chaque ouverture ou retour dans D.A.O., les envois gardés sur le téléphone repartent. */
export default function PhoneRuntime() {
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
