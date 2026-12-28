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

export function ClientCommission({ commission, busy, onAct }: { commission: Commission; busy: boolean; onAct: (action: 'accept' | 'declare') => void }) {
  if (commission.mode === 'none') return null;
  const fixed = commission.mode === 'fixed' ? addVat(BigInt(commission.fixedMillimes ?? '0'), commission.vatBps) : null;
  if (commission.accepted && (!fixed || commission.payment === 'confirmed')) return null;
  const due = commission.accepted && commission.payment === 'due' && commission.account;
  return <Card className="space-y-3 border-l-4 border-l-vif p-3.5 sm:p-6" data-testid="client-commission">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold text-ink">Commission D.A.O.</h2>
      <StatusBadge vivid tone={commission.payment === 'declared' ? 'waiting' : 'action'}>{!commission.accepted ? 'Votre accord' : commission.payment === 'declared' ? 'Virement déclaré' : 'À payer'}</StatusBadge></div>
    {!commission.accepted && <><p className="text-sm text-ink">{fixed ? <><strong>{amount(fixed.total)}</strong>, TVA comprise, une seule fois à la signature du contrat.</> : <><strong>{percentText(commission.rateBps ?? 0)} HT</strong> en plus de chaque paiement à l’Artisan. Pour {formatMillimes('10000000')}, cela fait {amount(commissionOn('10000000', { ...commission, accepted: true })!.total)}, TVA comprise.</>}</p>
      <p className="text-sm text-ink/70">C’est le montant convenu avec D.A.O. pour ce chantier. Il ne changera pas sans votre accord.</p>
      <Primary type="button" disabled={busy} onClick={() => onAct('accept')}>Accepter la commission</Primary></>}
    {due && fixed && <><p className="text-xl font-bold tabular-nums text-ink">{amount(fixed.total)}</p><p className="text-sm text-ink/75">{amount(fixed.net)} et {amount(fixed.vat)} de TVA. D.A.O. signe le contrat après avoir reçu ce virement.</p>
      <dl className="divide-y divide-deck-line border-y border-deck-line text-sm"><DaoLines account={due} /></dl>
      <Primary type="button" disabled={busy} onClick={() => onAct('declare')}>J’ai fait le virement</Primary></>}
    {commission.accepted && commission.payment === 'declared' && <p className="text-sm text-ink/75">D.A.O. vérifie son compte, puis signe le contrat.</p>}
  </Card>;
}
function DaoLines({ account }: { account: NonNullable<Commission['account']> }) {
  return <><CopyLine name="Titulaire du compte" value={account.holder} copy={account.holder} /><CopyLine name="RIB" value={showRib(account.rib)} copy={account.rib} /><CopyLine name="Référence à écrire dans le virement" value={account.reference} copy={account.reference} /></>;
}
/** Ce que le Client paie au total pour une demande : la part de l'Artisan et celle de D.A.O. */
export function CommissionTotal({ amountMillimes, commission }: { amountMillimes: string; commission: Commission | null }) {
  const parts = commissionOn(amountMillimes, commission);
  if (!parts) return null;
  const row = (name: string, value: string, strong = false) => <div className={strong ? 'flex justify-between gap-3 pt-2 font-bold text-ink' : 'flex justify-between gap-3 text-ink/80'}><dt>{name}</dt><dd className="whitespace-nowrap tabular-nums">{value}</dd></div>;
  return <dl className="space-y-1.5 rounded-field bg-deck-open p-3 text-sm" data-testid="commission-total">
    {row('Pour l’Artisan', formatMillimes(amountMillimes))}{row(`Commission D.A.O. (${percentText(commission!.rateBps!)})`, amount(parts.net))}{row(`TVA ${percentText(commission!.vatBps)} sur la commission`, amount(parts.vat))}
    <div className="border-t border-deck-line">{row('Total à payer', amount(BigInt(amountMillimes) + parts.total), true)}</div></dl>;
}
export function CommissionTransfer({ amountMillimes, commission }: { amountMillimes: string; commission: Commission | null }) {
  const parts = commissionOn(amountMillimes, commission);
  if (!parts || !commission?.account) return null;
  return <div data-testid="commission-transfer"><p className="text-sm font-bold text-ink">Virement 2 : D.A.O., {amount(parts.total)}</p>
    <dl className="mt-1 divide-y divide-deck-line border-y border-deck-line text-sm"><CopyLine name="Montant" value={amount(parts.total)} copy={plain(parts.total)} /><DaoLines account={commission.account} /></dl></div>;
}
