// #1014, étape 3 — Prix de l'architecte et paiements notés : déclaratif, à part du budget et des versements des lots.
import { supabaseBrowser } from './supabase-browser';
import { tndToMillimes } from './bid-sub-lots';
import type { StatusTone } from '../components/ui';

export type FeePayment = { id: string; installmentNo: number | null; amountMillimes: string; paidOn: string; method: string; state: 'declared' | 'confirmed' | 'disputed'; reason: string | null };
export type FeeInstallment = { label: string; amountMillimes: string };
export type FeeOffer = { id: string; kind: 'fixed' | 'visit'; amountMillimes: string; installments: FeeInstallment[]; state: 'open' | 'accepted' | 'refused'; createdAt: string };
export type EngineeringFee = { mandateId: string; projectId: string; status: string; missions: string[]; createdAt: string; site: string; name: string; daoOffice?: boolean; offer: FeeOffer | null; payments: FeePayment[] };

const problems: Record<string, string> = {
  fee_archived: 'Ce chantier est archivé.', fee_closed: 'Cette proposition vient de changer. Actualisez la page.', fee_accepted: 'Le Client a déjà accepté votre prix.',
  fee_amount: 'Écrivez un montant valide.', fee_installments: 'Donnez un nom et un montant à chaque paiement.', fee_sum: 'Le total des paiements doit être égal à votre prix.',
  fee_missing: 'Le prix n’est pas encore accepté.', fee_date: 'La date du paiement ne peut pas être dans le futur.', fee_over: 'Ce montant dépasse ce qui reste à payer.',
  fee_reason: 'Expliquez en quelques mots (5 caractères au minimum).', mission_conflict: 'Cette personne travaille déjà comme Artisan ou gestionnaire sur ce chantier : elle ne peut pas le contrôler.',
  subscription_limit: 'L’architecte ne peut pas prendre une mission de plus pour le moment.',
};
async function run<T>(name: string, input: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabaseBrowser().rpc(name, input);
  if (error) throw new Error(problems[error.hint ?? ''] ?? 'Action impossible. Actualisez la page puis réessayez.');
  return data as T;
}
export async function readFees(projectId: string | null = null): Promise<EngineeringFee[]> {
  const { data, error } = await supabaseBrowser().rpc('engineering_fees_v1', { p_project_id: projectId });
  if (error) throw new Error('Les prix et les paiements sont momentanément indisponibles.');
  return (data ?? []) as EngineeringFee[];
}
export const sendPrice = (mandateId: string, kind: FeeOffer['kind'], amount: number, installments: { label: string; amount: number }[]) =>
  run<string>('engineering_fee_offer_v1', { p_mandate_id: mandateId, p_kind: kind, p_amount_millimes: amount, p_installments: kind === 'fixed' ? installments.map(item => ({ label: item.label.trim(), amountMillimes: String(item.amount) })) : null });
export const answerPrice = (offerId: string, accept: boolean) => run<null>('engineering_fee_answer_v1', { p_offer_id: offerId, p_accept: accept });
export const notePayment = (input: { mandateId: string; installmentNo: number | null; amount: number; paidOn: string; method: string; key: string }) =>
  run<string>('engineering_fee_payment_v1', { p_mandate_id: input.mandateId, p_installment_no: input.installmentNo, p_amount_millimes: input.amount, p_paid_on: input.paidOn, p_method: input.method, p_idempotency_key: input.key });
export const answerPayment = (paymentId: string, action: 'confirm' | 'dispute' | 'withdraw', reason: string | null = null) => run<null>('engineering_fee_payment_answer_v1', { p_payment_id: paymentId, p_action: action, p_reason: reason });

/** « 3 000 » se saisit comme il s'affiche. */
export const readAmount = (text: string) => { const value = tndToMillimes(text.replace(/\s/g, '')); return value !== null && value > 0 ? value : null; };
export const showAmount = (millimes: number | string) => String(Number(millimes) / 1000).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))(?<!,\d*)/g, ' ');

/** Paiements proposés d'avance : après les plans et à la fin, en parts égales, au millime près. */
export function usualPayments(missions: string[]) {
  const studies = missions.some(id => id !== 'control' && id !== 'reception');
  return studies && missions.includes('control') ? [missions.includes('plans') ? 'Après les plans' : 'Après les études', 'À la fin des contrôles'] : ['À la fin de la mission'];
}
export const share = (total: number, parts: number, index: number) => index < parts - 1 ? Math.floor(total / parts / 1000) * 1000 : total - Math.floor(total / parts / 1000) * 1000 * (parts - 1);

const sum = (items: FeePayment[]) => items.reduce((total, item) => total + Number(item.amountMillimes), 0);
export type FeeLine = { no: number; label: string; amount: number; left: number; payments: FeePayment[]; state: string; tone: StatusTone };
export function feeLines(fee: EngineeringFee): FeeLine[] {
  return (fee.offer?.installments ?? []).map((item, index) => {
    const payments = fee.payments.filter(payment => payment.installmentNo === index + 1), amount = Number(item.amountMillimes);
    const has = (state: FeePayment['state']) => payments.some(payment => payment.state === state);
    const [state, tone]: [string, StatusTone] = has('disputed') ? ['Non reçu', 'problem'] : has('declared') ? ['À confirmer', 'waiting'] : sum(payments) >= amount ? ['Payé', 'success'] : payments.length ? ['Payé en partie', 'neutral'] : ['À venir', 'neutral'];
    return { no: index + 1, label: item.label, amount, left: Math.max(0, amount - sum(payments)), payments, state, tone };
  });
}
export const feeReceived = (fee: EngineeringFee) => sum(fee.payments.filter(payment => payment.state === 'confirmed'));
export const feeToConfirm = (fee: EngineeringFee) => fee.payments.filter(payment => payment.state === 'declared');
