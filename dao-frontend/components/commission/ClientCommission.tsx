'use client';
// La commission D.A.O. vue par le Client : il l'accepte, puis la paie à la signature ou avec chaque paiement.
import { addVat, commissionOn, percentText, type Commission } from '../../lib/commission';
import { formatMillimes } from '../../lib/money';
import { CopyLine } from '../payments/CopyLine';
import { showRib } from '../payments/model';
import { Primary } from '../payments/parts';
import { Card, StatusBadge } from '../ui';

const amount = (value: bigint) => formatMillimes(String(value));
const plain = (value: bigint) => String(Number(value) / 1000).replace('.', ',');

export function ClientCommission({ commission, busy, onAct }: { commission: Commission; busy: boolean; onAct: (body: { action: 'accept'; termsId: string } | { action: 'declare'; amountMillimes: string }) => void }) {
  const fixed = commission.mode === 'fixed' ? addVat(BigInt(commission.fixedMillimes ?? '0'), commission.vatBps) : null;
  const current = commission.inForce?.mode === 'fixed' ? addVat(BigInt(commission.inForce.fixedMillimes ?? '0'), commission.inForce.vatBps) : null;
  const remaining = BigInt(commission.remainingMillimes), declared = BigInt(commission.declaredMillimes);
  // Une commission fixe en cours de changement ne se paie pas : le Client répond d'abord.
  const due = remaining > BigInt(0) && !(current && !commission.accepted) && commission.account;
  if (commission.accepted && !due && declared <= BigInt(0)) return null;
  return <Card className="space-y-3 border-l-4 border-l-vif p-3.5 sm:p-6" data-testid="client-commission">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold text-ink">Commission D.A.O.</h2>
      <StatusBadge vivid tone={!commission.accepted || due ? 'action' : 'waiting'}>{!commission.accepted ? 'Votre accord' : due ? 'À payer' : 'Virement déclaré'}</StatusBadge></div>
    {!commission.accepted && <><p className="text-sm text-ink">{fixed ? <><strong>{amount(fixed.total)}</strong>, TVA comprise, une seule fois à la signature du contrat.</> : <><strong>{percentText(commission.rateBps ?? 0)} HT</strong> en plus de chaque paiement à l’Artisan. Pour {formatMillimes('10000000')}, cela fait {amount(commissionOn('10000000', commission)!.total)}, TVA comprise.</>}</p>
      <p className="text-sm text-ink/70">C’est le montant convenu avec D.A.O. pour ce chantier. Il ne changera pas sans votre accord.</p>
      <Primary type="button" disabled={busy} onClick={() => onAct({ action: 'accept', termsId: commission.termsId! })}>Accepter la commission</Primary></>}
    {due && <>{commission.rejected && <p role="alert" className="text-sm text-red-700">D.A.O. n’a pas reçu le dernier virement : {commission.rejected}</p>}
      <p className="text-xl font-bold tabular-nums text-ink">{amount(remaining)}</p>
      <p className="text-sm text-ink/75">{current ? <>{amount(current.net)} et {amount(current.vat)} de TVA. D.A.O. signe le contrat après avoir reçu ce virement.</> : 'TVA comprise, pour vos paiements déjà déclarés.'}</p>
      <dl className="divide-y divide-deck-line border-y border-deck-line text-sm"><DaoLines account={due} /></dl>
      <Primary type="button" disabled={busy} onClick={() => onAct({ action: 'declare', amountMillimes: commission.remainingMillimes })}>J’ai fait le virement</Primary></>}
    {declared > BigInt(0) && <p className="text-sm text-ink/75">{amount(declared)} déclarés. {current ? 'D.A.O. vérifie son compte, puis signe le contrat.' : 'D.A.O. vérifie son compte.'}</p>}
  </Card>;
}
function DaoLines({ account }: { account: NonNullable<Commission['account']> }) {
  return <><CopyLine name="Titulaire du compte" value={account.holder} copy={account.holder} /><CopyLine name="RIB" value={showRib(account.rib)} copy={account.rib} /><CopyLine name="Référence à écrire dans le virement" value={account.reference} copy={account.reference} /></>;
}
/** Ce que le Client paie au total pour une demande : la part de l'Artisan et celle de D.A.O. */
export function CommissionTotal({ amountMillimes, commission }: { amountMillimes: string; commission: Commission | null }) {
  const parts = commissionOn(amountMillimes, commission?.inForce ?? null);
  if (!parts) return null;
  const row = (name: string, value: string, strong = false) => <div className={strong ? 'flex justify-between gap-3 pt-2 font-bold text-ink' : 'flex justify-between gap-3 text-ink/80'}><dt>{name}</dt><dd className="whitespace-nowrap tabular-nums">{value}</dd></div>;
  return <dl className="space-y-1.5 rounded-field bg-deck-open p-3 text-sm" data-testid="commission-total">
    {row('Pour l’Artisan', formatMillimes(amountMillimes))}{row(`Commission D.A.O. (${percentText(commission!.inForce!.rateBps!)})`, amount(parts.net))}{row(`TVA ${percentText(commission!.inForce!.vatBps)} sur la commission`, amount(parts.vat))}
    <div className="border-t border-deck-line">{row('Total à payer', amount(BigInt(amountMillimes) + parts.total), true)}</div></dl>;
}
export function CommissionTransfer({ amountMillimes, commission }: { amountMillimes: string; commission: Commission | null }) {
  const parts = commissionOn(amountMillimes, commission?.inForce ?? null);
  if (!parts || !commission?.account) return null;
  return <div data-testid="commission-transfer"><p className="text-sm font-bold text-ink">Virement 2 : D.A.O., {amount(parts.total)}</p>
    <dl className="mt-1 divide-y divide-deck-line border-y border-deck-line text-sm"><CopyLine name="Montant" value={amount(parts.total)} copy={plain(parts.total)} /><DaoLines account={commission.account} /></dl></div>;
}
