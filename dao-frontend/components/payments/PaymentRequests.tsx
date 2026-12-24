'use client';

// #880 — Demandes de paiement d'un lot : l'Artisan demande avec son RIB, le Client vire depuis sa banque puis déclare.
// D.A.O. n'encaisse et ne transfère aucun argent ; une demande n'est ni une facture ni une dette.
import { useState, type FormEvent } from 'react';
import { AlertTriangle, Check, CheckCircle2, Copy, Send } from 'lucide-react';
import { cn } from '../../lib/utils';
import { formatMillimes } from '../../lib/money';
import { tndToMillimes } from '../../lib/bid-sub-lots';
import { StatusBadge, ToolButton } from '../ui';
import { day, field, label, Primary, ReasonForm, type Run } from './parts';
import { cleanRib, requestState, showRib, validRib, type PaymentLot, type PaymentRequest } from './model';

const running = (request: PaymentRequest) => ['open', 'partial', 'paying'].includes(request.state);

export default function PaymentRequests({ lot, busy, run, onPay }: { lot: PaymentLot; busy: boolean; run: Run; onPay: (request: PaymentRequest) => void }) {
  const [asking, setAsking] = useState(false);
  const requests = lot.requests ?? [];
  if (!requests.length && !lot.canRequest) return null;
  const closed = requests.filter(r => !running(r));
  const canAsk = Boolean(lot.canRequest) && BigInt(lot.requestableMillimes ?? '0') > BigInt(0);
  return <section aria-label="Demandes de paiement" className="space-y-3" data-testid="payment-requests">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0"><h3 className="text-sm font-bold text-ink">Demandes de paiement</h3>
        <p className="mt-0.5 text-xs text-ink/65">{lot.viewerRole === 'client' ? 'Le virement se fait depuis votre banque, directement sur le compte de l’Artisan.' : 'Le Client paie directement sur votre compte. D.A.O. ne touche pas à l’argent.'}</p></div>
      {canAsk && !asking && <Primary type="button" disabled={busy} onClick={() => setAsking(true)}><Send size={16} aria-hidden="true" />Demander un paiement</Primary>}
    </div>
    {asking && canAsk && <RequestForm lot={lot} busy={busy} onCancel={() => setAsking(false)}
      onSubmit={async body => { if (await run(body, 'Demande envoyée au Client. Vous serez prévenu quand il aura déclaré son virement.')) setAsking(false); }} />}
    {requests.filter(running).map(request => <RequestCard key={request.id} request={request} validation={lot.validation} viewer={lot.viewerRole} busy={busy} run={run} onPay={onPay} />)}
    {closed.length > 0 && <details className="text-sm"><summary className="inline-flex min-h-10 cursor-pointer items-center font-semibold text-teal">Demandes terminées ({closed.length})</summary>
      <ul className="divide-y divide-deck-line">{closed.map(r => { const end = r.history.find(e => e.event !== 'requested');
        return <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5"><span className="min-w-0 text-ink"><strong>{r.label}</strong> <span className="text-ink/65">· {day(r.requestedAt)} · {r.reference}</span>{end?.reason && <span className="block break-words text-ink/70">Motif : {end.reason}</span>}</span>
          <span className="flex items-center gap-3 tabular-nums text-ink">{formatMillimes(r.amountMillimes)}<StatusBadge vivid tone={requestState[r.state].tone}>{requestState[r.state].label}</StatusBadge></span></li>; })}</ul></details>}
  </section>;
}

function CopyLine({ name, value, copy }: { name: string; value: string; copy: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  async function run() {
    try { await navigator.clipboard.writeText(copy); setState('done'); } catch { setState('failed'); }
    window.setTimeout(() => setState('idle'), 2500);
  }
  return <div className="flex items-center justify-between gap-3 py-1.5"><div className="min-w-0"><dt className="text-xs text-ink/60">{name}</dt><dd className="break-words font-semibold tabular-nums text-ink">{value}</dd></div>
    <button type="button" onClick={() => void run()} aria-label={`Copier : ${name}`} className="inline-flex min-h-10 shrink-0 items-center gap-1.5 text-sm font-semibold text-teal hover:underline">{state === 'done' ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}<span aria-live="polite">{state === 'done' ? 'Copié' : state === 'failed' ? 'Copie impossible' : 'Copier'}</span></button></div>;
}

function RequestCard({ request, validation, viewer, busy, run, onPay }: { request: PaymentRequest; validation: PaymentLot['validation']; viewer: PaymentLot['viewerRole']; busy: boolean; run: Run; onPay: (request: PaymentRequest) => void }) {
  const [asking, setAsking] = useState<'request_refuse' | 'request_withdraw' | null>(null);
  const status = requestState[request.state];
  const partial = request.state === 'partial';
  return <article className="space-y-3 rounded-field border border-deck-line border-l-4 border-l-vif p-3.5" data-testid="payment-request" aria-label={`Demande de paiement : ${request.label}`}>
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2"><div className="min-w-0"><p className="text-xl font-bold tabular-nums text-ink">{formatMillimes(partial ? request.remainingMillimes : request.amountMillimes)}</p>
      <p className="break-words text-sm text-ink/75">{request.label}{request.installmentNo ? ` · échéance ${request.installmentNo}` : ''} · demandé le {day(request.requestedAt)}</p>
      {partial && <p className="text-sm text-ink/75">Reste à payer sur {formatMillimes(request.amountMillimes)}.</p>}</div>
      <StatusBadge vivid tone={status.tone}>{viewer === 'contractor' && request.state === 'open' ? 'Envoyée au Client' : status.label}</StatusBadge></div>
    {validation && request.state !== 'paying' && <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink/75" data-testid="lot-validation">
      <StatusBadge tone={validation.validated ? 'success' : 'waiting'}>{validation.validated ? 'Lot validé' : 'Lot pas encore validé'}</StatusBadge>
      {validation.validated ? 'Contrôle terminé, aucune réserve ouverte.' : validation.openReserves > 0 ? `${validation.openReserves} réserve${validation.openReserves > 1 ? 's' : ''} ouverte${validation.openReserves > 1 ? 's' : ''}.` : request.kind === 'advance' ? 'Normal pour une avance.' : 'Contrôle du lot non terminé.'}</p>}
    {request.canPay && request.accountChanged && <p role="alert" className="flex items-start gap-2 rounded-field border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"><AlertTriangle size={17} aria-hidden="true" className="mt-0.5 flex-none" /><span>Ce RIB est différent de la demande précédente. Appelez l’Artisan pour le vérifier avant de virer.</span></p>}
    {request.account?.rib && viewer === 'client' && request.state !== 'paying' && <dl className="divide-y divide-deck-line border-y border-deck-line text-sm">
      <CopyLine name="Titulaire du compte" value={request.account.holder} copy={request.account.holder} />
      <CopyLine name="RIB" value={showRib(request.account.rib)} copy={request.account.rib} />
      <CopyLine name="Référence à écrire dans le virement" value={request.reference} copy={request.reference} />
    </dl>}
    {request.account && viewer === 'contractor' && <p className="text-sm text-ink/75">Compte de {request.account.holder}, RIB se terminant par {request.account.ribEnd}. Référence du virement : <strong className="text-ink">{request.reference}</strong></p>}
    {request.state === 'paying' && <p className="text-sm text-ink/75">{viewer === 'contractor' ? `${formatMillimes(request.pendingMillimes)} déclaré par le Client. Vérifiez votre compte, puis répondez dans la liste des versements.` : `${formatMillimes(request.pendingMillimes)} déclaré. L’Artisan vérifie son compte puis confirme.`}</p>}
    {asking ? <ReasonForm title={asking === 'request_refuse' ? 'Pourquoi refusez-vous cette demande ?' : 'Pourquoi retirez-vous cette demande ?'} submit={asking === 'request_refuse' ? 'Refuser la demande' : 'Retirer la demande'} busy={busy} onCancel={() => setAsking(null)}
      onSubmit={async reason => { if (await run({ action: asking, requestId: request.id, reason }, asking === 'request_refuse' ? 'Demande refusée. L’Artisan voit votre motif.' : 'Demande retirée. Elle reste dans l’historique.')) setAsking(null); }} />
      : (request.canPay || request.canRefuse || request.canWithdraw) && <div className="flex flex-wrap gap-2">
        {request.canPay && <Primary type="button" disabled={busy} onClick={() => onPay(request)}><CheckCircle2 size={16} aria-hidden="true" />J’ai fait le virement</Primary>}
        {request.canRefuse && <ToolButton disabled={busy} onClick={() => setAsking('request_refuse')}>Refuser</ToolButton>}
        {request.canWithdraw && <ToolButton disabled={busy} onClick={() => setAsking('request_withdraw')}>Retirer la demande</ToolButton>}
      </div>}
  </article>;
}

function RequestForm({ lot, busy, onSubmit, onCancel }: { lot: PaymentLot; busy: boolean; onSubmit: (body: Record<string, unknown>) => Promise<void>; onCancel: () => void }) {
  const authorized = (lot.installments ?? []).filter(i => i.status === 'authorized');
  const [installment, setInstallment] = useState('');
  const [subject, setSubject] = useState('');
  const [amount, setAmount] = useState('');
  const [kind, setKind] = useState<PaymentRequest['kind']>('settlement');
  const [holder, setHolder] = useState(lot.lastAccount?.holder ?? '');
  const [rib, setRib] = useState(lot.lastAccount ? showRib(lot.lastAccount.rib) : '');
  const millimes = tndToMillimes(amount.replace(/\s/g, ''));
  const max = BigInt(lot.requestableMillimes ?? '0');
  const amountOk = millimes !== null && millimes > 0 && BigInt(millimes) <= max;
  const ribOk = validRib(rib);
  const ready = subject.trim().length >= 3 && amountOk && holder.trim().length >= 2 && ribOk;
  function choose(no: string) {
    setInstallment(no);
    const chosen = authorized.find(i => String(i.no) === no);
    if (chosen?.label) setSubject(chosen.label);
    if (chosen?.amountMillimes) setAmount(String(Number(chosen.amountMillimes) / 1000).replace('.', ','));
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || busy) return;
    void onSubmit({ action: 'request', awardItemId: lot.awardItemId, kind, label: subject.trim(), amountMillimes: String(millimes), accountHolder: holder.trim(), rib: cleanRib(rib), ...(installment ? { installmentNo: Number(installment) } : {}) });
  }
  return <form onSubmit={submit} className="space-y-3.5 rounded-field border border-deck-line border-l-4 border-l-vif p-3.5" aria-label="Demander un paiement" data-testid="payment-request-form">
    <p className="font-bold text-ink">Demander un paiement au Client</p>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {authorized.length > 0 && <label className={cn(label, 'sm:col-span-2 lg:col-span-4')}>Échéance autorisée par le Client (facultatif)<select className={field} value={installment} disabled={busy} onChange={e => choose(e.target.value)}><option value="">Aucune</option>{authorized.map(i => <option key={i.no} value={i.no}>{i.no}. {i.label ?? 'Échéance'}{i.amountMillimes ? ` · ${formatMillimes(i.amountMillimes)}` : ''}</option>)}</select></label>}
      <label className={cn(label, 'sm:col-span-2')}>Pour quels travaux ?<input className={field} required minLength={3} maxLength={200} value={subject} disabled={busy} onChange={e => setSubject(e.target.value)} placeholder="Fin de la pose du carrelage" /></label>
      <label className={label}>Montant demandé (TND)<input className={field} inputMode="decimal" required value={amount} disabled={busy} aria-invalid={amount !== '' && !amountOk} onChange={e => setAmount(e.target.value)} placeholder="4 000" /></label>
      <label className={label}>Nature<select className={field} value={kind} disabled={busy} onChange={e => setKind(e.target.value as PaymentRequest['kind'])}><option value="settlement">Règlement de travaux</option><option value="advance">Avance</option></select></label>
      <label className={cn(label, 'sm:col-span-2')}>Titulaire du compte<input className={field} required maxLength={120} autoComplete="name" value={holder} disabled={busy} onChange={e => setHolder(e.target.value)} /></label>
      <label className={cn(label, 'sm:col-span-2')}>RIB (20 chiffres)<input className={cn(field, 'tabular-nums')} required inputMode="numeric" autoComplete="off" maxLength={30} value={rib} disabled={busy} aria-invalid={rib !== '' && !ribOk} onChange={e => setRib(e.target.value)} /></label>
    </div>
    {amount !== '' && !amountOk && <p className="text-xs text-red-700">Montant à corriger : vous pouvez demander jusqu’à {formatMillimes(String(max))} sur ce lot.</p>}
    {cleanRib(rib).length >= 20 && !ribOk && <p className="text-xs text-red-700">RIB invalide : vérifiez les 20 chiffres sur votre relevé.</p>}
    <p className="text-xs text-ink/60">Votre RIB est visible seulement par le Client de ce lot, tant que la demande est en cours. Cette demande n’est pas une facture.</p>
    <div className="flex flex-wrap gap-2"><Primary type="submit" disabled={busy || !ready}>{busy ? 'Envoi…' : 'Envoyer la demande'}</Primary><ToolButton disabled={busy} onClick={onCancel}>Annuler</ToolButton></div>
  </form>;
}
