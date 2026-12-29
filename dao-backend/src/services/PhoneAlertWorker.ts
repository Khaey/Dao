// Alertes sur le téléphone : chaque notification D.A.O. part vers les téléphones où son destinataire les a activées.
// La base choisit quoi envoyer et à qui (push_claim_v1) ; ici, seulement le texte et l'envoi.
import { createClient } from '@supabase/supabase-js';
import { notificationHref, notificationTitles, type NotificationKind, type NotificationWorkspace } from '../notifications/contract.js';
import { createPushIdentity, sendPush, type PushIdentity, type PushSubscriptionRow } from './webPush.js';

type RpcDb = { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: any; error: any }> };
export type Language = 'fr' | 'ar';
export type Translate = (text: string) => string;
export type PhoneAlert = {
  id: string; kind: NotificationKind | 'support_request' | 'support_reply' | 'night_summary'; targetId: string; sourceId?: string | null; workspace?: NotificationWorkspace;
  projectTitle?: string | null; result?: string | null; subject?: string;
  note?: string; contractorName?: string; photos?: number; text?: string | null;
  /** Rappel unique d'une réponse attendue ; photos regroupées ; nombre d'alertes de la nuit. */
  reminder?: boolean; grouped?: boolean; count?: number;
};
const PUSH_SUBJECT = 'https://dao.tn';
const EVERY_MS = 10_000, BATCH = 20;

const bidResults: Record<string, string> = { selected: 'Votre offre est retenue', not_selected: 'Votre offre n’est pas retenue', available: 'L’attribution d’un lot est annulée' };
const cut = (text: string, size: number) => text.length > size ? `${text.slice(0, size - 1).trimEnd()}…` : text;

function photoText(alert: PhoneAlert, ar: boolean): [string, string] {
  const n = alert.photos ?? 1, note = alert.note ?? '', project = alert.projectTitle ?? 'Chantier';
  const count = ar ? (n === 1 ? 'تصويرة' : n === 2 ? 'زوز تصاور' : `${n} ${n <= 10 ? 'تصاور' : 'تصويرة'}`) : `${n} photo${n > 1 ? 's' : ''}`;
  if (alert.grouped) return [ar ? 'تصاور جدد من المرمّة' : 'Nouvelles photos du chantier', ar ? `زادو ${count} في ${project}.` : `${count} ajoutées à ${project}.`];
  if (alert.kind === 'site_photo') return [ar && note === 'Photo du chantier' ? 'تصويرة من المرمّة' : note, ar ? `${alert.contractorName} زاد ${count} في ${project}.` : `${alert.contractorName} a ajouté ${count} à ${project}.`];
  const titles: Record<string, [string, string]> = {
    site_photo_question: ['Question du Client', 'سؤال من الكليون'], site_photo_reported: ['Le Client signale un point', 'الكليون نبّه على حاجة'], site_photo_reply: ['Réponse de l’Artisan', 'جواب من الصنايعي'],
  };
  return [titles[alert.kind]?.[ar ? 1 : 0] ?? 'D.A.O.', alert.text ?? note];
}

/** Titre de la cloche, nom du chantier, et l'écran à ouvrir. Ni montant ni message privé : l'alerte s'affiche sur un écran verrouillé. */
export function alertMessage(alert: PhoneAlert, language: Language, arabic: Translate = text => text) {
  const ar = language === 'ar', say = (text: string) => ar ? arabic(text) : text;
  let title: string, body: string, href: string, tag = alert.id;
  if (alert.kind === 'night_summary') { title = ar ? `${alert.count} إشعارات جدد` : `${alert.count} nouvelles notifications`; body = say('Arrivées pendant la nuit.'); href = '/app/notifications'; tag = 'nuit'; }
  else if (alert.kind === 'support_request' || alert.kind === 'support_reply') {
    title = say(alert.kind === 'support_reply' ? 'Réponse de l’équipe D.A.O.' : 'Nouvelle demande d’assistance'); body = alert.subject ?? '';
    href = alert.kind === 'support_reply' ? '/app/messages?onglet=assistance' : `/app/dao/support?ticket=${alert.targetId}`; tag = alert.targetId;
  } else {
    href = notificationHref(alert.kind, alert.targetId, alert.workspace, alert.sourceId ?? undefined);
    if (alert.kind.startsWith('site_photo')) { [title, body] = photoText(alert, ar); tag = alert.sourceId!; }
    else { title = say((alert.kind === 'bid_result' && bidResults[alert.result ?? '']) || notificationTitles[alert.kind]); body = alert.projectTitle ?? ''; }
    if (alert.reminder) title = `${say('Rappel')} : ${title}`;
    if (alert.kind === 'project_message') tag = alert.targetId; // Une seule alerte par conversation, la dernière.
    // L'écran ouvert depuis l'alerte marque la notification comme lue (PhoneRuntime).
    const url = new URL(href, PUSH_SUBJECT); url.searchParams.set('alerte', alert.id); href = url.pathname + url.search + url.hash;
  }
  // Une phrase arabe qui commence par un nom en lettres latines serait affichée de gauche à droite.
  const line = (text: string, size: number) => ar && text ? `\u200f${cut(text, size)}` : cut(text, size);
  return { title: line(title, 80), body: line(body, 180), url: href, tag, lang: ar ? 'ar-TN' : 'fr', dir: ar ? 'rtl' : 'ltr' };
}

/** Clés d'envoi du serveur, créées au premier usage. */
export async function pushIdentity(service: RpcDb): Promise<PushIdentity> {
  const read = async (args: Record<string, string | null>) => { const { data, error } = await service.rpc('push_identity_v1', args); if (error) throw error; return data as PushIdentity | null; };
  const known = await read({ p_public_key: null, p_private_key: null });
  if (known) return known;
  const made = createPushIdentity();
  return (await read({ p_public_key: made.publicKey, p_private_key: made.privateKey }))!;
}

/** Vide la file. Une alerte manquée n'est pas rejouée : la notification reste dans D.A.O. */
export async function drainPhoneAlerts(db: RpcDb, arabic?: Translate, push: typeof sendPush = sendPush): Promise<number> {
  let sent = 0;
  for (;;) {
    const { data, error } = await db.rpc('push_claim_v1', { p_limit: BATCH });
    if (error) throw error;
    const alerts = (data ?? []) as (PhoneAlert & { subscriptions: PushSubscriptionRow[] })[];
    if (!alerts.length) return sent;
    const identity = await pushIdentity(db);
    const gone = (await Promise.all(alerts.map(async alert => {
      try { return await push(alert.subscriptions, language => alertMessage(alert, language, arabic), identity, PUSH_SUBJECT); }
      catch { console.error(`DAO phone alert ${alert.kind}: not sent`); return []; }
    }))).flat();
    if (gone.length) await db.rpc('push_forget_v1', { p_ids: [...new Set(gone)] });
    sent += alerts.length;
  }
}

let started = false;
export function startPhoneAlertWorker(arabic: Translate) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.DAO_SUPABASE_SECRET_KEY;
  if (started || !url || !key) return;
  started = true;
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  let running = false, failing = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try { await drainPhoneAlerts(db as unknown as RpcDb, arabic); failing = false; }
    catch { if (!failing) console.error('DAO phone alerts: unavailable'); failing = true; }
    finally { running = false; }
  };
  setInterval(() => { void tick(); }, EVERY_MS).unref();
  void tick();
}
