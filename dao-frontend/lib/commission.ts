// Commission D.A.O. d'un chantier : fixée par l'Admin après accord avec le Client, payée par le Client, jamais par l'Artisan.
export type CommissionMode = 'percent' | 'fixed' | 'none';
export type Commission = {
  mode: CommissionMode; rateBps: number | null; fixedMillimes: string | null; vatBps: number;
  /** Le Client accepte avant que la commission s'applique. */
  accepted: boolean; signed: boolean;
  /** Commission à la signature : où en est son virement. */
  payment: 'due' | 'declared' | 'confirmed' | null;
  account: { holder: string; rib: string; reference: string } | null;
};
export type CommissionParts = { net: bigint; vat: bigint; total: bigint };

const share = (amount: bigint, bps: number) => (amount * BigInt(bps) + BigInt(5000)) / BigInt(10000);
export function addVat(net: bigint, vatBps: number): CommissionParts { const vat = share(net, vatBps); return { net, vat, total: net + vat }; }
/** Commission due pour une somme versée à l'Artisan, en millimes entiers. */
export function commissionOn(amountMillimes: string, commission: Commission | null): CommissionParts | null {
  if (!commission?.accepted || commission.mode !== 'percent' || !commission.rateBps) return null;
  return addVat(share(BigInt(amountMillimes), commission.rateBps), commission.vatBps);
}
export const percentText = (bps: number) => `${String(bps / 100).replace('.', ',')} %`;
/** « 2,5 » → 250 ; refuse plus de deux décimales et tout taux hors de 0 à 100 %. */
export function parsePercent(text: string): number | null {
  const value = text.trim().replace(',', '.');
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(value)) return null;
  const bps = Math.round(Number(value) * 100);
  return bps > 0 && bps <= 10000 ? bps : null;
}
export const COMMISSION_API = '/api/projects/commission';
