// #850 — Versements déclarés d'un lot attribué : types et libellés de `lot_payments_snapshot_v1`.
import type { StatusTone } from '../ui/layout';

export type PaymentRole = 'client' | 'contractor';
export type PaymentState = 'declared' | 'confirmed' | 'disputed' | 'withdrawn' | 'replaced' | 'cancelled';
export type LotPayment = {
  id: string; state: PaymentState; kind: 'advance' | 'settlement'; amountMillimes: string; paidOn: string; method: 'cash' | 'transfer' | 'cheque' | 'other';
  note: string | null; declaredAt: string; installmentNo: number | null; replacesId: string | null; requestId?: string | null;
  pendingCancel: { role: PaymentRole; reason: string | null; at: string } | null;
  documents: Array<{ id: string; name: string; status: string }>;
  history: Array<{ event: string; role: PaymentRole; at: string; reason: string | null }>;
  canConfirm: boolean; canDispute: boolean; canCorrect: boolean; canWithdraw: boolean; canAttach: boolean; canRequestCancel: boolean; canAnswerCancel: boolean;
};
export type MoneySummary = {
  agreedMillimes: string; netChangesMillimes: string; acceptedChanges: number; revisedMillimes: string;
  confirmedMillimes: string; confirmedCount: number; advanceMillimes: string; settlementMillimes: string;
  pendingMillimes: string; pendingCount: number; disputedMillimes: string; disputedCount: number;
  history: { state: 'unknown' | 'stated' | 'complete'; role: PaymentRole | null; at: string | null; reason: string | null };
  /** `null` tant que l'historique n'est pas confirmé complet : inconnu n'est pas zéro. */
  paidMillimes: string | null; balanceMillimes: string | null; maxBalanceMillimes: string;
  works: { situations: number; valuedMillimes: string | null; unpricedLines: number; duplicatedLines: number; overQuantityLines: number; indicative: true };
};
export type Installment = { no: number; label: string | null; dueDate: string | null; amountMillimes: string | null; status: string; /** Versements confirmés sur cette échéance, dans la version convenue. */ confirmedMillimes?: string };
export type PaymentRequestState = 'open' | 'partial' | 'paying' | 'settled' | 'refused' | 'withdrawn';
/** #880 — Demande de paiement réglée par virement hors de D.A.O. Le RIB est masqué quand la demande est close. */
export type PaymentRequest = {
  id: string; reference: string; state: PaymentRequestState; kind: LotPayment['kind']; label: string; amountMillimes: string;
  confirmedMillimes: string; pendingMillimes: string; remainingMillimes: string; installmentNo: number | null; requestedAt: string;
  account: { holder: string; rib: string | null; ribEnd: string } | null; accountChanged: boolean;
  history: Array<{ event: string; role: PaymentRole; at: string; reason: string | null }>;
  canPay: boolean; canRefuse: boolean; canWithdraw: boolean;
};
export type PaymentLot = {
  awardItemId: string; awardId: string; requestId: string; title: string | null; contractorName: string; active: boolean; viewerRole: PaymentRole | 'observer';
  summary: MoneySummary; canDeclare: boolean; canStateHistory: boolean; canAnswerHistory: boolean; installments: Installment[] | null; payments: LotPayment[];
  /** Dernier contrôle technique terminé et aucune réserve ouverte : un repère, sans effet sur le paiement. */
  validation?: { validated: boolean; openReserves: number };
  requests?: PaymentRequest[]; canRequest?: boolean; requestableMillimes?: string | null; lastAccount?: { holder: string; rib: string } | null;
};
export type PaymentsSnapshot = { projectId: string; declarativeOnly: true; moneyMoved: false; debtCreated: false; lots: PaymentLot[]; paymentId?: string; replayed?: boolean };

export const paymentKind = { advance: 'Avance', settlement: 'Règlement' } as const;
export const paymentMethod = { cash: 'Espèces', transfer: 'Virement', cheque: 'Chèque', other: 'Autre moyen' } as const;
export const paymentState: Record<PaymentState, { label: string; tone: StatusTone }> = {
  declared: { label: 'À confirmer', tone: 'waiting' }, confirmed: { label: 'Confirmé', tone: 'success' }, disputed: { label: 'Contesté', tone: 'problem' },
  withdrawn: { label: 'Retiré', tone: 'neutral' }, replaced: { label: 'Corrigé', tone: 'neutral' }, cancelled: { label: 'Annulé', tone: 'neutral' },
};
export const requestState: Record<PaymentRequestState, { label: string; tone: StatusTone }> = {
  open: { label: 'À payer', tone: 'action' }, partial: { label: 'Payée en partie', tone: 'action' }, paying: { label: 'Paiement à confirmer', tone: 'waiting' },
  settled: { label: 'Payée', tone: 'success' }, refused: { label: 'Refusée', tone: 'problem' }, withdrawn: { label: 'Retirée', tone: 'neutral' },
};
/** RIB tunisien : 20 chiffres, clé de contrôle modulo 97 (même règle que la base). */
export const cleanRib = (value: string) => value.replace(/\s/g, '');
export const validRib = (value: string) => { const rib = cleanRib(value); return /^\d{20}$/.test(rib) && BigInt(rib) > BigInt(0) && BigInt(rib) % BigInt(97) === BigInt(0); };
/** Banque, agence, compte, clé : la présentation des relevés tunisiens. */
export const showRib = (rib: string) => `${rib.slice(0, 2)} ${rib.slice(2, 5)} ${rib.slice(5, 18)} ${rib.slice(18)}`;
export const historyState: Record<MoneySummary['history']['state'], { label: string; tone: StatusTone }> = {
  unknown: { label: 'À compléter', tone: 'neutral' }, stated: { label: 'À confirmer', tone: 'waiting' }, complete: { label: 'Complet', tone: 'success' },
};
export const paymentEvent: Record<string, string> = {
  declared: 'Versement déclaré', confirmed: 'Réception confirmée', disputed: 'Versement contesté', withdrawn: 'Déclaration retirée', replaced: 'Remplacé par une correction',
  cancel_requested: 'Annulation demandée', cancelled: 'Annulation acceptée', cancel_refused: 'Annulation refusée',
};
export const installmentStatus: Record<string, string> = { pending: 'prévue', declared: 'déclarée prête', verified: 'vérifiée', authorized: 'autorisée', contested: 'contestée' };
export const partyName: Record<PaymentRole, string> = { client: 'le Client', contractor: 'l’Artisan' };

const sum = (lots: PaymentLot[], pick: (s: MoneySummary) => string) => lots.reduce((total, lot) => total + BigInt(pick(lot.summary)), BigInt(0)).toString();
/** Total du chantier. Payé et solde ne sont annoncés que si l'historique de chaque lot actif est complet. */
export function paymentTotals(lots: PaymentLot[]) {
  const active = lots.filter(lot => lot.active);
  const complete = active.filter(lot => lot.summary.history.state === 'complete').length;
  const known = active.length > 0 && complete === active.length;
  return {
    lots: active.length, complete, known, revisedMillimes: sum(active, s => s.revisedMillimes), confirmedMillimes: sum(active, s => s.confirmedMillimes),
    pendingMillimes: sum(active, s => s.pendingMillimes), disputedMillimes: sum(active, s => s.disputedMillimes),
    pendingCount: active.reduce((n, l) => n + l.summary.pendingCount, 0), disputedCount: active.reduce((n, l) => n + l.summary.disputedCount, 0),
    balanceMillimes: known ? sum(active, s => s.balanceMillimes!) : null, maxBalanceMillimes: sum(active, s => s.maxBalanceMillimes),
  };
}
/** Le lot attend une réponse de la personne connectée. */
export const lotNeedsAnswer = (lot: PaymentLot) => lot.canAnswerHistory || Boolean(lot.requests?.some(r => r.canPay))
  || lot.payments.some(p => p.canAnswerCancel || (p.state === 'declared' && p.canConfirm) || (p.state === 'disputed' && p.canCorrect));
