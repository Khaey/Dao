// #850 — Versements déclarés d'un lot attribué : types et libellés de `lot_payments_snapshot_v1`.
import type { StatusTone } from '../ui/layout';
import type { PaymentMode, SettlementMode } from '../../lib/precontract';
import type { PlanRhythm } from '../../lib/payment-plan';

export type PaymentRole = 'client' | 'contractor';
export type PaymentState = 'declared' | 'confirmed' | 'disputed' | 'withdrawn' | 'replaced' | 'cancelled';
export type LotPayment = {
  id: string; state: PaymentState; kind: 'advance' | 'settlement'; amountMillimes: string; paidOn: string; method: 'cash' | 'transfer' | 'cheque' | 'card' | 'other';
  note: string | null; declaredAt: string; installmentNo: number | null; replacesId: string | null; requestId?: string | null;
  pendingCancel: { role: PaymentRole; reason: string | null; at: string } | null;
  documents: Array<{ id: string; name: string; status: string }>;
  history: Array<{ event: string; role: PaymentRole | 'staff'; at: string; reason: string | null }>;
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
export type Installment = { no: number; label: string | null; dueDate: string | null; amountMillimes: string | null; status: string; /** Paiements confirmés sur cette échéance, dans la version convenue. */ confirmedMillimes?: string;
  kind?: 'advance' | null; /** Demande en cours, et total déjà demandé sur cette échéance. */ requestId?: string | null; requestedMillimes?: string };
export type PaymentRequestState = 'open' | 'partial' | 'paying' | 'settled' | 'refused' | 'withdrawn';
/** #880 — Demande de paiement réglée par virement hors de D.A.O. Le RIB est masqué quand la demande est close. */
export type PaymentRequest = {
  id: string; reference: string; state: PaymentRequestState; kind: LotPayment['kind']; label: string; amountMillimes: string;
  confirmedMillimes: string; pendingMillimes: string; remainingMillimes: string; installmentNo: number | null; requestedAt: string;
  account: { holder: string; rib: string | null; ribEnd: string } | null; accountChanged: boolean;
  history: Array<{ event: string; role: PaymentRole; at: string; reason: string | null }>;
  canPay: boolean; canRefuse: boolean; canWithdraw: boolean;
  /** Avis de D.A.O. sur l'étape, quand le lot a choisi ce suivi. Un avis technique : ni garantie, ni ordre de paiement. */
  check?: { state: 'pending' | 'verified' | 'to_fix'; at: string | null; note: string | null; since: string; /** Délai de vérification dépassé. */ late: boolean } | null;
  /** Lien Konnect ou Flouci de l'Artisan, quand le paiement par carte est convenu. */
  paymentLink?: string | null;
};
type PlanTerms = { paymentMode: PaymentMode; settlementMode: SettlementMode; /** Intermédiaire, quand l'argent lui est confié. */ holderName?: string | null };
/** Façon de payer convenue, et proposition en attente. Elle vit dans l'accord de l'attribution (« Conditions et échéances »). */
export type LotPlan = PlanTerms & { canPropose: boolean; proposal: (PlanTerms & { agreementId: string; versionId: string; role: PaymentRole; mine: boolean; accepted: boolean; otherChanges: boolean; installments: Installment[] }) | null };
/** Ouvert par l'Admin dans les Paramètres ; « Par lot » et « Virement direct » y sont toujours. */
export type PlanOptions = { rhythms: PlanRhythm[]; modes: SettlementMode[]; advanceMaxPercent: number; maxInstallments: number; /** Qui garde l'argent, quand ce mode est ouvert. */ holderName?: string | null };
/** Argent gardé par l'intermédiaire réglé dans les Paramètres, échéance par échéance ; chaque mouvement est confirmé à la main. `covered` : déjà versé hors de ce suivi. */
export type HeldState = 'covered' | 'to_deposit' | 'declared' | 'received' | 'ready' | 'to_fix' | 'verified' | 'released';
export type HeldDeposit = { id: string | null; installmentNo: number; label: string; kind: LotPayment['kind']; amountMillimes: string; reference: string; state: HeldState; at: string | null; note: string | null;
  returning: 'asked' | 'agreed' | null; returnReason: string | null; history: Array<{ event: string; at: string; movedOn: string | null; reference: string | null; note: string | null }> };
export const heldOpen = (d: HeldDeposit) => d.state !== 'covered' && d.state !== 'released';
export type PaymentLot = {
  awardItemId: string; awardId: string; requestId: string; title: string | null; contractorName: string; active: boolean; viewerRole: PaymentRole | 'observer';
  summary: MoneySummary; canDeclare: boolean; canStateHistory: boolean; canAnswerHistory: boolean; installments: Installment[] | null; payments: LotPayment[];
  /** Dernier contrôle technique terminé et aucune réserve ouverte : un repère, sans effet sur le paiement. */
  validation?: { validated: boolean; openReserves: number };
  plan?: LotPlan | null;
  held?: { open: boolean; holder: { name: string; accountHolder: string; /** Montré au Client seulement. */ rib: string | null }; deposits: HeldDeposit[] } | null;
  requests?: PaymentRequest[]; canRequest?: boolean; requestableMillimes?: string | null; lastAccount?: { holder: string; rib: string } | null;
};
export type PaymentsSnapshot = { projectId: string; declarativeOnly: true; moneyMoved: false; debtCreated: false; planOptions?: PlanOptions; lots: PaymentLot[]; paymentId?: string; replayed?: boolean };

export const paymentKind = { advance: 'Avance', settlement: 'Règlement' } as const;
export const paymentMethod = { cash: 'Espèces', transfer: 'Virement', cheque: 'Chèque', card: 'Carte bancaire', other: 'Autre moyen' } as const;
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
  unknown: { label: 'Historique à compléter', tone: 'neutral' }, stated: { label: 'Historique à confirmer', tone: 'waiting' }, complete: { label: 'Saisie déclarée complète', tone: 'neutral' },
};
export const paymentEvent: Record<string, string> = {
  declared: 'Paiement noté', confirmed: 'Réception confirmée', disputed: 'Paiement contesté', withdrawn: 'Paiement retiré', replaced: 'Remplacé par une correction',
  cancel_requested: 'Annulation demandée', cancelled: 'Annulation acceptée', cancel_refused: 'Annulation refusée',
};
export const partyName: Record<PaymentRole | 'staff', string> = { client: 'le Client', contractor: 'l’Artisan', staff: 'l’équipe D.A.O.' };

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
/** D.A.O. doit encore donner son avis, dans le délai réglé. Le Client peut toujours payer sans attendre. */
export const awaitsCheck = (r: PaymentRequest) => Boolean(r.check && r.check.state !== 'verified' && !r.check.late) && (r.state === 'open' || r.state === 'partial');
/** Le lot attend une réponse de la personne connectée. */
export const lotNeedsAnswer = (lot: PaymentLot) => lot.canAnswerHistory || Boolean(lot.plan?.proposal && !lot.plan.proposal.accepted) || Boolean(lot.requests?.some(r => r.canPay && !awaitsCheck(r)))
  || Boolean(lot.held?.open && lot.held.deposits.some(d => lot.viewerRole === 'client' ? d.state === 'to_deposit' : d.returning ? d.returning === 'asked' : d.state === 'received' || d.state === 'to_fix'))
  || Boolean(lot.viewerRole === 'contractor' && lot.requests?.some(r => r.check?.state === 'to_fix' && r.canWithdraw))
  || lot.payments.some(p => p.canAnswerCancel || (p.state === 'declared' && p.canConfirm) || (p.state === 'disputed' && p.canCorrect));
