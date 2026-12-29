// #1088 — Demandes de prix, commandes, livraisons et paiements notés. Chaque règle est revérifiée par la base.
import { supabaseBrowser } from './supabase-browser';
import { projectApi } from './collaboration';
import { lightPhoto } from './material-choices';
import { readAmount, showAmount } from './engineering-fees';
import type { StatusTone } from '../components/ui';

export type SupplyKind = 'sale' | 'rent';
export type SupplyItem = { id: string; label: string; quantityMilli: string; unit: string };
export type SupplyQuote = { id: string; state: 'sent' | 'declined'; createdAt: string; supplier: string; depotId: string | null; depot: string | null; vatBps: number; transportMillimes: string; transportTtcMillimes: string; depositMillimes: string; dayMillimes: string | null;
  totalMillimes: string; complete: boolean; deliveredOn: string | null; from: string | null; to: string | null; validUntil: string | null; expired: boolean | null; lines: Record<string, { priceMillimes: string; amountMillimes: string }> };
export type SupplyIssueKind = 'missing' | 'damaged' | 'price' | 'cancel';
export type SupplyIssue = { id: string; openedBy: 'buyer' | 'supplier'; kind: SupplyIssueKind; note: string | null; state: 'open' | 'accepted' | 'refused' | 'answered' | 'closed'; answer: string | null; createdAt: string };
export type SupplyPayment = { id: string; amountMillimes: string; paidOn: string; method: string; state: 'declared' | 'confirmed' | 'disputed' };
export type OrderLine = { itemId: string; label: string; unit: string; quantityMilli: string; cancelledMilli: string; deliveredMilli: string; refusedMilli: string; leftMilli: string };
export type RentalStepName = 'received' | 'returned' | 'deposit';
export type RentalStep = { id: string; by: 'buyer' | 'supplier'; on: string; note: string | null; amountMillimes: string | null; state: 'noted' | 'confirmed' | 'disputed'; answer: string | null };
export type SupplyRental = { from: string; to: string; dayMillimes: string; vatBps: number; depositMillimes: string; transportTtcMillimes: string; steps: Partial<Record<RentalStepName, RentalStep>>; extension: { id: string; to: string; days: number; amountMillimes: string; state: 'open' | 'accepted' | 'refused' } | null };
export type RentalPhoto = { id: string; step: 'received' | 'returned'; by: 'buyer' | 'supplier'; url: string | null };
export type SupplyOrder = { id: string; requestId: string; quoteId: string; kind: SupplyKind; createdAt: string; address: string; totalMillimes: string; cancelled: boolean; rental: SupplyRental | null; lines: OrderLine[]; deliveries: { id: string; on: string }[]; issues: SupplyIssue[]; payments: SupplyPayment[]; phone: string | null; supplier?: string; buyerName?: string | null };
type RequestBase = { id: string; kind: SupplyKind; title: string; place: string; neededOn: string | null; from: string | null; to: string | null; note: string | null; createdAt: string; closed: boolean; items: SupplyItem[] };
export type BuyerRequest = RequestBase & { lotId: string | null; role: 'client' | 'contractor'; keptQuoteId: string | null; asked: number; quotes: SupplyQuote[]; orders: SupplyOrder[] };
export type SupplyBuyer = { projectId: string; role: 'client' | 'contractor' | null; canAsk: boolean; site: string | null; governorateId: string; place: string; lots: { id: string; title: string; awarded: boolean }[]; requests: BuyerRequest[] };
export type SupplierRequest = RequestBase & { buyer: 'client' | 'contractor'; trade: string | null; preparing: boolean; quote: SupplyQuote | null; order: SupplyOrder | null };

const problems: Record<string, string> = {
  supply_request: 'Vérifiez le lieu et les articles.', supply_items: 'Donnez un nom, une quantité et une unité à chaque article.', supply_dates: 'Vérifiez les dates : elles ne peuvent pas être passées.',
  supply_supplier: 'Ce fournisseur n’est plus disponible.', supply_self: 'Vous ne pouvez pas vous adresser à vous-même.', supply_limit: 'Vous avez atteint la limite pour aujourd’hui. Réessayez demain.',
  supply_closed: 'Cette demande est fermée. Actualisez la page.', supply_changed: 'Le fournisseur vient de changer son prix. Actualisez la page.', supply_expired: 'Ce prix n’est plus valable. Demandez un nouveau prix.',
  supply_award: 'Vous pourrez commander quand ce lot vous sera attribué.', supply_address: 'Écrivez l’adresse de livraison.', supply_validity: 'Choisissez jusqu’à quand votre prix est valable.',
  supply_price: 'Écrivez au moins un prix valable.', supply_past: 'Vérifiez la date : elle ne peut pas être dans le futur, ni avant la commande.', supply_quantity: 'Vérifiez les quantités : elles ne peuvent pas dépasser ce qui reste à livrer.',
  supply_note: 'Expliquez en une phrase.', supply_nothing: 'Il ne reste rien à annuler.', supply_amount: 'Écrivez un montant valable.', supply_over: 'Ce montant dépasse ce qui reste à payer.',
  supply_noted: 'C’est déjà noté. Actualisez la page.', supply_step: 'Notez d’abord l’étape précédente.', supply_deposit: 'Le montant rendu ne peut pas dépasser la caution.', supply_extend: 'Choisissez une date après la fin actuelle.', supply_asked: 'Une prolongation attend déjà une réponse.',
  supplier_closed: 'Les demandes de prix ne sont pas ouvertes pour le moment.',
};
async function run<T>(name: string, input: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabaseBrowser().rpc(name, input);
  if (error) throw new Error(problems[error.hint ?? ''] ?? 'Action impossible. Actualisez la page puis réessayez.');
  return data as T;
}
export const readBuyer = (projectId: string) => run<SupplyBuyer>('supply_buyer_v1', { p_project_id: projectId });
export const readSuppliers = (projectId: string, kind: SupplyKind, governorateId: string) => run<{ id: string; name: string; depot: string; used: boolean }[]>('supply_suppliers_v1', { p_project_id: projectId, p_kind: kind, p_governorate_id: governorateId });
export const askPrice = (input: { projectId: string; lotId: string | null; kind: SupplyKind; governorateId: string; place: string; neededOn: string | null; from: string | null; to: string | null; note: string; items: { label: string; quantityMilli: string; unit: string }[]; supplierIds: string[] }) => run<string>('supply_request_v1', { p_input: input });
export const inviteSupplier = (requestId: string, email: string | null) => projectApi<{ state: 'sent' | 'link'; sent?: boolean; token?: string }>('/api/supply/invitations', { requestId, email });
export const invitationLink = (token: string) => `${window.location.origin}/auth/register#fournisseur=${token}`;
export const keepQuote = (requestId: string, quoteId: string | null) => run<null>('supply_keep_v1', { p_request_id: requestId, p_quote_id: quoteId });
export const closeRequest = (requestId: string) => run<null>('supply_keep_v1', { p_request_id: requestId, p_close: true });
export const orderQuote = (quoteId: string, address: string) => run<string>('supply_order_v1', { p_quote_id: quoteId, p_address: address });
export const noteDelivery = (orderId: string, on: string, lines: { itemId: string; deliveredMilli: string; refusedMilli: string }[], key: string) => run<string>('supply_delivery_v1', { p_order_id: orderId, p_delivered_on: on, p_lines: lines, p_key: key });
export const openIssue = (orderId: string, side: 'buyer' | 'supplier', kind: SupplyIssueKind, note: string) => run<string>('supply_issue_v1', { p_order_id: orderId, p_side: side, p_kind: kind, p_note: note });
export const answerIssue = (issueId: string, action: 'accept' | 'refuse' | 'answer' | 'close', answer = '') => run<null>('supply_issue_answer_v1', { p_issue_id: issueId, p_action: action, p_answer: answer });
export const noteSupplyPayment = (orderId: string, amount: number, on: string, method: string, key: string) => run<string>('supply_payment_v1', { p_order_id: orderId, p_amount_millimes: amount, p_paid_on: on, p_method: method, p_key: key });
export const answerSupplyPayment = (paymentId: string, action: 'confirm' | 'dispute' | 'withdraw') => run<null>('supply_payment_answer_v1', { p_payment_id: paymentId, p_action: action });
type Side = 'buyer' | 'supplier';
export const noteRental = (orderId: string, side: Side, step: RentalStepName, on: string, note: string, amount: number | null) => run<string>('supply_rental_v1', { p_order_id: orderId, p_side: side, p_step: step, p_on: on, p_note: note, p_amount_millimes: amount });
export const answerRental = (stepId: string, action: 'confirm' | 'dispute', answer = '') => run<null>('supply_rental_answer_v1', { p_step_id: stepId, p_action: action, p_answer: answer });
export const askExtension = (orderId: string, to: string) => run<string>('supply_extend_v1', { p_order_id: orderId, p_new_end: to });
export const answerExtension = (id: string, action: 'accept' | 'refuse' | 'withdraw') => run<null>('supply_extend_answer_v1', { p_extension_id: id, p_action: action });
const PHOTOS = '/api/supply/photos';
export const readRentalPhotos = (orderId: string) => projectApi<RentalPhoto[]>(`${PHOTOS}?order_id=${orderId}`);
export async function sendRentalPhoto(orderId: string, side: Side, step: 'received' | 'returned', file: File) {
  const photo = await lightPhoto(file);
  const target = await projectApi<{ id: string; path: string; token: string | null }>(PHOTOS, { action: 'upload', orderId, side, step, mime: photo.type, size: photo.size, key: crypto.randomUUID() });
  if (target.token) {
    const { error } = await supabaseBrowser().storage.from('dao-private').uploadToSignedUrl(target.path, target.token, photo, { contentType: photo.type, upsert: true });
    if (error) throw new Error('La photo n’est pas arrivée. Vérifiez le réseau, puis réessayez.');
  }
  await projectApi(PHOTOS, { action: 'ready', photoId: target.id });
}
export const readInbox = () => run<SupplierRequest[]>('supply_supplier_v1');
export const sendQuote = (input: Record<string, unknown>) => run<string>('supply_quote_v1', { p_input: input });

/** Le lien reçu est gardé dans ce navigateur, et voyage avec le compte si l'e-mail est confirmé ailleurs. */
const LINK = 'dao.supply.link';
export const isLinkToken = (value: string) => /^[0-9a-f]{40,100}$/.test(value);
export const keepLink = (token: string) => { try { localStorage.setItem(LINK, token); } catch { /* stockage indisponible : le compte garde le lien */ } };
export async function claimRequests(): Promise<void> {
  let token: string | null = null;
  try { token = localStorage.getItem(LINK); } catch { /* idem */ }
  if (!token) { const { data } = await supabaseBrowser().auth.getSession(); token = (data.session?.user.user_metadata?.supply_link as string | undefined) ?? null; }
  try { await run<number>('supply_claim_v1', { p_token: token }); try { localStorage.removeItem(LINK); } catch { /* idem */ } } catch { /* la liste reste lisible : la prochaine ouverture réessaie */ }
}

export const message = (problem: unknown) => problem instanceof Error ? problem.message : 'Action impossible. Réessayez.';
export { readAmount, showAmount };
export const tnd = (millimes: string | number) => `${showAmount(millimes)} TND`;
export const quantity = (milli: string | number) => showAmount(milli);
const day = (iso: string, month: 'short' | 'long') => new Date(`${iso}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month, timeZone: 'UTC' });
export const shortDay = (iso: string) => day(iso, 'short');
export const longDay = (iso: string) => day(iso, 'long');
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
export const paidOf = (order: SupplyOrder) => order.payments.filter(item => item.state !== 'disputed').reduce((sum, item) => sum + Number(item.amountMillimes), 0);
/** Même arrondi que la base : chaque prix hors taxes est arrondi au millime après la TVA. */
export const withVat = (millimes: number, vatBps: number) => Math.round(millimes * (10_000 + vatBps) / 10_000);

export type SupplyState = { label: string; tone: StatusTone };
export function orderState(order: SupplyOrder): SupplyState {
  if (order.issues.some(issue => issue.state === 'open')) return { label: 'Problème signalé', tone: 'problem' };
  if (order.cancelled) return { label: 'Annulé', tone: 'neutral' };
  if (order.kind === 'rent') {
    const steps = order.rental?.steps ?? {}, deposit = Number(order.rental?.depositMillimes ?? 0) > 0;
    if (Object.values(steps).some(step => step.state === 'disputed')) return { label: 'À vérifier ensemble', tone: 'problem' };
    if (steps.returned) return steps.deposit || !deposit ? { label: 'Terminé', tone: 'success' } : { label: 'Rendu', tone: 'waiting' };
    return steps.received ? { label: 'En location', tone: 'action' } : { label: 'Réservé', tone: 'success' };
  }
  if (order.lines.every(line => Number(line.leftMilli) === 0)) return { label: 'Livré', tone: 'success' };
  return order.deliveries.length ? { label: 'Livré en partie', tone: 'waiting' } : { label: 'Commandé', tone: 'success' };
}
export function requestState(request: BuyerRequest): SupplyState {
  if (request.closed) return { label: 'Fermée', tone: 'neutral' };
  if (request.keptQuoteId) return request.quotes.find(quote => quote.id === request.keptQuoteId)?.expired ? { label: 'Prix expiré', tone: 'problem' } : { label: 'Prix gardé', tone: 'action' };
  const prices = request.quotes.filter(quote => quote.state === 'sent').length;
  return prices ? { label: prices > 1 ? 'Prix reçus' : 'Prix reçu', tone: 'waiting' } : { label: 'En attente', tone: 'neutral' };
}
export function inboxState(request: SupplierRequest): SupplyState {
  if (request.order) return orderState(request.order);
  if (request.closed) return { label: 'Fermée', tone: 'neutral' };
  if (!request.quote) return { label: 'À répondre', tone: 'action' };
  return request.quote.state === 'declined' ? { label: 'Refusée', tone: 'neutral' } : request.quote.expired ? { label: 'Prix expiré', tone: 'problem' } : { label: 'Prix envoyé', tone: 'waiting' };
}
/** Les moins chers ne se comparent qu'à quantité égale : une réponse incomplète ou expirée ne gagne jamais. */
export const cheapest = (request: BuyerRequest) => request.quotes.filter(quote => quote.state === 'sent' && quote.complete && !quote.expired).sort((a, b) => Number(a.totalMillimes) - Number(b.totalMillimes))[0] ?? null;
/** Achats directs du Client, cautions exclues : jamais ceux d'un Artisan, déjà compris dans son contrat. */
export function directSpend(buyer: SupplyBuyer) {
  const orders = buyer.requests.filter(request => request.role === 'client').flatMap(request => request.orders).filter(order => !order.cancelled);
  const of = (kind: SupplyKind) => { const list = orders.filter(order => order.kind === kind); return { count: list.length, total: list.reduce((sum, order) => sum + Number(order.totalMillimes), 0) }; };
  return { sale: of('sale'), rent: of('rent') };
}
