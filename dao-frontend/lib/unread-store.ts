'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { fetchUnreadNotificationCount } from './notifications';
import { supabaseBrowser } from './supabase-browser';
import { supportAvailability } from './support-client';
import { onUnreadChanged } from './unread-events';

/** Compteurs non lus de la session, lus une seule fois pour la cloche, le menu et la barre du bas.
 * Un seul lecteur, jamais deux lectures en même temps : quand le serveur ralentit, le badge n'ajoute pas de charge.
 * Aucun contenu de message ou de question n'est lu ici. */
export type UnreadCounts = { internal: number; support: number };
const NONE: UnreadCounts = { internal: 0, support: 0 };
const POLL_MS = 60_000;
/** Un changement de page ou un retour sur l'onglet ne relit pas un compteur plus récent que cela. */
const FRESH_MS = 10_000;

let counts = NONE;
let userId: string | null = null;
let generation = 0;
let running = false;
let again = false;
let lastRead = 0;
let controller = new AbortController();
let stop: (() => void) | null = null;
const listeners = new Set<() => void>();

function publish(next: UnreadCounts) {
  if (next.internal === counts.internal && next.support === counts.support) return;
  counts = next;
  for (const listener of listeners) listener();
}

async function read() {
  if (!userId) return;
  if (running) { again = true; return; }
  running = true;
  lastRead = Date.now();
  const current = generation;
  const [internal, support] = await Promise.allSettled([fetchUnreadNotificationCount(controller.signal), supportAvailability()]);
  if (current !== generation) return;
  running = false;
  publish({
    internal: internal.status === 'fulfilled' ? internal.value : 0,
    support: support.status === 'fulfilled' && support.value.state === 'available' ? Math.max(0, support.value.summary.unread) : 0,
  });
  if (again) { again = false; void read(); }
}

function readIfStale() {
  if (document.visibilityState === 'visible' && !running && Date.now() - lastRead >= FRESH_MS) void read();
}

function reset() {
  generation += 1;
  controller.abort();
  controller = new AbortController();
  running = false;
  again = false;
  lastRead = 0;
}

function setUser(next: string | null) {
  if (next === userId) return;
  reset();
  userId = next;
  publish(NONE);
  void read();
}

function start() {
  const supabase = supabaseBrowser();
  let active = true;
  let known = false;
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    known = true;
    const next = session?.user.id ?? null;
    // Pas d'appel Supabase dans ce rappel synchrone : le client Auth pourrait se bloquer.
    setTimeout(() => { if (active) setUser(next); }, 0);
  });
  void supabase.auth.getSession().then(({ data: { session } }) => {
    if (active && !known) setUser(session?.user.id ?? null);
  }).catch(() => undefined);
  window.addEventListener('focus', readIfStale);
  document.addEventListener('visibilitychange', readIfStale);
  const timer = window.setInterval(readIfStale, POLL_MS);
  const stopUnread = onUnreadChanged(() => void read());
  return () => {
    active = false;
    data.subscription.unsubscribe();
    window.removeEventListener('focus', readIfStale);
    document.removeEventListener('visibilitychange', readIfStale);
    window.clearInterval(timer);
    stopUnread();
    reset();
    userId = null;
    counts = NONE;
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  stop ??= start();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) { stop?.(); stop = null; }
  };
}

export function useUnreadCounts(): UnreadCounts {
  const pathname = usePathname();
  const current = useSyncExternalStore(subscribe, () => counts, () => NONE);
  useEffect(() => { readIfStale(); }, [pathname]);
  return current;
}
