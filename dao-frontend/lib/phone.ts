'use client';
// #926 — D.A.O. sur l'écran d'accueil et alertes du téléphone.
import { timedFetch } from './timed-fetch';
import { supabaseBrowser } from './supabase-browser';
import { currentLanguage } from './i18n/language';

type InstallPrompt = Event & { prompt: () => Promise<unknown>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
let installPrompt: InstallPrompt | null = null;

export const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
export const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** Démonstration : page isolée, sans mémoire ni alertes possibles. */
export const isDemo = () => typeof window !== 'undefined' && window.origin === 'null';

/** À lancer une fois par ouverture de l'espace de travail. */
export function preparePhone() {
  const keep = (event: Event) => { event.preventDefault(); installPrompt = event as InstallPrompt; window.dispatchEvent(new Event('dao:installable')); };
  window.addEventListener('beforeinstallprompt', keep);
  // En développement, les fichiers gardés masqueraient les changements.
  if (process.env.NODE_ENV === 'production' && !isDemo() && 'serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  return () => window.removeEventListener('beforeinstallprompt', keep);
}
export const canInstall = () => installPrompt !== null;
export async function install(): Promise<boolean> {
  if (!installPrompt) return false;
  await installPrompt.prompt();
  const { outcome } = await installPrompt.userChoice;
  installPrompt = null;
  return outcome === 'accepted';
}

export type AlertState = 'on' | 'off' | 'blocked' | 'install-first' | 'unavailable';
const supported = () => !isDemo() && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
async function currentSubscription() { return (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription() ?? null; }
export async function alertState(): Promise<AlertState> {
  if (!supported()) return isApple() && !isInstalled() ? 'install-first' : 'unavailable';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && await currentSubscription() ? 'on' : 'off';
}
async function send(method: 'GET' | 'POST' | 'DELETE' | 'PATCH', body?: object, query = '') {
  const { data } = await supabaseBrowser().auth.getSession();
  if (!data.session) throw new Error('Session expirée. Reconnectez-vous.');
  const response = await timedFetch(`/api/phone-alerts${query}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session.access_token}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'Les alertes ne peuvent pas être activées pour le moment. Réessayez.');
  return payload.data;
}
/** Appelé par un geste de l'utilisateur : le navigateur demande alors son accord. */
export async function enableAlerts(): Promise<AlertState> {
  if (await Notification.requestPermission() !== 'granted') return alertState();
  const { publicKey } = await send('GET');
  const registration = await navigator.serviceWorker.ready;
  const key = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')), letter => letter.charCodeAt(0));
  let subscription;
  try { subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }); } catch {
    // Abonnement d'une ancienne clé du serveur : on repart d'un abonnement neuf.
    await (await registration.pushManager.getSubscription())?.unsubscribe();
    subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  }
  const { keys, endpoint } = subscription.toJSON();
  try { await send('POST', { endpoint, p256dh: keys?.p256dh, auth: keys?.auth, language: currentLanguage() }); } catch (error) { await subscription.unsubscribe(); throw error; }
  return 'on';
}
export async function disableAlerts(): Promise<AlertState> {
  const subscription = await currentSubscription();
  if (subscription) { await send('DELETE', { endpoint: subscription.endpoint }).catch(() => undefined); await subscription.unsubscribe(); }
  return alertState();
}
/** Choix du compte : ils portent seulement sur les alertes, la cloche garde tout. */
export type AlertFamily = 'argent' | 'offres' | 'messages' | 'chantier' | 'photos';
export type AlertChoices = { muted: AlertFamily[]; quiet: boolean; quietFrom: number; quietUntil: number };
export const readAlertChoices = () => send('GET', undefined, '?view=preferences') as Promise<AlertChoices>;
export const saveAlertChoices = ({ muted, quiet }: Pick<AlertChoices, 'muted' | 'quiet'>) => send('PATCH', { muted, quiet }) as Promise<AlertChoices>;

/** Après une publication ou une offre envoyée : le moment où une alerte devient utile (AlertOffer l'affiche, ou non). */
export const ALERT_OFFER = 'dao:proposer-alertes';
export const offerAlerts = (moment: 'publication' | 'offre') => window.dispatchEvent(new CustomEvent(ALERT_OFFER, { detail: moment }));

/** Avant une déconnexion : ce téléphone ne reçoit plus les alertes du compte et oublie ce qu'il a lu. Les envois en attente restent. */
export async function releasePhone() {
  const work = async () => {
    if (supported()) await disableAlerts();
    if ('caches' in window) await caches.delete('dao-photos-v1');
    localStorage.removeItem('dao:carnet:compte');
    await new Promise<void>(resolve => {
      const request = indexedDB.open('dao-carnet');
      request.onerror = () => resolve();
      request.onupgradeneeded = () => request.transaction?.abort(); // Jamais utilisé : ne pas créer de base vide.
      request.onsuccess = () => { const db = request.result; const cleared = db.transaction('journals', 'readwrite'); cleared.objectStore('journals').clear(); cleared.oncomplete = cleared.onabort = () => { db.close(); resolve(); }; };
    });
  };
  await Promise.race([work().catch(() => undefined), new Promise(resolve => setTimeout(resolve, 3000))]);
}
