// Commission D.A.O. d'un chantier : fixée par l'Admin après accord avec le Client, payée par le Client, jamais par l'Artisan.
export type CommissionMode = 'percent' | 'fixed' | 'none';
export type CommissionTerms = { mode: CommissionMode; rateBps: number | null; fixedMillimes: string | null; vatBps: number };
/** Dernière proposition de D.A.O. ; `inForce` est celle que le Client a acceptée, seule à s'appliquer. */
export type Commission = CommissionTerms & {
  role: 'client' | 'admin'; termsId: string | null; accepted: boolean; inForce: CommissionTerms | null;
  /** Commission fixe déjà virée : elle ne change plus. */
  locked: boolean;
  /** Contrat du chantier signé par le Client et l'Artisan : une commission fixe se paie dès son accord. */
  contractSigned: boolean;
  remainingMillimes: string; declaredMillimes: string; confirmedMillimes: string;
  /** Motif du dernier virement refusé, tant qu'aucun autre n'est signalé. */
  rejected: string | null;
  account: { holder: string; rib: string; reference: string } | null;
  /** Réglages de l'Admin pour une nouvelle proposition ; absents pour le Client. */
  defaults?: { percent: number; vatBps: number } | null;
};
export type CommissionTransfer = { id: string; projectId: string; project: string; client: string; amountMillimes: string; declaredAt: string; reference: string };
export type CommissionAdmin = { receivedMillimes: string; rows: CommissionTransfer[] };
export type CommissionParts = { net: bigint; vat: bigint; total: bigint };

const share = (amount: bigint, bps: number) => (amount * BigInt(bps) + BigInt(5000)) / BigInt(10000);
export function addVat(net: bigint, vatBps: number): CommissionParts { const vat = share(net, vatBps); return { net, vat, total: net + vat }; }
/** Commission due pour une somme versée à l'Artisan, en millimes entiers. */
export function commissionOn(amountMillimes: string, terms: CommissionTerms | null): CommissionParts | null {
  if (terms?.mode !== 'percent' || !terms.rateBps) return null;
  return addVat(share(BigInt(amountMillimes), terms.rateBps), terms.vatBps);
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
