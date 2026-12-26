import type { Installment, PaymentMode, ReferenceSubLot } from './precontract';
import { addMonths, INSTALLMENT_LABEL_MAX } from './installment-suggestion';

/** Façons de payer proposées sur un lot. Les autres cadences restent dans « Conditions et échéances ». */
export type PlanRhythm = Extract<PaymentMode, 'lot_end' | 'milestone' | 'monthly' | 'sub_lot' | 'free'>;
export type PlanLine = { label: string; due_date: string | null; amount: bigint; kind?: 'advance' };
export type PlanEdit = { label?: string; date?: string; amount?: bigint | null };
export type PlanInput = { total: bigint; advancePercent: number; rhythm: PlanRhythm; count: number; start: string; subLots: ReferenceSubLot[]; edits: Record<number, PlanEdit> };

const DINAR = BigInt(1000), ZERO = BigInt(0);
/** Dinars entiers quand le montant le permet, sinon au millime. */
const round = (value: bigint) => value >= DINAR ? value / DINAR * DINAR : value;
const names: Record<PlanRhythm, (i: number) => string> = { lot_end: () => 'Lot terminé', milestone: i => `Étape ${i + 1}`, monthly: i => `Mois ${i + 1}`, sub_lot: i => `Sous-lot ${i + 1}`, free: i => `Échéance ${i + 1}` };

/** Lignes de l'échéancier : la dernière prend toujours le reste, donc la somme égale le montant attribué au millime près. */
export function planLines({ total, advancePercent, rhythm, count, start, subLots, edits }: PlanInput): PlanLine[] {
  const down = round(total * BigInt(advancePercent) / BigInt(100));
  const rest = total - down;
  const n = rhythm === 'lot_end' ? 1 : rhythm === 'sub_lot' ? subLots.length : count;
  const part = round(rest / BigInt(Math.max(n, 1)));
  const from = new Date(`${start}T00:00:00.000Z`);
  let left = rest;
  const lines = Array.from({ length: n }, (_, i): PlanLine => {
    const edit = edits[i] ?? {}, sub = rhythm === 'sub_lot' ? subLots[i] : null;
    const amount = i === n - 1 ? left : edit.amount ?? part;
    left -= amount;
    const label = (edit.label ?? sub?.title ?? names[rhythm](i)).trim().slice(0, INSTALLMENT_LABEL_MAX).trim();
    return { label, amount, due_date: rhythm === 'monthly' ? addMonths(from, i + 1).toISOString().slice(0, 10) : edit.date || sub?.end_date || null };
  });
  return down > ZERO ? [{ label: 'Avance', due_date: null, amount: down, kind: 'advance' }, ...lines] : lines;
}
export const planReady = (lines: PlanLine[]) => lines.length > 0 && lines.every(line => line.label.length > 0 && line.amount > ZERO);
export const toInstallments = (lines: PlanLine[]): Installment[] => lines.map(({ amount, ...line }) => ({ ...line, amount_millimes: Number(amount) }));
export const advancePercent = (total: bigint, first?: { kind?: string | null; amountMillimes: string | null }) =>
  first?.kind === 'advance' && total > ZERO ? Math.round(Number(BigInt(first.amountMillimes ?? '0') * BigInt(1000) / total) / 10) : 0;
