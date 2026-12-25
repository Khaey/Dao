// #911 — Réception des lots et clôture du chantier. Les droits et les états viennent de la base ; l'écran n'ajoute aucune règle.
import type { StatusTone } from '../ui';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { timedFetch } from '../../lib/timed-fetch';

export type Role = 'client' | 'contractor';
export type Rule = 'none' | 'agreement' | 'signed';
export type ReceptionState = 'to_confirm' | 'confirmed' | 'disputed' | 'withdrawn' | 'replaced';
export type Money = { revisedMillimes: string; confirmedMillimes: string; /** `null` : historique des versements pas encore confirmé complet. */ balanceMillimes: string | null };
export type ReserveLine = { id: string; title: string; severity: string; location: string | null; dueDate: string | null };
export type Warranty = { label: string; months: number; endsOn: string };
export type Reception = {
  id: string; reference: string; state: ReceptionState; preparedAt: string; preparedBy: Role; confirmedAt: string | null; /** Une réserve a été ajoutée depuis la préparation. */ outdated: boolean;
  content: { receivedOn: string; outcome: 'with_reserves' | 'without_reserves'; warranties: Warranty[]; notes: string | null; money: Money };
  reserves: Array<ReserveLine & { status: string; lifted: boolean }>; reservesSince: number;
  documents: Array<{ id: string; name: string; status: string; role: Role; at: string }>;
  events: Array<{ event: string; role: Role; at: string; reason: string | null }>;
  canEdit: boolean; canConfirm: boolean; canDispute: boolean; canWithdraw: boolean; canAttach: boolean;
};
export type ReceptionLot = {
  awardItemId: string; awardId: string; title: string | null; contractorName: string; active: boolean; viewerRole: Role | 'observer';
  openReserves: ReserveLine[]; reserveCount: number; money: Money; reception: Reception | null; done: boolean; canPrepare: boolean;
  previous: Array<{ id: string; reference: string; state: ReceptionState; preparedAt: string }>;
};
export type Remaining = { lots: number; withoutReception: number; openReserves: number; unknownBalance: number; unsettled: number; pendingPayments: number };
export type ReceptionSnapshot = {
  projectId: string; rule: Rule; lots: ReceptionLot[];
  closure: { closed: boolean; at: string | null; reason: string | null; /** `null` pour un Artisan : les autres lots ne le regardent pas. */ remaining: Remaining | null; canSetRule: boolean; canClose: boolean; canReopen: boolean };
};

export const RECEPTION_API = '/api/projects/reception';
export const receptionEvent: Record<string, string> = {
  prepared: 'a préparé le procès-verbal', replaced: 'a remplacé cette version', withdrawn: 'a retiré le procès-verbal', confirmed: 'a accepté la réception',
  disputed: 'a contesté le procès-verbal', attached: 'a ajouté un exemplaire signé',
};
export const roleName: Record<Role, string> = { client: 'Le Client', contractor: 'L’Artisan' };

export const warrantyActive = (warranty: Warranty, today: string) => warranty.endsOn >= today;

/** Rien d'optionnel n'est utilisé (procès-verbal, réserve, versement) : l'écran se réduit à la clôture. */
export const isSimple = (data: ReceptionSnapshot) => data.rule === 'none' && !data.closure.remaining?.pendingPayments
  && data.lots.every(l => !l.reception && !l.previous.length && !l.reserveCount && l.money.balanceMillimes === null && BigInt(l.money.confirmedMillimes) === BigInt(0));

export function lotStatus(lot: ReceptionLot, rule: Rule): { label: string; tone: StatusTone } {
  const r = lot.reception;
  if (!r) return rule === 'none' ? { label: 'Non demandée', tone: 'neutral' } : { label: 'À préparer', tone: 'waiting' };
  if (r.state === 'disputed') return { label: 'Contestée', tone: 'problem' };
  if (r.state === 'to_confirm') return { label: r.canDispute ? 'Votre réponse' : 'En attente', tone: r.canDispute ? 'action' : 'waiting' };
  if (!lot.done) return { label: 'À signer', tone: 'waiting' };
  const left = r.reserves.filter(x => !x.lifted).length;
  return left ? { label: 'Avec réserves', tone: 'waiting' } : { label: 'Réceptionné', tone: 'success' };
}

/** Points encore ouverts, dans l'ordre où l'on termine un chantier. */
export function remainingItems(r: Remaining, rule: Rule): Array<{ key: string; done: boolean; text: string }> {
  const lots = (n: number) => `${n} lot${n > 1 ? 's' : ''}`;
  return [
    ...(rule === 'none' ? [] : [{ key: 'reception', done: r.withoutReception === 0, text: r.withoutReception ? `Procès-verbal à terminer pour ${lots(r.withoutReception)}` : 'Tous les lots sont réceptionnés' }]),
    { key: 'reserves', done: r.openReserves === 0, text: r.openReserves ? `${r.openReserves} réserve${r.openReserves > 1 ? 's' : ''} à lever` : 'Aucune réserve à lever' },
    ...(r.pendingPayments ? [{ key: 'pending', done: false, text: `${r.pendingPayments} versement${r.pendingPayments > 1 ? 's' : ''} sans réponse ou contesté${r.pendingPayments > 1 ? 's' : ''}` }] : []),
    // Un solde inconnu n'est pas un point à régler : suivre ses versements dans D.A.O. est facultatif.
    ...(r.unknownBalance && !r.unsettled ? [] : [{ key: 'balance', done: r.unsettled === 0, text: r.unsettled ? `${lots(r.unsettled)} dont le solde n’est pas à zéro` : 'Tous les lots sont soldés' }]),
  ];
}

/** Le PDF demande la session : il est lu puis enregistré, jamais ouvert par une adresse publique. */
export async function downloadReceptionPdf(projectId: string, reception: Reception) {
  const { data } = await supabaseBrowser().auth.getSession();
  if (!data.session) throw new Error('Session expirée. Reconnectez-vous.');
  const response = await timedFetch(`${RECEPTION_API}?project_id=${encodeURIComponent(projectId)}&reception_id=${encodeURIComponent(reception.id)}`, { headers: { Authorization: 'Bearer ' + data.session.access_token } });
  if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error ?? 'Le PDF n’est pas disponible.');
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url; link.download = `reception-${reception.reference.toLowerCase()}.pdf`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
