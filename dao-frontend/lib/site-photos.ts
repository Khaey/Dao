'use client';
// #926 — Carnet de chantier sur téléphone : lecture, réponses, et envois gardés sur l'appareil jusqu'à leur arrivée.
// Chaque envoi est d'abord enregistré ici, puis transmis : fermer la page ou perdre le réseau ne fait rien perdre.
import { ServerTimeoutError, timedFetch } from './timed-fetch';
import { supabaseBrowser } from './supabase-browser';

export type ProgressAgreement = 'not_started' | 'pending' | 'confirmed' | 'contested' | 'evidence_requested';
export type JournalLot = { awardItemId: string; title: string; contractorName: string; canWrite: boolean; percent: number; declaredPercent: number | null; agreementStatus: ProgressAgreement; places: string[] };
export type JournalObservation = { id: string; createdAt: string; outcome: 'acknowledged' | 'disputed' | 'technical_validated' | 'question' | 'progress_confirmed' | 'evidence_requested'; reason: string | null; reply: { body: string; createdAt: string } | null };
export type JournalPhoto = { documentId: string; mime: string; name: string; url?: string | null };
export type JournalEntry = { id: string; createdAt: string; awardItemId: string; note: string; place: string | null; percent: number | null; previousPercent: number | null; agreementStatus: ProgressAgreement; officialPercent: number; isCurrentDeclaration: boolean; photos: JournalPhoto[]; observations: JournalObservation[] };
export type PhotoJournal = { projectId: string; projectTitle: string; role: 'client' | 'contractor'; lots: JournalLot[]; entries: JournalEntry[]; next: string | null };
export type PendingPhoto = { key: string; blob: Blob; documentId?: string; sent?: boolean };
export type PendingEntry = { key: string; userId: string; projectId: string; awardItemId: string; eventId?: string; note: string; place: string | null; percent: number | null; createdAt: string; photos: PendingPhoto[]; error?: string };

export class JournalError extends Error { constructor(readonly status: number, readonly code: string, message: string) { super(message); } }

async function call<T>(path: string, body?: object): Promise<T> {
  const { data } = await supabaseBrowser().auth.getSession();
  if (!data.session) throw new JournalError(401, 'UNAUTHENTICATED', 'Session expirée. Reconnectez-vous.');
  const response = await timedFetch(path, { method: body ? 'POST' : 'GET', cache: 'no-store', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session.access_token}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new JournalError(response.status, String(payload.code ?? ''), payload.error || 'Le carnet de chantier est momentanément indisponible. Réessayez dans un instant.');
  return payload.data;
}
const PATH = '/api/projects/site-photos';
export const readJournal = (projectId: string, options: { event?: string; before?: string } = {}) =>
  call<PhotoJournal>(`${PATH}?${new URLSearchParams({ project_id: projectId, ...(options.event ? { event_id: options.event } : {}), ...(options.before ? { before: options.before } : {}) })}`);
export const answerEntry = (eventId: string, outcome: 'acknowledged' | 'question' | 'disputed' | 'progress_confirmed' | 'evidence_requested', reason: string | null, key: string) => call(PATH, { action: 'answer', eventId, outcome, reason, key });
export const replyToClient = (observationId: string, body: string) => call(PATH, { action: 'reply', observationId, body });

/** Pas de réseau, serveur lent ou en panne : l'envoi attend. Tout autre refus demande une action de l'utilisateur. */
export const isWaiting = (error: unknown) => !(error instanceof JournalError) || error.status === 401 || error.status >= 500 || error.code === 'PHOTO_MISSING';
export const isOffline = (error: unknown) => (typeof navigator !== 'undefined' && !navigator.onLine) || error instanceof ServerTimeoutError || error instanceof TypeError;

// --- Mémoire de l'appareil -------------------------------------------------------------------------------------------
type Store = 'pending' | 'journals';
// Démonstration ou stockage interdit par le navigateur : la mémoire de la page suffit tant que le réseau est là.
const memory: Record<Store, Map<string, unknown>> = { pending: new Map(), journals: new Map() };
function inMemory<T>(store: Store, action: (store: IDBObjectStore) => IDBRequest<T>): T {
  const rows = memory[store];
  const table = { getAll: () => ({ result: [...rows.values()] }), get: (key: string) => ({ result: rows.get(key) }), put: (row: { key: string }) => { rows.set(row.key, row); return {}; }, delete: (key: string) => { rows.delete(key); return {}; } };
  return action(table as unknown as IDBObjectStore).result;
}
let opened: Promise<IDBDatabase> | null = null;
function database() {
  opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('dao-carnet', 1);
    request.onupgradeneeded = () => { request.result.createObjectStore('pending', { keyPath: 'key' }); request.result.createObjectStore('journals', { keyPath: 'key' }); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { opened = null; reject(request.error); };
  });
  return opened;
}
async function run<T>(store: Store, mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  let db: IDBDatabase;
  try { db = await database(); } catch (error) { if (!navigator.onLine) throw error; return inMemory(store, action); }
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(store, mode); const request = action(transaction.objectStore(store));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = transaction.onerror = () => reject(transaction.error ?? request.error);
  });
}
const CHANGED = 'dao:carnet';
const changed = (sent?: PendingEntry) => window.dispatchEvent(new CustomEvent(CHANGED, { detail: sent }));
export function onJournalChanged(listener: (sent?: PendingEntry) => void) {
  const handler = (event: Event) => listener((event as CustomEvent<PendingEntry | undefined>).detail);
  window.addEventListener(CHANGED, handler);
  return () => window.removeEventListener(CHANGED, handler);
}

export async function pendingEntries(userId: string, projectId?: string): Promise<PendingEntry[]> {
  const rows = await run<PendingEntry[]>('pending', 'readonly', store => store.getAll()).catch(() => []);
  return rows.filter(row => row.userId === userId && (!projectId || row.projectId === projectId)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
export async function keepEntry(entry: PendingEntry) { await run('pending', 'readwrite', store => store.put(entry)); changed(); }
export async function forgetEntry(key: string) { await run('pending', 'readwrite', store => store.delete(key)); changed(); }

/** Dernière lecture du carnet, pour l'ouvrir sans réseau ; effacée à la déconnexion. */
export const keepJournal = (userId: string, journal: PhotoJournal) => {
  try { localStorage.setItem('dao:carnet:compte', userId); } catch { /* stockage refusé */ }
  return run('journals', 'readwrite', store => store.put({ key: `${userId}:${journal.projectId}`, journal })).catch(() => undefined);
};
export const keptJournal = async (userId: string, projectId: string): Promise<PhotoJournal | null> =>
  (await run<{ journal: PhotoJournal } | undefined>('journals', 'readonly', store => store.get(`${userId}:${projectId}`)).catch(() => undefined))?.journal ?? null;
/** Sans réseau, une session à renouveler n'est pas lisible : le carnet reste celui du dernier compte connecté ici. */
export async function journalAccount(): Promise<string | null> {
  const { data } = await supabaseBrowser().auth.getSession();
  if (data.session) return data.session.user.id;
  try { return navigator.onLine ? null : localStorage.getItem('dao:carnet:compte'); } catch { return null; }
}

// --- Envoi -----------------------------------------------------------------------------------------------------------
const limited = <T,>(work: Promise<T>, ms: number) => Promise.race([work, new Promise<never>((_, reject) => setTimeout(() => reject(new ServerTimeoutError(true)), ms))]);
/** Dépose une photo dans l'espace privé du lot ; rejouable avec la même clé après une coupure. */
export async function uploadPhoto(awardItemId: string, blob: Blob, key: string): Promise<string> {
  const target = await call<{ documentId: string; path: string; token: string | null }>(PATH, { action: 'upload', awardItemId, mime: blob.type, size: blob.size, key });
  if (target.token) {
    const { error } = await limited(supabaseBrowser().storage.from('dao-private').uploadToSignedUrl(target.path, target.token, blob, { contentType: blob.type, upsert: true }), 120_000);
    if (error) throw new TypeError(error.message);
  }
  return target.documentId;
}
async function sendEntry(entry: PendingEntry) {
  for (const photo of entry.photos) {
    if (photo.sent) continue;
    photo.documentId = await uploadPhoto(entry.awardItemId, photo.blob, photo.key); photo.sent = true;
    await run('pending', 'readwrite', store => store.put(entry)); // Reprise à la photo suivante après une coupure.
  }
  try {
    const documentIds = entry.photos.map(photo => photo.documentId);
    if (entry.eventId) await call(PATH, { action: 'attach', eventId: entry.eventId, documentIds, key: entry.key });
    else await call(PATH, { action: 'send', awardItemId: entry.awardItemId, note: entry.note, place: entry.place, percent: entry.percent, documentIds, key: entry.key });
  } catch (error) {
    if (error instanceof JournalError && error.code === 'PHOTO_MISSING') await run('pending', 'readwrite', store => store.put({ ...entry, photos: entry.photos.map(photo => ({ ...photo, sent: false })) }));
    throw error;
  }
}
async function sendAll() {
  const { data } = await supabaseBrowser().auth.getSession();
  if (!data.session) return;
  for (const entry of await pendingEntries(data.session.user.id)) {
    if (entry.error) continue;
    try { await sendEntry(entry); } catch (error) {
      if (isWaiting(error)) return; // Même cause pour les suivants : on réessaiera.
      await keepEntry({ ...entry, error: (error as Error).message });
      continue;
    }
    await run('pending', 'readwrite', store => store.delete(entry.key));
    changed(entry);
  }
}
let sending: Promise<void> | null = null;
/** Transmet les envois gardés. Un seul onglet à la fois ; rejouer un envoi ne crée jamais de doublon. */
export function flushEntries(): Promise<void> {
  sending ??= (navigator.locks && window.origin !== 'null' ? navigator.locks.request('dao-carnet', { ifAvailable: true }, lock => lock ? sendAll() : undefined) as Promise<void> : sendAll())
    .catch(() => undefined).finally(() => { sending = null; });
  return sending;
}

/** Photo prête pour un réseau de chantier : 1 600 px au plus, JPEG, sans la position GPS enregistrée par le téléphone. */
export async function preparePhoto(file: File): Promise<Blob> {
  try {
    const url = URL.createObjectURL(file);
    try {
      const image = new Image(); image.src = url; await image.decode();
      const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(image.naturalWidth * scale); canvas.height = Math.round(image.naturalHeight * scale);
      canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.8));
      if (blob?.type === 'image/jpeg') return blob;
    } finally { URL.revokeObjectURL(url); }
  } catch { /* format illisible par ce navigateur */ }
  throw new Error('Cette photo ne peut pas être lue. Reprenez-la ou choisissez une image JPG ou PNG.');
}
