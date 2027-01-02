'use client';

// #850 — Versements d'un lot attribué : le Client déclare, l'Artisan titulaire confirme ou conteste.
// Suivi déclaratif : aucun mouvement d'argent, aucune facture, dette ni somme exigible. Les droits, l'ordre des
// étapes et les montants viennent de la base ; cet écran n'affiche que les actions que la base autorise.
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, Clock3, Coins, Download, FileCheck2, Plus, Scale, Upload } from 'lucide-react';
import { cn } from '../../lib/utils';
import { formatMillimes } from '../../lib/money';
import { tndToMillimes } from '../../lib/bid-sub-lots';
import { projectApi } from '../../lib/collaboration';
import { Card, DataTable, SectionHeading, SidePanel, StatusBadge, ToolButton, type DataColumn } from '../ui';
import { lotIcon } from '../ui/lot-icon';
import SummaryTile, { summaryGrid } from '../project-tabs/SummaryTile';
import { PROJECT_FILE_ACCEPT, projectFileMime, signedDocumentUrl, uploadSignedProjectFile } from '../documents/dossier-model';
import { WorkItemsError, workItemKey, workItemsApi } from '../work-items/workItemsApi';
import { day, field, label, Primary, ReasonForm, type Run } from './parts';
import PaymentPlan, { type Agree } from './PaymentPlan';
import HeldPayments from './HeldPayments';
import PaymentRequests from './PaymentRequests';
import { balanceParts } from '../../../dao-backend/src/project-journey/balance';
import { excessText, lotExcess, overpaid, pendingCover } from './balance';
import { ClientCommission } from '../commission/ClientCommission';
import { COMMISSION_API, commissionOn, type Commission } from '../../lib/commission';
import { heldOpen, historyState, lotNeedsAnswer, partyName, paymentEvent, paymentKind, paymentMethod, paymentState, paymentTotals, type LotPayment, type PaymentLot, type PaymentRequest, type PaymentsSnapshot, type PlanOptions } from './model';

const API = '/api/projects/payments';
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis' }).format(new Date());
const tnd = (value: string | null) => value === null ? 'À préciser' : formatMillimes(value);
const signed = (value: string) => { const n = BigInt(value); return n === BigInt(0) ? '0 TND' : `${n < BigInt(0) ? '−' : '+'} ${formatMillimes(String(n < BigInt(0) ? -n : n))}`; };
const roleHelp: Record<PaymentLot['viewerRole'], string> = {
  client: 'Vous payez l’Artisan depuis votre banque, puis vous notez le paiement et joignez sa preuve. L’Artisan confirme ce qu’il a reçu.',
  contractor: 'Vous demandez un paiement avec votre RIB. Le Client vire l’argent depuis sa banque et le note. Vous confirmez ce que vous avez reçu.',
  observer: 'Vous consultez ce suivi. Seuls le Client et l’Artisan du lot notent, confirment ou contestent.',
};

export default function LotPayments({ projectId }: { projectId: string }) {
  const search = useSearchParams();
  const requestedLot = search.get('lot');
  const [snapshot, setSnapshot] = useState<PaymentsSnapshot | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'forbidden' | 'error'>('loading');
  const [selected, setSelected] = useState<string | null>(requestedLot);
  useEffect(() => { setSelected(requestedLot); }, [projectId, requestedLot]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const reload = useCallback(async () => {
    try { setSnapshot(await workItemsApi<PaymentsSnapshot>(`${API}?project_id=${encodeURIComponent(projectId)}`)); setState('ready'); }
    catch (e: any) { if (e instanceof WorkItemsError && (e.status === 403 || e.status === 401)) setState('forbidden'); else { setState('error'); setError(e?.message ?? 'Paiements indisponibles.'); } }
  }, [projectId]);
  useEffect(() => { void reload(); }, [reload]);
  const [commission, setCommission] = useState<Commission | null>(null);
  // Réservée au Client : un refus ou une panne laisse les versements utilisables, sans commission affichée.
  const loadCommission = useCallback(async () => { try { const c = await workItemsApi<Commission>(`${COMMISSION_API}?project_id=${encodeURIComponent(projectId)}`); setCommission(c?.role === 'client' ? c : null); } catch { setCommission(null); } }, [projectId]);
  useEffect(() => { void loadCommission(); }, [loadCommission]);

  const run: Run = async (body, done) => {
    setBusy(true); setError(''); setMessage('');
    try { setSnapshot(await workItemsApi<PaymentsSnapshot>(API, { idempotencyKey: workItemKey(`pay-${body.action}`), ...body })); setMessage(done); if (commission) await loadCommission(); return true; }
    catch (e: any) { setError(e?.message ?? 'Opération refusée.'); if (e instanceof WorkItemsError && e.status === 409) await reload(); return false; }
    finally { setBusy(false); }
  };

  async function actCommission(body: { action: 'accept'; termsId: string } | { action: 'declare'; amountMillimes: string }) {
    setBusy(true); setError(''); setMessage('');
    try { setCommission(await workItemsApi<Commission>(COMMISSION_API, { ...body, projectId, idempotencyKey: workItemKey(`commission-${body.action}`) })); setMessage(body.action === 'accept' ? 'Commission acceptée.' : 'Virement déclaré. D.A.O. vérifie son compte.'); }
    catch (e: any) { setError(e?.message ?? 'Opération refusée.'); await loadCommission(); }
    finally { setBusy(false); }
  }

  /** Les conditions ont leur propre service : on relit ensuite les versements, même après un refus partiel. */
  const agree: Agree = async (work, done) => {
    setBusy(true); setError(''); setMessage('');
    try { await work(); setMessage(done); return true; }
    catch (e: any) { setError(e?.message ?? 'Opération refusée.'); return false; }
    finally { await reload(); setBusy(false); }
  };

  const lots = snapshot?.lots ?? [];
  // An explicit URL selection is authoritative. If it is stale or outside this viewer's
  // authorized snapshot, wait for a deliberate row selection instead of opening another lot.
  const current = selected ? lots.find(lot => lot.awardItemId === selected) ?? null : lots.find(lotNeedsAnswer) ?? lots[0] ?? null;
  const totals = useMemo(() => paymentTotals(lots), [lots]);
  const parts = balanceParts(lots.filter(lot => lot.active).map(lot => lot.summary.balanceMillimes));
  const columns = useMemo<DataColumn<PaymentLot>[]>(() => [
    { id: 'lot', header: 'Lot', sortValue: l => l.title ?? '', cell: l => { const [Icon, color] = lotIcon(l.title ?? ''); return <span className="flex items-center gap-2.5"><Icon size={18} aria-hidden="true" className="flex-none" style={{ color }} /><span className="min-w-0"><span className="block font-semibold">{l.title ?? 'Lot attribué'}</span><span className="block text-xs font-normal text-ink/60">{l.contractorName}{l.active ? '' : ' · attribution terminée'}</span></span></span>; } },
    { id: 'engaged', header: 'Engagé', stackLabel: 'Engagé', align: 'right', sortValue: l => Number(l.summary.revisedMillimes), cell: l => formatMillimes(l.summary.revisedMillimes) },
    { id: 'confirmed', header: 'Payé et confirmé', stackLabel: 'Payé', align: 'right', sortValue: l => Number(l.summary.confirmedMillimes), cell: l => l.summary.paidMillimes === null && l.summary.confirmedCount === 0 ? 'À préciser' : formatMillimes(l.summary.confirmedMillimes) },
    { id: 'pending', header: 'À confirmer', stackLabel: 'À confirmer', align: 'right', sortValue: l => Number(l.summary.pendingMillimes), cell: l => l.summary.pendingCount ? formatMillimes(l.summary.pendingMillimes) : '—' },
    { id: 'balance', header: 'Reste à payer', stackLabel: 'Reste', align: 'right', sortValue: l => l.summary.balanceMillimes === null ? null : Number(l.summary.balanceMillimes), cell: l => { const excess = lotExcess(l.summary); return <strong>{excess ? <>0 TND<span className="block text-xs font-semibold">{excessText(excess)}</span></> : tnd(l.summary.balanceMillimes)}</strong>; } },
    { id: 'history', header: 'Historique', cell: l => <StatusBadge vivid tone={historyState[l.summary.history.state].tone}>{historyState[l.summary.history.state].label}</StatusBadge> },
  ], []);

  return <div className="space-y-4" data-testid="lot-payments">
    {state === 'loading' && <Card><p role="status" className="text-sm text-ink/60">Chargement des paiements…</p></Card>}
    {state === 'forbidden' && <Card><p className="text-sm text-ink/70">Les paiements sont réservés au Client, à l’Artisan titulaire du lot et au gestionnaire du chantier.</p></Card>}
    {state === 'error' && <Card className="space-y-3"><p role="alert" className="text-sm text-red-700">{error}</p><ToolButton onClick={() => { setError(''); setState('loading'); void reload(); }}>Réessayer</ToolButton></Card>}
    {state === 'ready' && snapshot && <>
      {selected && !current && <p role="alert" data-testid="payment-lot-unavailable" className="rounded-field border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">Ce lot n’est pas disponible. Choisissez un lot dans la liste pour continuer.</p>}
      {lots.length > 0 && <div className={summaryGrid} data-testid="payment-tiles">
        <SummaryTile icon={<Scale size={20} />} testId="payments-engaged" value={formatMillimes(totals.revisedMillimes)} label="Engagé" hint="Devis attribués et modifications acceptées" />
        <SummaryTile icon={<CheckCircle2 size={20} />} testId="payments-paid" value={totals.known || totals.confirmedMillimes !== '0' ? formatMillimes(totals.confirmedMillimes) : 'À préciser'} label={totals.known ? 'Payé et confirmé' : 'Payé et confirmé à ce jour'} mobileLabel="Payé" hint={totals.known ? 'Tous les versements sont déclarés' : `Versements tous déclarés : ${totals.complete}/${totals.lots} lot${totals.lots > 1 ? 's' : ''}`} />
        <SummaryTile icon={<Clock3 size={20} />} testId="payments-pending" value={formatMillimes(totals.pendingMillimes)} label="Noté, à confirmer" mobileLabel="À confirmer" hint={totals.disputedCount ? `${formatMillimes(totals.disputedMillimes)} contesté` : null} />
        <SummaryTile icon={<Coins size={20} />} testId="payments-balance" value={parts ? formatMillimes(parts.remainingMillimes) : 'À préciser'} label="Reste à payer" hint={parts ? overpaid(parts) ?? 'Engagé moins payé et confirmé' : 'Connu quand chaque historique est complet'} />
      </div>}
      {commission && <ClientCommission commission={commission} busy={busy} onAct={body => void actCommission(body)} />}
      <Card className="space-y-4 p-3.5 sm:p-6">
        <SectionHeading title="Paiements par lot" description={`${snapshot.lots.some(l => l.held) ? 'Suivi déclaratif, confirmé à la main.' : commission?.inForce ? 'Suivi déclaratif : l’argent des travaux va directement à l’Artisan.' : 'Suivi déclaratif : D.A.O. n’encaisse et ne transfère aucun argent.'} Le reste à payer n’est pas une somme exigible aujourd’hui.`} />
        {message && <p role="status" data-testid="payment-message" className="rounded-field border border-deck-line border-l-4 border-l-deck-green bg-transparent px-3.5 py-2.5 text-sm text-ink">{message}</p>}
        {error && <p role="alert" className="rounded-field border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">{error}</p>}
        <DataTable label="Paiements par lot" rows={lots} columns={columns} rowKey={l => l.awardItemId} deck onRowActivate={l => setSelected(l.awardItemId)}
          rowActionLabel={l => `Voir les paiements : ${l.title ?? 'lot attribué'}`} selectedKey={current?.awardItemId ?? null} empty="Aucun lot attribué : les paiements se suivent après l’attribution." />
      </Card>
      {current && <LotDetail key={current.awardItemId} lot={current} scroll={selected === current.awardItemId} projectId={projectId} options={snapshot.planOptions} commission={commission} onFee={amountMillimes => void actCommission({ action: 'declare', amountMillimes })} busy={busy} run={run} agree={agree} onError={setError} />}
    </>}
  </div>;
}

function LotDetail({ lot, scroll, projectId, options, busy, run, agree, onError, commission, onFee }: { commission: Commission | null; onFee: (amountMillimes: string) => void; lot: PaymentLot; scroll: boolean; projectId: string; options?: PlanOptions; busy: boolean; run: Run; agree: Agree; onError: (text: string) => void }) {
  const search = useSearchParams();
  const scopeQuery = new URLSearchParams({ section: 'perimetre', lot: lot.awardItemId });
  if (search.get('from') === 'dao') scopeQuery.set('from', 'dao');
  const scopeHref = `/app/native-execution/${projectId}?${scopeQuery.toString()}`;
  const [form, setForm] = useState<null | { correct: LotPayment | null; request?: PaymentRequest }>(null);
  /** Demande en préparation : `0` sans échéance, sinon le numéro de l'échéance choisie. */
  const [asking, setAsking] = useState<number | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const anchor = useRef<HTMLDivElement>(null);
  // Sur mobile, le détail est sous la liste : le lot choisi vient sous les yeux.
  useEffect(() => { if (scroll) anchor.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, [scroll]);
  const [rejecting, setRejecting] = useState(false);
  const s = lot.summary; const history = s.history;
  const excess = lotExcess(s); const cover = pendingCover(s);
  const [Icon, color] = lotIcon(lot.title ?? '');
  const open = lot.payments.find(p => p.id === openId) ?? null;
  const columns: DataColumn<LotPayment>[] = [
    { id: 'date', header: 'Date', sortValue: p => p.paidOn, cell: p => day(p.paidOn) },
    { id: 'kind', header: 'Nature', sortValue: p => paymentKind[p.kind], cell: p => <>{paymentKind[p.kind]}{p.installmentNo ? <span className="text-ink/60"> · échéance {p.installmentNo}</span> : null}</> },
    { id: 'method', header: 'Moyen', cell: p => paymentMethod[p.method] },
    { id: 'amount', header: 'Montant', align: 'right', sortValue: p => Number(p.amountMillimes), cell: p => <strong className={['withdrawn', 'replaced', 'cancelled'].includes(p.state) ? 'font-normal text-ink/55 line-through' : undefined}>{formatMillimes(p.amountMillimes)}</strong> },
    { id: 'state', header: 'État', cell: p => <span className="flex flex-wrap gap-1.5"><StatusBadge vivid tone={paymentState[p.state].tone}>{paymentState[p.state].label}</StatusBadge>{p.pendingCancel && <StatusBadge vivid tone="waiting">Annulation demandée</StatusBadge>}</span> },
    { id: 'proof', header: 'Justificatif', hideBelow: 'sm', cell: p => p.documents.length ? `${p.documents.length} joint${p.documents.length > 1 ? 's' : ''}` : 'Aucun' },
  ];
  const held = lot.held?.deposits.some(heldOpen);
  const line = (name: string, value: string, strong = false) => <div className="min-w-0"><dt className="text-xs text-ink/60">{name}</dt><dd className={cn('mt-0.5 tabular-nums text-ink', strong ? 'text-lg font-bold' : 'font-semibold')}>{value}</dd></div>;
  return <div ref={anchor} className="scroll-mt-20 pb-28 sm:pb-0"><Card className="space-y-4 p-3.5 sm:p-6" data-testid="payment-lot" aria-label={`Paiements du lot ${lot.title ?? 'attribué'}`}>
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-r-field border-l-4 border-vif bg-deck-open px-3 py-3">
      <h2 className="flex min-w-0 items-center gap-2.5 text-[15px] font-bold text-ink"><Icon size={18} aria-hidden="true" className="flex-none" style={{ color }} /><span className="min-w-0">{lot.title ?? 'Lot attribué'}<span className="block text-xs font-normal text-ink/65">{lot.contractorName}</span></span></h2>
      {lot.canDeclare && !held && !form && <Primary type="button" disabled={busy} onClick={() => setForm({ correct: null })}><Plus size={16} aria-hidden="true" />Noter un paiement</Primary>}
    </div>
    {!held && <p className="text-sm text-ink/70">{roleHelp[lot.viewerRole]}</p>}
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-field border border-deck-line p-3.5 text-sm sm:grid-cols-3 lg:grid-cols-5" data-testid="payment-reconciliation">
      {line('Devis attribué', formatMillimes(s.agreedMillimes))}
      {line('Modifications acceptées', s.acceptedChanges ? signed(s.netChangesMillimes) : 'Aucune')}
      {line('Engagé', formatMillimes(s.revisedMillimes))}
      {line('Payé et confirmé', s.paidMillimes === null && s.confirmedCount === 0 ? 'À préciser' : formatMillimes(s.confirmedMillimes))}
      {line('Reste à payer', excess ? '0 TND' : tnd(s.balanceMillimes), true)}
    </dl>
    {excess && <p role="status" data-testid="payment-excess" className="rounded-field border border-deck-line border-l-4 border-l-deck-amber p-3.5 text-sm font-semibold text-ink">{`${excessText(excess)}. Ouvrez un paiement ci-dessous pour le vérifier ou demander son annulation.`}</p>}
    {cover && <p role="status" data-testid="payment-pending-cover" className="rounded-field border border-deck-line border-l-4 border-l-deck-amber p-3.5 text-sm text-ink">{cover.excessMillimes === '0' ? 'Les versements en attente couvrent déjà ce reste. S’ils sont tous confirmés : reste 0 TND. Ne payez pas à nouveau avant leur confirmation.' : `Les versements en attente couvrent déjà ce reste. S’ils sont tous confirmés : reste 0 TND, et ${formatMillimes(cover.excessMillimes)} versés en plus. Ne payez pas à nouveau avant leur confirmation.`}</p>}
    <p className="text-sm text-ink/70" data-testid="payment-counts">{history.state === 'complete' && <span>Les deux parties ont déclaré tous les versements. </span>}<span>{`Confirmés : ${s.confirmedCount}. En attente : ${s.pendingCount}. Contestés : ${s.disputedCount}. Ceci n’est pas une quittance.`}</span></p>
    {(BigInt(s.advanceMillimes) > BigInt(0) || s.works.situations > 0 || s.disputedCount > 0) && <ul className="space-y-1 text-sm text-ink/75">
      {BigInt(s.advanceMillimes) > BigInt(0) && <li>Dont {formatMillimes(s.advanceMillimes)} d’avances et {formatMillimes(s.settlementMillimes)} de règlements.</li>}
      {s.disputedCount > 0 && <li>{formatMillimes(s.disputedMillimes)} contesté : non compté dans le payé.</li>}
      {s.works.situations > 0 && <li>Travaux validés techniquement : {s.works.valuedMillimes === null ? 'non chiffrables avec les postes du devis' : `environ ${formatMillimes(s.works.valuedMillimes)} aux prix du devis`}{s.works.unpricedLines ? ` (${s.works.unpricedLines} ligne${s.works.unpricedLines > 1 ? 's' : ''} sans prix)` : ''}. Repère indicatif, sans effet sur le payé ni sur le reste à payer.</li>}
    </ul>}

    <PaymentPlan lot={lot} options={options} busy={busy} agree={agree} onAsk={setAsking} />
    <HeldPayments lot={lot} projectId={projectId} busy={busy} run={run} />
    <PaymentRequests commission={commission} lot={lot} projectId={projectId} asking={asking} onAsking={setAsking} busy={busy} run={run} onPay={request => { setForm({ correct: null, request }); }} />

    {history.state !== 'complete' && <div className="space-y-2.5 rounded-field border border-deck-line border-l-4 border-l-deck-amber p-3.5 text-sm text-ink" data-testid="payment-history-state">
      {history.state === 'unknown'
        ? <p>{excess ? 'Le solde définitif sera confirmé' : 'Le payé et le reste à payer seront annoncés'} quand le Client et l’Artisan auront indiqué que tous les paiements de ce lot sont saisis.{history.reason ? ` Dernier refus : ${history.reason}` : ''}</p>
        : <p>{history.role === 'client' ? 'Le Client' : 'L’Artisan'} indique que tous les paiements de ce lot sont saisis. {lot.canAnswerHistory ? 'Est-ce exact ?' : `En attente de la réponse de ${partyName[history.role === 'client' ? 'contractor' : 'client']}.`}</p>}
      {lot.canStateHistory && <ToolButton disabled={busy} onClick={() => void run({ action: 'history_state', awardItemId: lot.awardItemId }, 'Indication envoyée à l’autre partie pour confirmation.')}>{lot.payments.length ? 'Tous les paiements sont saisis' : 'Aucun paiement à ce jour'}</ToolButton>}
      {lot.canAnswerHistory && !rejecting && <div className="flex flex-wrap gap-2">
        <Primary type="button" disabled={busy} onClick={() => void run({ action: 'history_confirm', awardItemId: lot.awardItemId }, 'Historique complet : le payé et le reste à payer de ce lot sont maintenant connus.')}>Oui, l’historique est complet</Primary>
        <ToolButton disabled={busy} onClick={() => setRejecting(true)}>Non, il manque un paiement</ToolButton></div>}
      {rejecting && lot.canAnswerHistory && <ReasonForm title="Que manque-t-il ?" submit="Envoyer" busy={busy} onCancel={() => setRejecting(false)}
        onSubmit={async reason => { if (await run({ action: 'history_reject', awardItemId: lot.awardItemId, reason }, 'Réponse envoyée à l’autre partie.')) setRejecting(false); }} />}
    </div>}

    {form && <PaymentForm key={form.correct?.id ?? form.request?.id ?? 'new'} request={form.request ?? null} lot={lot} projectId={projectId} correct={form.correct} busy={busy} onError={onError} onCancel={() => setForm(null)}
      onSubmit={async body => { if (await run(body, form.correct ? 'Correction envoyée : l’Artisan doit la confirmer. L’ancien paiement reste dans l’historique.' : 'Paiement noté. Il comptera dans le payé après la confirmation de l’Artisan.')) {
        // « J'ai fait les deux virements » : la part de D.A.O. est signalée avec celle de l'Artisan.
        const fee = form.request && !form.request.paymentLink ? commissionOn(String(body.amountMillimes), commission?.inForce ?? null) : null;
        setForm(null); if (fee && fee.total > BigInt(0)) onFee(String(fee.total)); } }} />}

    <DataTable label={`Paiements du lot ${lot.title ?? 'attribué'}`} rows={lot.payments} columns={columns} rowKey={p => p.id} deck onRowActivate={p => setOpenId(p.id)}
      rowActionLabel={p => `Ouvrir le paiement de ${formatMillimes(p.amountMillimes)} du ${day(p.paidOn)}`} empty="Aucun paiement noté sur ce lot." />

    {lot.viewerRole !== 'observer' && <nav aria-label="Pièces du lot" className="flex flex-wrap gap-x-5 gap-y-1 border-t border-deck-line pt-3 text-sm font-semibold">
      <Link href={`/app/awards/${lot.awardId}/conditions`} className="inline-flex min-h-10 scroll-mb-28 items-center text-teal hover:underline">Conditions et échéances</Link>
      <Link href={`/app/awards/${lot.awardId}/contrat`} className="inline-flex min-h-10 scroll-mb-28 items-center text-teal hover:underline">Contrat (facultatif)</Link>
      <a href={scopeHref} aria-label={`Modifications des travaux — ${lot.title ?? 'lot attribué'}`} className="inline-flex min-h-10 scroll-mb-28 items-center text-teal hover:underline">Modifications des travaux</a>
      <Link href={`/app/native-execution/${projectId}?section=documents`} className="inline-flex min-h-10 scroll-mb-28 items-center text-teal hover:underline">Documents</Link>
    </nav>}

    </Card>
    <PaymentPanel payment={open} lot={lot} projectId={projectId} busy={busy} run={run} onError={onError} onClose={() => setOpenId(null)} onCorrect={p => { setOpenId(null); setForm({ correct: p }); }} />
  </div>;
}

async function uploadEvidence(projectId: string, file: File) {
  const prepared = await projectApi<{ document: { id: string }; path: string; token: string }>('/api/documents/project', { project_id: projectId, original_name: file.name, mime_type: projectFileMime(file), size_bytes: file.size, share_scope: 'owner_only' });
  await uploadSignedProjectFile(prepared.path, prepared.token, file);
  return prepared.document.id;
}

function PaymentForm({ lot, projectId, correct, request, busy, onSubmit, onCancel, onError }: { lot: PaymentLot; projectId: string; correct: LotPayment | null; request: PaymentRequest | null; busy: boolean; onSubmit: (body: Record<string, unknown>) => Promise<void>; onCancel: () => void; onError: (text: string) => void }) {
  // Une seule échéance convenue : le versement la concerne, et c'est un règlement sauf si elle est une avance.
  const only = !correct && !request && lot.installments?.length === 1 ? lot.installments[0] : null;
  const [kind, setKind] = useState<LotPayment['kind']>(correct?.kind ?? request?.kind ?? (only && only.kind !== 'advance' ? 'settlement' : 'advance'));
  const [amount, setAmount] = useState(correct || request ? String(Number(correct?.amountMillimes ?? request!.remainingMillimes) / 1000).replace('.', ',') : '');
  const [paidOn, setPaidOn] = useState(correct?.paidOn ?? '');
  const [method, setMethod] = useState<LotPayment['method']>(correct?.method ?? (request?.paymentLink ? 'card' : 'transfer'));
  const [installment, setInstallment] = useState(correct?.installmentNo ? String(correct.installmentNo) : only ? String(only.no) : '');
  const [typedNote, setNote] = useState(correct?.note ?? null);
  // La note proposée suit le moyen choisi : un paiement en espèces n'est jamais nommé « Virement ».
  const note = typedNote ?? (request ? `${method === 'transfer' ? 'Virement' : 'Paiement'} ${request.reference}` : '');
  const [reason, setReason] = useState('');
  const form = useRef<HTMLFormElement>(null);
  // Ouvert depuis une demande : le formulaire vient sous les yeux.
  useEffect(() => { if (request) { form.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }); form.current?.querySelector('input')?.focus({ preventScroll: true }); } }, [request]);
  const [complete, setComplete] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [uploaded, setUploaded] = useState<{ file: File; id: string } | null>(null);
  const [sending, setSending] = useState(false);
  // « 2 100 » se saisit comme il s'affiche : les espaces de milliers sont acceptés.
  const millimes = tndToMillimes(amount.replace(/\s/g, ''));
  const amountOk = millimes !== null && millimes > 0;
  const ready = amountOk && Boolean(paidOn) && (!correct || reason.trim().length >= 5);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || busy || sending) return;
    setSending(true); onError('');
    try {
      // Un nouvel essai après un refus réutilise le fichier déjà déposé.
      let documentId = file && uploaded?.file === file ? uploaded.id : null;
      if (file && !documentId) { documentId = await uploadEvidence(projectId, file); setUploaded({ file, id: documentId }); }
      await onSubmit({ action: correct ? 'correct' : 'declare', ...(correct ? { paymentId: correct.id, reason: reason.trim() } : { awardItemId: lot.awardItemId }),
        kind, amountMillimes: String(millimes), paidOn, method, ...(note.trim() ? { note: note.trim() } : {}), ...(installment && !request ? { installmentNo: Number(installment) } : {}), ...(request ? { requestId: request.id } : {}),
        ...(documentId ? { documentIds: [documentId] } : {}), ...(complete && !correct ? { historyComplete: true } : {}) });
    } catch (e: any) { onError(e?.message ?? 'Le justificatif n’a pas pu être envoyé. Aucun paiement n’a été noté.'); }
    finally { setSending(false); }
  }
  const locked = busy || sending;
  return <form ref={form} onSubmit={submit} className="space-y-3.5 rounded-field border border-deck-line border-l-4 border-l-vif p-3.5" aria-label={correct ? 'Corriger le paiement' : 'Noter un paiement'} data-testid="payment-form">
    <p className="font-bold text-ink">{correct ? 'Corriger ce paiement' : request ? `J’ai payé la demande « ${request.label} »` : 'Noter un paiement déjà fait'}</p>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <label className={label}>Montant versé (TND)<input className={field} inputMode="decimal" required value={amount} disabled={locked} aria-invalid={amount !== '' && !amountOk} onChange={e => setAmount(e.target.value)} placeholder="2 100" /></label>
      <label className={label}>Date du paiement<input className={field} type="date" required max={today()} value={paidOn} disabled={locked} onChange={e => setPaidOn(e.target.value)} /></label>
      <label className={label}>Nature<select className={field} value={kind} disabled={locked} onChange={e => setKind(e.target.value as LotPayment['kind'])}><option value="advance">Avance</option><option value="settlement">Règlement de travaux</option></select></label>
      <label className={label}>Moyen<select className={field} value={method} disabled={locked} onChange={e => setMethod(e.target.value as LotPayment['method'])}>{Object.entries(paymentMethod).map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></label>
      {!request && (lot.installments?.length ?? 0) > 0 && <label className={cn(label, 'sm:col-span-2')}>Échéance concernée (facultatif)<select className={field} value={installment} disabled={locked} onChange={e => setInstallment(e.target.value)}><option value="">Aucune</option>{lot.installments!.map(i => <option key={i.no} value={i.no}>{i.no}. {i.label ?? 'Échéance'}{i.amountMillimes ? ` · ${formatMillimes(i.amountMillimes)}` : ''}</option>)}</select></label>}
      <label className={cn(label, 'sm:col-span-2')}>Note (facultative)<input className={field} maxLength={500} value={note} disabled={locked} onChange={e => setNote(e.target.value)} placeholder="Référence du virement, numéro du chèque…" /></label>
    </div>
    {amount !== '' && !amountOk && <p className="text-xs text-red-700">Montant invalide : positif, avec 3 décimales au maximum.</p>}
    <div><label className={cn(label, 'inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-field border border-deck-line px-3 text-sm focus-within:ring-4 focus-within:ring-teal/15')}><Upload size={16} aria-hidden="true" />{file ? file.name : 'Joindre un justificatif (facultatif)'}<input type="file" aria-label="Justificatif du paiement" className="sr-only" accept={PROJECT_FILE_ACCEPT} disabled={locked} onChange={e => setFile(e.target.files?.[0] ?? null)} /></label>
      <p className="mt-1 text-xs text-ink/60">Visible seulement par vous et l’Artisan de ce lot, après le contrôle du fichier.</p></div>
    {correct && <label className={label}>Motif de la correction<textarea className={cn(field, 'min-h-16')} maxLength={2000} required value={reason} disabled={locked} onChange={e => setReason(e.target.value)} /></label>}
    {!correct && lot.summary.history.state === 'unknown' && <label className="flex items-start gap-2.5 text-sm text-ink"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-vif" checked={complete} disabled={locked} onChange={e => setComplete(e.target.checked)} /><span>Avec celui-ci, tous les paiements de ce lot sont saisis.</span></label>}
    <div className="flex flex-wrap gap-2"><Primary type="submit" disabled={locked || !ready}>{locked ? 'Envoi…' : correct ? 'Envoyer la correction' : 'Noter'}</Primary><ToolButton disabled={locked} onClick={onCancel}>Annuler</ToolButton></div>
  </form>;
}

type Asking = 'dispute' | 'withdraw' | 'cancel_request' | 'cancel_refuse';
const asking: Record<Asking, { title: string; submit: string; done: string }> = {
  dispute: { title: 'Pourquoi contestez-vous ce paiement ?', submit: 'Contester', done: 'Paiement contesté : il n’est pas compté dans le payé.' },
  withdraw: { title: 'Pourquoi retirez-vous ce paiement ?', submit: 'Retirer', done: 'Paiement retiré. Il reste dans l’historique.' },
  cancel_request: { title: 'Pourquoi annuler ce paiement confirmé ?', submit: 'Demander l’annulation', done: 'Demande envoyée. Le paiement reste compté jusqu’à l’accord de l’autre partie.' },
  cancel_refuse: { title: 'Pourquoi refusez-vous l’annulation ?', submit: 'Refuser', done: 'Annulation refusée : le paiement reste confirmé.' },
};

function PaymentPanel({ payment, lot, projectId, busy, run, onError, onClose, onCorrect }: { payment: LotPayment | null; lot: PaymentLot; projectId: string; busy: boolean; run: Run; onError: (text: string) => void; onClose: () => void; onCorrect: (payment: LotPayment) => void }) {
  const [ask, setAsk] = useState<Asking | null>(null);
  const [complete, setComplete] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');
  const id = payment?.id;
  useEffect(() => { setAsk(null); setComplete(false); setProblem(''); }, [id]);
  const close = useCallback(() => onClose(), [onClose]);
  if (!payment) return null;
  const canCloseHistory = lot.summary.history.state === 'stated' && lot.canAnswerHistory;
  const act = async (body: Record<string, unknown>, done: string) => { if (await run({ paymentId: payment.id, ...body }, done)) onClose(); else setProblem('Opération refusée. Fermez ce panneau pour lire le détail.'); };
  async function attach(file: File) {
    setSending(true); setProblem('');
    try { await run({ action: 'attach', paymentId: payment!.id, documentIds: [await uploadEvidence(projectId, file)] }, 'Justificatif joint. L’Artisan y accède après le contrôle du fichier.'); }
    catch (e: any) { setProblem(e?.message ?? 'Le justificatif n’a pas pu être envoyé.'); }
    finally { setSending(false); }
  }
  async function download(documentId: string) {
    setProblem('');
    try { const url = await signedDocumentUrl(documentId); window.open(url, '_blank', 'noopener,noreferrer'); }
    catch (e: any) { setProblem(e?.message ?? 'Document indisponible.'); onError(''); }
  }
  const locked = busy || sending;
  return <SidePanel open onClose={close} label="Détail du paiement" title={<><p className="text-xl font-bold tabular-nums text-ink">{formatMillimes(payment.amountMillimes)}</p><p className="mt-0.5 text-sm text-ink/65">{paymentKind[payment.kind]} · {paymentMethod[payment.method]} · {day(payment.paidOn)}</p></>}>
    <div className="flex flex-wrap gap-2"><StatusBadge vivid tone={paymentState[payment.state].tone}>{paymentState[payment.state].label}</StatusBadge>{payment.pendingCancel && <StatusBadge vivid tone="waiting">Annulation demandée par {partyName[payment.pendingCancel.role]}</StatusBadge>}</div>
    {payment.note && <p className="whitespace-pre-wrap break-words text-sm text-ink">{payment.note}</p>}
    {payment.pendingCancel?.reason && <p className="text-sm text-ink/75">Motif de l’annulation : {payment.pendingCancel.reason}</p>}
    {problem && <p role="alert" className="text-sm text-red-700">{problem}</p>}
    {ask ? <ReasonForm key={ask} title={asking[ask].title} submit={asking[ask].submit} busy={locked} onCancel={() => setAsk(null)} onSubmit={reason => act({ action: ask, reason }, asking[ask].done)} />
      : <div className="space-y-3">
        {payment.canConfirm && canCloseHistory && <label className="flex items-start gap-2.5 text-sm text-ink"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-vif" checked={complete} disabled={locked} onChange={e => setComplete(e.target.checked)} /><span>Je confirme aussi que tous les paiements de ce lot sont saisis.</span></label>}
        <div className="flex flex-wrap gap-2">
          {payment.canConfirm && <Primary type="button" disabled={locked} onClick={() => void act({ action: 'confirm', ...(complete && canCloseHistory ? { historyComplete: true } : {}) }, 'Réception confirmée : le paiement compte dans le payé.')}><CheckCircle2 size={16} aria-hidden="true" />J’ai reçu ce montant</Primary>}
          {payment.canDispute && <ToolButton disabled={locked} onClick={() => setAsk('dispute')}>Contester</ToolButton>}
          {payment.canCorrect && <ToolButton disabled={locked} onClick={() => onCorrect(payment)}>Corriger</ToolButton>}
          {payment.canWithdraw && <ToolButton disabled={locked} onClick={() => setAsk('withdraw')}>Retirer</ToolButton>}
          {payment.canAnswerCancel && <><Primary type="button" disabled={locked} onClick={() => void act({ action: 'cancel_accept' }, 'Paiement annulé d’un commun accord. Il reste dans l’historique.')}>Accepter l’annulation</Primary><ToolButton disabled={locked} onClick={() => setAsk('cancel_refuse')}>Refuser l’annulation</ToolButton></>}
          {payment.canRequestCancel && <ToolButton disabled={locked} onClick={() => setAsk('cancel_request')}>Demander l’annulation</ToolButton>}
        </div>
      </div>}
    <section aria-label="Justificatifs" className="space-y-2"><h3 className="text-sm font-bold text-ink">Justificatifs</h3>
      {payment.documents.length === 0 ? <p className="text-sm text-ink/65">Aucun justificatif joint.</p> : <ul className="space-y-1.5 text-sm">{payment.documents.map(d => <li key={d.id} className="flex items-center justify-between gap-3 rounded-field border border-deck-line px-3 py-2"><span className="flex min-w-0 items-center gap-2"><FileCheck2 size={16} aria-hidden="true" className="flex-none text-teal" /><span className="truncate" title={d.name}>{d.name}</span></span>
        {d.status !== 'approved' ? <span className="shrink-0 text-xs text-ink/60">{d.status === 'rejected' ? 'Fichier refusé' : 'En cours de contrôle'}</span> : lot.viewerRole === 'observer' ? <span className="shrink-0 text-xs text-ink/60">Réservé aux parties</span>
          : <button type="button" onClick={() => void download(d.id)} className="inline-flex min-h-10 shrink-0 items-center gap-1.5 font-semibold text-teal hover:underline"><Download size={15} aria-hidden="true" />Ouvrir</button>}</li>)}</ul>}
      {payment.canAttach && <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-field border border-deck-line px-3 text-sm font-semibold text-ink focus-within:ring-4 focus-within:ring-teal/15"><Upload size={16} aria-hidden="true" />{sending ? 'Envoi…' : 'Joindre un justificatif'}<input type="file" className="sr-only" aria-label="Joindre un justificatif" accept={PROJECT_FILE_ACCEPT} disabled={locked} onChange={e => { const f = e.target.files?.[0]; if (f) void attach(f); e.currentTarget.value = ''; }} /></label>}
    </section>
    <section aria-label="Historique du paiement"><h3 className="text-sm font-bold text-ink">Historique</h3>
      <ol className="mt-2 space-y-2 border-l-2 border-deck-line pl-3 text-sm text-ink/75">{payment.history.map((e, i) => <li key={i}><span className="font-semibold text-ink">{paymentEvent[e.event] ?? e.event}</span> par {partyName[e.role]} le {day(e.at)}{e.reason && <span className="block break-words">{e.reason}</span>}</li>)}</ol>
    </section>
  </SidePanel>;
}
