'use client';

// #880 — Demandes de paiement d'un lot : l'Artisan demande avec son RIB, le Client vire depuis sa banque puis déclare.
// D.A.O. n'encaisse et ne transfère aucun argent ; une demande n'est ni une facture ni une dette.
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AlertTriangle, Check, CheckCircle2, CreditCard, ExternalLink, Send } from 'lucide-react';
import { cn } from '../../lib/utils';
import { formatMillimes } from '../../lib/money';
import { tndToMillimes } from '../../lib/bid-sub-lots';
import { StatusBadge, ToolButton } from '../ui';
import { day, field, label, Primary, ReasonForm, type Run } from './parts';
import { CopyLine } from './CopyLine';
import { CommissionTotal, CommissionTransfer } from '../commission/ClientCommission';
import { commissionOn, type Commission } from '../../lib/commission';
import { askable } from './PaymentPlan';
import { awaitsCheck, cleanRib, heldOpen, requestState, showRib, validRib, type Installment, type PaymentLot, type PaymentRequest } from './model';

const running = (request: PaymentRequest) => ['open', 'partial', 'paying'].includes(request.state);

export default function PaymentRequests({ lot, projectId, asking, onAsking, busy, run, onPay, commission }: { commission: Commission | null; lot: PaymentLot; projectId: string; asking: number | null; onAsking: (no: number | null) => void; busy: boolean; run: Run; onPay: (request: PaymentRequest) => void }) {
  const requests = lot.requests ?? [];
  if (!requests.length && !lot.canRequest) return null;
  const closed = requests.filter(r => !running(r));
  const canAsk = Boolean(lot.canRequest) && BigInt(lot.requestableMillimes ?? '0') > BigInt(0);
  return <section aria-label="Demandes de paiement" className="space-y-3" data-testid="payment-requests">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0"><h3 className="text-sm font-bold text-ink">Demandes de paiement</h3>
        {!lot.held?.deposits.some(heldOpen) && <p className="mt-0.5 text-xs text-ink/65">{lot.viewerRole === 'client' ? 'Le virement se fait depuis votre banque, directement sur le compte de l’Artisan.' : 'Le Client paie directement sur votre compte. D.A.O. ne touche pas à l’argent.'}</p>}</div>
      {canAsk && asking === null && <Primary type="button" disabled={busy} onClick={() => onAsking(0)}><Send size={16} aria-hidden="true" />Demander un paiement</Primary>}
    </div>
    {asking !== null && canAsk && <RequestForm key={asking} lot={lot} projectId={projectId} installmentNo={asking} busy={busy} onCancel={() => onAsking(null)}
      onSubmit={async body => { if (await run(body, lot.plan?.settlementMode === 'checked' && body.kind !== 'advance' ? 'Demande envoyée au Client et à D.A.O., qui contrôle l’étape.' : 'Demande envoyée au Client. Vous serez prévenu quand il aura déclaré son paiement.')) onAsking(null); }} />}
    {requests.filter(running).map(request => <RequestCard key={request.id} request={request} projectId={projectId} validation={lot.validation} viewer={lot.viewerRole} busy={busy} run={run} onPay={onPay} commission={lot.viewerRole === 'client' ? commission : null} />)}
    {closed.length > 0 && <details className="text-sm"><summary className="inline-flex min-h-10 cursor-pointer items-center font-semibold text-teal">Demandes terminées ({closed.length})</summary>
      <ul className="divide-y divide-deck-line">{closed.map(r => { const end = r.history.find(e => e.event !== 'requested');
        return <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5"><span className="min-w-0 text-ink"><strong>{r.label}</strong> <span className="text-ink/65">· {day(r.requestedAt)} · {r.reference}</span>{end?.reason && <span className="block break-words text-ink/70">Motif : {end.reason}</span>}</span>
          <span className="flex items-center gap-3 tabular-nums text-ink">{formatMillimes(r.amountMillimes)}<StatusBadge vivid tone={requestState[r.state].tone}>{requestState[r.state].label}</StatusBadge></span></li>; })}</ul></details>}
  </section>;
}

/** Où en est l'étape : terminée, vérifiée, payée, confirmée. */
function StepLine({ request }: { request: PaymentRequest }) {
  const check = request.check!; const paid = request.state === 'paying';
  const steps: Array<[string, 'done' | 'now' | 'next' | 'fix']> = [['Étape terminée', check.state === 'to_fix' ? 'fix' : 'done'],
    ['Vérifiée par D.A.O.', check.state === 'verified' ? 'done' : check.state === 'pending' ? 'now' : 'next'],
    ['Payée par le Client', paid ? 'done' : check.state === 'verified' ? 'now' : 'next'], ['Reçue par l’Artisan', paid ? 'now' : 'next']];
  const color = { done: 'border-deck-green text-ink', now: 'border-vif font-bold text-ink', next: 'border-deck-line text-ink/55', fix: 'border-red-600 font-bold text-red-700' };
  return <ol aria-label="Avancement du paiement" className="grid grid-cols-4 gap-1.5 text-xs sm:gap-2 sm:text-sm">{steps.map(([name, state]) => <li key={name} aria-current={state === 'now' ? 'step' : undefined} className={cn('border-t-4 pt-1.5 leading-tight', color[state])}>{state === 'done' && <Check size={14} aria-label="Fait :" className="mr-1 inline text-deck-green" />}{name}</li>)}</ol>;
}

function RequestCard({ request, projectId, validation, viewer, busy, run, onPay, commission }: { commission: Commission | null; request: PaymentRequest; projectId: string; validation: PaymentLot['validation']; viewer: PaymentLot['viewerRole']; busy: boolean; run: Run; onPay: (request: PaymentRequest) => void }) {
  const [asking, setAsking] = useState<'request_refuse' | 'request_withdraw' | null>(null);
  const status = requestState[request.state];
  const partial = request.state === 'partial';
  const check = request.check; const waiting = awaitsCheck(request); const fix = check?.state === 'to_fix' && waiting;
  const [early, setEarly] = useState(false);
  const fee = request.canPay ? commissionOn(request.remainingMillimes, commission) : null;
  /** Flouci partage lui-même le paiement : l'Artisan reçoit sa part, D.A.O. la sienne. */
  const split = fee && request.paymentLink?.includes('flouci');
  return <article className="space-y-3 rounded-field border border-deck-line border-l-4 border-l-vif p-3.5" data-testid="payment-request" aria-label={`Demande de paiement : ${request.label}`}>
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2"><div className="min-w-0"><p className="text-xl font-bold tabular-nums text-ink">{formatMillimes(partial ? request.remainingMillimes : request.amountMillimes)}</p>
      <p className="break-words text-sm text-ink/75">{request.label}{request.installmentNo ? ` · échéance ${request.installmentNo}` : ''} · demandé le {day(request.requestedAt)}</p>
      {partial && <p className="text-sm text-ink/75">Reste à payer sur {formatMillimes(request.amountMillimes)}.</p>}</div>
      <StatusBadge vivid tone={waiting ? fix ? 'problem' : 'waiting' : status.tone}>{waiting ? fix ? 'À corriger' : 'Vérification en cours' : viewer === 'contractor' && request.state === 'open' ? 'Envoyée au Client' : status.label}</StatusBadge></div>
    {check && <StepLine request={request} />}
    {check && <p className="text-sm text-ink/75" data-testid="step-check">{check.state === 'pending' ? viewer !== 'contractor' ? check.late ? 'D.A.O. n’a pas encore répondu. Vous pouvez payer sans attendre son avis.' : 'D.A.O. contrôle cette étape. Attendez son avis avant de payer.' : <>D.A.O. contrôle votre étape à partir des photos du carnet et des contrôles du lot. <Link href={`/app/carnet/${projectId}`} className="font-semibold text-teal hover:underline">Ajouter des photos</Link></>
      : check.state === 'verified' ? <><strong className="text-ink">Étape vérifiée par l’équipe D.A.O. le {day(check.at)}.</strong> {check.note}</> : <><strong className="text-ink">À corriger, selon l’équipe D.A.O. :</strong> {check.note}</>}</p>}
    {!check && validation && request.state !== 'paying' && <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink/75" data-testid="lot-validation">
      <StatusBadge tone={validation.validated ? 'success' : 'waiting'}>{validation.validated ? 'Lot validé' : 'Lot pas encore validé'}</StatusBadge>
      {validation.validated ? 'Contrôle terminé, aucune réserve ouverte.' : validation.openReserves > 0 ? `${validation.openReserves} réserve${validation.openReserves > 1 ? 's' : ''} ouverte${validation.openReserves > 1 ? 's' : ''}.` : request.kind === 'advance' ? 'Normal pour une avance.' : 'Contrôle du lot non terminé.'}</p>}
    {(!waiting || early) && request.canPay && request.accountChanged && <p role="alert" className="flex items-start gap-2 rounded-field border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"><AlertTriangle size={17} aria-hidden="true" className="mt-0.5 flex-none" /><span>Ce RIB est différent de la demande précédente. Appelez l’Artisan pour le vérifier avant de virer.</span></p>}
    {(!waiting || early) && fee && <CommissionTotal amountMillimes={request.remainingMillimes} commission={commission} />}
    {(!waiting || early) && fee && !split && request.account?.rib && <p className="text-sm font-bold text-ink">Virement 1 : l’Artisan, {formatMillimes(request.remainingMillimes)}</p>}
    {(!waiting || early) && !split && request.account?.rib && viewer === 'client' && request.state !== 'paying' && <dl className="divide-y divide-deck-line border-y border-deck-line text-sm">
      <CopyLine name="Titulaire du compte" value={request.account.holder} copy={request.account.holder} />
      <CopyLine name="RIB" value={showRib(request.account.rib)} copy={request.account.rib} />
      <CopyLine name="Référence à écrire dans le virement" value={request.reference} copy={request.reference} />
    </dl>}
    {(!waiting || early) && fee && !split && <CommissionTransfer amountMillimes={request.remainingMillimes} commission={commission} />}
    {(!waiting || early) && split && <p className="text-sm text-ink/75">Un seul paiement : Flouci envoie sa part à l’Artisan et la commission à D.A.O.</p>}
    {(!waiting || early) && request.paymentLink && viewer === 'client' && request.canPay && <p className="text-sm"><a href={request.paymentLink} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal hover:underline"><CreditCard size={17} aria-hidden="true" />Payer par carte sur {linkName(request.paymentLink)}<ExternalLink size={14} aria-hidden="true" /></a></p>}
    {request.account && viewer === 'contractor' && <p className="text-sm text-ink/75">Compte de {request.account.holder}, RIB se terminant par {request.account.ribEnd}. Référence du virement : <strong className="text-ink">{request.reference}</strong></p>}
    {request.state === 'paying' && <p className="text-sm text-ink/75">{viewer === 'contractor' ? `${formatMillimes(request.pendingMillimes)} déclaré par le Client. Vérifiez votre compte, puis répondez dans la liste des versements.` : `${formatMillimes(request.pendingMillimes)} déclaré. L’Artisan vérifie son compte puis confirme.`}</p>}
    {asking ? <ReasonForm title={asking === 'request_refuse' ? 'Pourquoi refusez-vous cette demande ?' : 'Pourquoi retirez-vous cette demande ?'} submit={asking === 'request_refuse' ? 'Refuser la demande' : 'Retirer la demande'} busy={busy} onCancel={() => setAsking(null)}
      onSubmit={async reason => { if (await run({ action: asking, requestId: request.id, reason }, asking === 'request_refuse' ? 'Demande refusée. L’Artisan voit votre motif.' : 'Demande retirée. Elle reste dans l’historique.')) setAsking(null); }} />
      : (request.canPay || request.canRefuse || request.canWithdraw) && <div className="flex flex-wrap gap-2">
        {request.canPay && waiting && !early && <ToolButton disabled={busy} onClick={() => setEarly(true)}>Payer sans attendre</ToolButton>}
        {request.canPay && (!waiting || early) && <Primary type="button" disabled={busy} onClick={() => onPay(request)}><CheckCircle2 size={16} aria-hidden="true" />{request.paymentLink ? 'J’ai payé' : fee ? 'J’ai fait les deux virements' : 'J’ai fait le virement'}</Primary>}
        {fix && request.canWithdraw && <Primary type="button" disabled={busy} onClick={() => void run({ action: 'check_resubmit', requestId: request.id }, 'Étape renvoyée à D.A.O. pour vérification.')}><Send size={16} aria-hidden="true" />J’ai corrigé, revérifier</Primary>}
        {request.canRefuse && <ToolButton disabled={busy} onClick={() => setAsking('request_refuse')}>Refuser</ToolButton>}
        {request.canWithdraw && <ToolButton disabled={busy} onClick={() => setAsking('request_withdraw')}>Retirer la demande</ToolButton>}
      </div>}
  </article>;
}

const linkName = (link: string) => link.includes('flouci') ? 'Flouci' : 'Konnect';
/** Même règle que la base : une adresse Konnect ou Flouci, rien d'autre. */
const PAYMENT_LINK = /^https:\/\/([a-z0-9-]+\.)*(konnect\.network|flouci\.com)\/[A-Za-z0-9/?&=_.%~+#-]*$/;
const rest = (line: Installment) => BigInt(line.amountMillimes ?? '0') - BigInt(line.requestedMillimes ?? '0');
const amountText = (millimes: bigint) => String(Number(millimes) / 1000).replace('.', ',');

function RequestForm({ lot, projectId, installmentNo, busy, onSubmit, onCancel }: { lot: PaymentLot; projectId: string; installmentNo: number; busy: boolean; onSubmit: (body: Record<string, unknown>) => Promise<void>; onCancel: () => void }) {
  const lines = (lot.installments ?? []).filter(i => askable(i, lot));
  const max = BigInt(lot.requestableMillimes ?? '0');
  const least = (line: Installment) => amountText(rest(line) < max ? rest(line) : max);
  const first = lines.find(i => i.no === installmentNo) ?? null;
  const [installment, setInstallment] = useState(first ? String(first.no) : '');
  const [subject, setSubject] = useState(first?.label ?? '');
  const [amount, setAmount] = useState(first ? least(first) : '');
  const [kind, setKind] = useState<PaymentRequest['kind']>(first?.kind ?? 'settlement');
  const card = lot.plan?.settlementMode === 'card';
  const [link, setLink] = useState('');
  const linkOk = card && PAYMENT_LINK.test(link.trim());
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (installmentNo) form.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, [installmentNo]);
  const [holder, setHolder] = useState(lot.lastAccount?.holder ?? '');
  const [rib, setRib] = useState(lot.lastAccount ? showRib(lot.lastAccount.rib) : '');
  const millimes = tndToMillimes(amount.replace(/\s/g, ''));
  const amountOk = millimes !== null && millimes > 0 && BigInt(millimes) <= max;
  const ribOk = validRib(rib);
  const noAccount = linkOk && !cleanRib(rib);
  const ready = subject.trim().length >= 3 && amountOk && (link.trim() === '' || linkOk) && (noAccount || (holder.trim().length >= 2 && ribOk));
  function choose(no: string) {
    setInstallment(no);
    const chosen = lines.find(i => String(i.no) === no);
    if (!chosen) return;
    if (chosen.label) setSubject(chosen.label);
    setAmount(least(chosen)); setKind(chosen.kind ?? 'settlement');
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || busy) return;
    void onSubmit({ action: 'request', awardItemId: lot.awardItemId, kind, label: subject.trim(), amountMillimes: String(millimes), ...(noAccount ? {} : { accountHolder: holder.trim(), rib: cleanRib(rib) }), ...(linkOk ? { paymentLink: link.trim() } : {}), ...(installment ? { installmentNo: Number(installment) } : {}) });
  }
  return <form ref={form} onSubmit={submit} className="space-y-3.5 rounded-field border border-deck-line border-l-4 border-l-vif p-3.5" aria-label="Demander un paiement" data-testid="payment-request-form">
    <p className="font-bold text-ink">Demander un paiement au Client</p>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {lines.length > 0 && <label className={cn(label, 'sm:col-span-2 lg:col-span-4')}>Échéance (facultatif)<select className={field} value={installment} disabled={busy} onChange={e => choose(e.target.value)}><option value="">Aucune</option>{lines.map(i => <option key={i.no} value={i.no}>{i.no}. {i.label ?? 'Échéance'}{i.amountMillimes ? ` · ${formatMillimes(i.amountMillimes)}` : ''}</option>)}</select></label>}
      <label className={cn(label, 'sm:col-span-2')}>Pour quels travaux ?<input className={field} required minLength={3} maxLength={200} value={subject} disabled={busy} onChange={e => setSubject(e.target.value)} placeholder="Fin de la pose du carrelage" /></label>
      <label className={label}>Montant demandé (TND)<input className={field} inputMode="decimal" required value={amount} disabled={busy} aria-invalid={amount !== '' && !amountOk} onChange={e => setAmount(e.target.value)} placeholder="4 000" /></label>
      <label className={label}>Nature<select className={field} value={kind} disabled={busy} onChange={e => setKind(e.target.value as PaymentRequest['kind'])}><option value="settlement">Règlement de travaux</option><option value="advance">Avance</option></select></label>
      {card && <label className={cn(label, 'sm:col-span-2 lg:col-span-4')}>Lien de paiement Konnect ou Flouci<input className={field} type="url" inputMode="url" autoComplete="off" maxLength={500} value={link} disabled={busy} aria-invalid={link !== '' && !linkOk} onChange={e => setLink(e.target.value)} placeholder="https://" /></label>}
      <label className={cn(label, 'sm:col-span-2')}>Titulaire du compte{linkOk ? ' (facultatif)' : ''}<input className={field} required={!noAccount} maxLength={120} autoComplete="name" value={holder} disabled={busy} onChange={e => setHolder(e.target.value)} /></label>
      <label className={cn(label, 'sm:col-span-2')}>RIB (20 chiffres){linkOk ? ', facultatif' : ''}<input className={cn(field, 'tabular-nums')} required={!linkOk} inputMode="numeric" autoComplete="off" maxLength={30} value={rib} disabled={busy} aria-invalid={rib !== '' && !ribOk} onChange={e => setRib(e.target.value)} /></label>
    </div>
    {amount !== '' && !amountOk && <p className="text-xs text-red-700">Montant à corriger : vous pouvez demander jusqu’à {formatMillimes(String(max))} sur ce lot.</p>}
    {cleanRib(rib).length >= 20 && !ribOk && <p className="text-xs text-red-700">RIB invalide : vérifiez les 20 chiffres sur votre relevé.</p>}
    {link !== '' && !linkOk && <p className="text-xs text-red-700">Collez un lien qui commence par https:// et vient de Konnect ou de Flouci.</p>}
    {lot.plan?.settlementMode === 'checked' && kind !== 'advance' && <p className="text-sm text-ink/75">D.A.O. contrôle cette étape avant le paiement. <Link href={`/app/carnet/${projectId}`} className="font-semibold text-teal hover:underline">Ajoutez vos photos dans le carnet</Link> : l’équipe D.A.O. verra celles de ce lot.</p>}
    <p className="text-xs text-ink/60">Votre RIB est visible seulement par le Client de ce lot, tant que la demande est en cours. Cette demande n’est pas une facture.</p>
    <div className="flex flex-wrap gap-2"><Primary type="submit" disabled={busy || !ready}>{busy ? 'Envoi…' : 'Envoyer la demande'}</Primary><ToolButton disabled={busy} onClick={onCancel}>Annuler</ToolButton></div>
  </form>;
}
