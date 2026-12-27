'use client';
// Façon de payer un lot : quand (avance, étapes, mois, sous-lots) et comment (le virement direct toujours, le reste selon les Paramètres).
// Proposer, c'est écrire une version des conditions de l'attribution : l'autre partie accepte ou propose autre chose.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CalendarClock, ShieldCheck } from 'lucide-react';
import { tndToMillimes } from '../../lib/bid-sub-lots';
import { formatMillimes } from '../../lib/money';
import { INSTALLMENT_LABEL_MAX } from '../../lib/installment-suggestion';
import { advancePercent, planLines, planReady, toInstallments, type PlanEdit, type PlanRhythm } from '../../lib/payment-plan';
import { accept, cleanTerms, partyTo, paymentLabels, propose, readAgreement, settlementNames, type PaymentMode, type SettlementMode, type Snapshot } from '../../lib/precontract';
import { cn } from '../../lib/utils';
import { DataTable, StatusBadge, ToolButton, type DataColumn, type StatusTone } from '../ui';
import { heldState } from './HeldPayments';
import { day, field, label, Primary } from './parts';
import { awaitsCheck, partyName, type Installment, type PaymentLot, type PlanOptions } from './model';

export type Agree = (work: () => Promise<void>, done: string) => Promise<boolean>;
const rhythmText: Record<PlanRhythm, { name: string; help: string }> = {
  lot_end: { name: 'Par lot', help: 'En une fois, quand le lot est terminé.' },
  milestone: { name: 'Par étape', help: 'Une échéance à chaque étape terminée.' },
  monthly: { name: 'Chaque mois', help: 'Des mensualités, à date fixe.' },
  sub_lot: { name: 'Par sous-lot', help: 'Une échéance par sous-lot terminé.' },
  free: { name: 'Libre', help: 'Vos propres dates et montants.' },
};
const modeText: Record<SettlementMode, { name: string; help: string }> = {
  direct: { name: settlementNames.direct, help: 'Le Client paie l’Artisan depuis sa banque.' },
  checked: { name: settlementNames.checked, help: 'D.A.O. contrôle l’étape sur photos, puis le Client paie l’Artisan.' },
  card: { name: settlementNames.card, help: 'Le Client paie avec le lien de l’Artisan.' },
  held: { name: settlementNames.held, help: 'L’argent est gardé, puis versé à l’Artisan quand l’étape est vérifiée.' },
};
const withHolder = (holder?: string | null) => holder ? { ...modeText, held: { name: `Argent confié à ${holder}`, help: modeText.held.help } } : modeText;
const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
const modeName = (mode: PaymentMode) => mode === 'none' ? rhythmText.lot_end.name : Object.hasOwn(rhythmText, mode) ? rhythmText[mode as PlanRhythm].name : paymentLabels[mode];
const sum = (rows: Installment[]) => rows.reduce((total, row) => total + BigInt(row.amountMillimes ?? '0'), BigInt(0));
function summary(mode: PaymentMode, rows: Installment[]) {
  const percent = advancePercent(sum(rows), rows[0]);
  return percent ? `Avance ${percent} %, puis ${modeName(mode).toLowerCase()}` : modeName(mode);
}
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis' }).format(new Date());

function lineState(line: Installment, lot: PaymentLot): { label: string; tone: StatusTone } {
  const deposit = lot.held?.deposits.find(d => d.installmentNo === line.no);
  if (deposit) return heldState[deposit.state];
  const paid = BigInt(line.confirmedMillimes ?? '0');
  if (line.amountMillimes && paid >= BigInt(line.amountMillimes)) return { label: 'Payée', tone: 'success' };
  const request = lot.requests?.find(r => r.id === line.requestId);
  if (request?.state === 'paying') return { label: 'À confirmer', tone: 'waiting' };
  if (request) return request.check?.state === 'to_fix' ? { label: 'À corriger', tone: 'problem' } : awaitsCheck(request) ? { label: 'En vérification', tone: 'waiting' } : { label: 'À payer', tone: 'action' };
  if (line.requestId) return { label: 'Demandée', tone: 'waiting' };
  if (line.status === 'contested') return { label: 'Contestée', tone: 'problem' };
  return paid > BigInt(0) ? { label: 'Payée en partie', tone: 'waiting' } : { label: 'Prévue', tone: 'neutral' };
}
/** L'Artisan demande une échéance en un clic, sauf si elle est contestée, déjà demandée ou payée. */
export const askable = (line: Installment, lot: PaymentLot) => Boolean(lot.canRequest) && BigInt(lot.requestableMillimes ?? '0') > BigInt(0) && !line.requestId && line.status !== 'contested'
  && BigInt(line.amountMillimes ?? '0') > BigInt(line.requestedMillimes ?? '0') && BigInt(line.confirmedMillimes ?? '0') < BigInt(line.amountMillimes ?? '0');

function Choice<T extends string>({ title, name, options, value, text, onChange }: { title: string; name: string; options: T[]; value: T; text: Record<T, { name: string; help: string }>; onChange: (value: T) => void }) {
  return <fieldset><legend className="mb-2 font-bold text-ink">{title}</legend><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{options.map(option => <label key={option} className={cn('flex cursor-pointer items-start gap-2.5 rounded-field border p-3', value === option ? 'border-vif bg-deck-open' : 'border-deck-line')}>
    <input type="radio" name={name} className="mt-0.5 h-4 w-4 flex-none accent-vif" checked={value === option} onChange={() => onChange(option)} /><span className="min-w-0"><strong className="text-ink">{text[option].name}</strong><span className="block text-ink/70">{text[option].help}</span></span></label>)}</div></fieldset>;
}

function PlanForm({ lot, options, busy, agree, onClose }: { lot: PaymentLot; options: PlanOptions; busy: boolean; agree: Agree; onClose: () => void }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [failed, setFailed] = useState('');
  useEffect(() => { let live = true; readAgreement(lot.awardId).then(s => { if (live) setSnapshot(s); }, e => { if (live) setFailed(e?.message ?? 'Conditions indisponibles.'); }); return () => { live = false; }; }, [lot.awardId]);
  if (failed) return <div className="flex flex-wrap items-center gap-3"><p role="alert" className="text-red-700">{failed}</p><ToolButton onClick={onClose}>Fermer</ToolButton></div>;
  if (!snapshot?.reference) return <p role="status" className="text-ink/60">Chargement…</p>;
  return <PlanFields lot={lot} options={options} snapshot={snapshot} busy={busy} agree={agree} onClose={onClose} />;
}

function PlanFields({ lot, options, snapshot, busy, agree, onClose }: { lot: PaymentLot; options: PlanOptions; snapshot: Snapshot; busy: boolean; agree: Agree; onClose: () => void }) {
  const from = lot.plan!.proposal ?? lot.plan!, rows = lot.plan!.proposal?.installments ?? lot.installments ?? [];
  const total = BigInt(snapshot.reference!.total_millimes), items = snapshot.reference!.items;
  const subLots = items.flatMap(item => item.sub_lots);
  const rhythms = options.rhythms.filter(r => r !== 'sub_lot' || (subLots.length > 0 && subLots.length < options.maxInstallments));
  const [rhythm, setRhythm] = useState<PlanRhythm>(rhythms.find(r => r === from.paymentMode) ?? 'lot_end');
  const [mode, setMode] = useState<SettlementMode>(options.modes.includes(from.settlementMode) ? from.settlementMode : 'direct');
  const percents = [...new Set([0, 10, 20, 30, options.advanceMaxPercent])].filter(v => v <= options.advanceMaxPercent).sort((a, b) => a - b);
  const [advance, setAdvance] = useState(() => { const now = advancePercent(sum(rows), rows[0]); return percents.includes(now) ? now : 0; });
  const kept = rows.filter(row => row.kind !== 'advance');
  const most = options.maxInstallments - (advance ? 1 : 0);
  const [count, setCount] = useState(rhythm === 'lot_end' ? Math.min(3, most) : Math.max(1, Math.min(kept.length || 3, most)));
  const [start, setStart] = useState(today);
  // Repartir de l'échéancier convenu : ses intitulés, dates et montants restent, sauf changement de cadence.
  const [edits, setEdits] = useState<Record<number, PlanEdit>>(() => rhythm === 'milestone' || rhythm === 'free' || rhythm === 'sub_lot'
    ? Object.fromEntries(kept.map((row, i) => [i, { label: row.label ?? undefined, date: row.dueDate ?? undefined, amount: row.amountMillimes ? BigInt(row.amountMillimes) : undefined }])) : {});
  const [typed, setTyped] = useState<Record<number, string>>({});
  const n = Math.min(count, most);
  const lines = planLines({ total, advancePercent: advance, rhythm, count: n, start, subLots, edits });
  const editable = rhythm === 'milestone' || rhythm === 'free' || rhythm === 'sub_lot';
  const change = (i: number, patch: PlanEdit) => setEdits(all => ({ ...all, [i]: { ...all[i], ...patch } }));
  const reset = () => { setEdits(all => Object.fromEntries(Object.entries(all).map(([i, e]) => [i, { ...e, amount: undefined }]))); setTyped({}); };
  const other = lot.viewerRole === 'client' ? 'contractor' : 'client';
  const bad = Object.values(typed).some(text => tndToMillimes(text.replace(/\s/g, '')) === null);
  async function send() {
    // Les autres conditions (dates, modalités) sont reprises telles quelles ; seule la façon de payer change.
    const agreed = snapshot.versions.find(v => ['client', 'contractor'].every(role => snapshot.acceptances.some(a => a.version_id === v.id && a.party_role === role)));
    const base = (snapshot.agreement?.status === 'rejected' ? agreed : snapshot.current_version)?.terms ?? {};
    const terms = cleanTerms({ ...base, payment_mode: rhythm, settlement_mode: mode, installments: toInstallments(lines) });
    const sent = await agree(async () => {
      const made = await propose(lot.awardId, snapshot.agreement?.current_version_id ?? null, terms);
      await accept(made.agreement_id, made.version_id);
    }, `Proposition envoyée ${partyTo[other]}.`);
    if (sent) onClose();
  }
  return <form className="space-y-4" data-testid="payment-plan-form" aria-label="Façon de payer ce lot" onSubmit={e => { e.preventDefault(); if (!busy && !bad && planReady(lines)) void send(); }}>
    {items.length > 1 && <p className="text-ink/75">Cette façon de payer vaut pour les {items.length} lots attribués ensemble : {items.map(i => i.title).join(', ')}.</p>}
    <Choice title="Quand payer ?" name="plan-rhythm" options={rhythms} value={rhythm} text={rhythmText} onChange={r => { setRhythm(r); setEdits({}); setTyped({}); }} />
    <div className="grid gap-3 sm:grid-cols-3">
      {options.advanceMaxPercent > 0 && <label className={label}>Avance au départ (facultatif)<select className={field} value={advance} onChange={e => { setAdvance(Number(e.target.value)); reset(); }}>{percents.map(v => <option key={v} value={v}>{v ? `${v} %` : 'Sans avance'}</option>)}</select></label>}
      {rhythm !== 'lot_end' && rhythm !== 'sub_lot' && <label className={label}>{rhythm === 'monthly' ? 'Nombre de mois' : rhythm === 'milestone' ? 'Nombre d’étapes' : 'Nombre d’échéances'}<input type="number" min={1} max={most} className={field} value={n} onChange={e => { setCount(Math.min(most, Math.max(1, Math.trunc(Number(e.target.value)) || 1))); reset(); }} /></label>}
      {rhythm === 'monthly' && <label className={label}>Début<input type="date" className={field} value={start} onChange={e => e.target.value && setStart(e.target.value)} /></label>}
    </div>
    <div className="rounded-field border border-deck-line px-3.5 py-1" data-testid="plan-preview"><ul className="divide-y divide-deck-line">{lines.map((line, index) => {
      const i = index - (lines[0].kind ? 1 : 0), last = index === lines.length - 1;
      return <li key={index} className={cn('gap-x-4 gap-y-1.5 py-2', editable && i >= 0 ? 'grid grid-cols-2 items-center sm:grid-cols-[minmax(0,1fr)_10rem_9rem]' : 'flex justify-between')}>
        {editable && i >= 0 ? <>
          {rhythm === 'sub_lot' ? <strong className="col-span-2 text-ink sm:col-span-1">{line.label}</strong> : <input aria-label={`Intitulé de l’échéance ${i + 1}`} className={cn(field, 'col-span-2 mt-0 sm:col-span-1')} maxLength={INSTALLMENT_LABEL_MAX} value={edits[i]?.label ?? line.label} onChange={e => change(i, { label: e.target.value })} />}
          <input type="date" aria-label={`Date de l’échéance ${i + 1} (facultative)`} className={cn(field, 'mt-0')} value={line.due_date ?? ''} onChange={e => change(i, { date: e.target.value })} />
          {last ? <span className="text-right tabular-nums text-ink">{formatMillimes(String(line.amount))}</span>
            : <input inputMode="decimal" aria-label={`Montant de l’échéance ${i + 1} (TND)`} className={cn(field, 'mt-0 text-right tabular-nums')} value={typed[i] ?? String(Number(line.amount) / 1000).replace('.', ',')}
              onChange={e => { setTyped(all => ({ ...all, [i]: e.target.value })); const value = tndToMillimes(e.target.value.replace(/\s/g, '')); if (value !== null) change(i, { amount: BigInt(value) }); }} />}
        </> : <><span className="text-ink"><strong>{line.label}</strong>{line.due_date ? <span className="text-ink/65"> · {day(line.due_date)}</span> : null}</span><span className="tabular-nums text-ink">{formatMillimes(String(line.amount))}</span></>}
      </li>; })}</ul></div>
    {(bad || !planReady(lines)) && <p role="alert" className="text-xs text-red-700">Vérifiez les intitulés et les montants : la dernière échéance prend le reste et ne peut pas être vide.</p>}
    <Choice title="Comment payer ?" name="plan-mode" options={options.modes} value={mode} text={withHolder(options.holderName)} onChange={setMode} />
    <p className="text-xs text-ink/60">{lot.viewerRole === 'client' ? 'L’Artisan' : 'Le Client'} accepte ou propose autre chose. Ce qui est déjà payé ne change pas.</p>
    <div className="flex flex-wrap gap-2"><Primary type="submit" disabled={busy || bad || !planReady(lines)}>Proposer {partyTo[other]}</Primary><ToolButton disabled={busy} onClick={onClose}>Annuler</ToolButton></div>
  </form>;
}

export default function PaymentPlan({ lot, options, busy, agree, onAsk }: { lot: PaymentLot; options?: PlanOptions; busy: boolean; agree: Agree; onAsk: (no: number) => void }) {
  const [editing, setEditing] = useState(false);
  const plan = lot.plan, proposal = plan?.proposal ?? null;
  if (!plan) return null;
  const rows = lot.installments ?? [];
  const columns: DataColumn<Installment>[] = [
    { id: 'name', header: 'Échéance', cell: l => <span><strong>{l.label ?? 'Échéance'}</strong>{l.dueDate ? <span className="block text-xs text-ink/65">{day(l.dueDate)}</span> : null}</span> },
    { id: 'amount', header: 'Montant', align: 'right', cell: l => <strong>{l.amountMillimes ? formatMillimes(l.amountMillimes) : 'Non précisé'}</strong> },
    { id: 'state', header: 'État', cell: l => { if (askable(l, lot)) return <ToolButton disabled={busy} aria-label={`Demander : ${l.label ?? 'échéance'}`} onClick={() => onAsk(l.no)}>Demander</ToolButton>; const state = lineState(l, lot); return <StatusBadge vivid tone={state.tone}>{state.label}</StatusBadge>; } },
  ];
  const canEdit = plan.canPropose && Boolean(options) && !editing;
  return <section aria-label="Façon de payer" className="space-y-3.5 text-sm" data-testid="payment-plan">
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex min-w-0 flex-wrap gap-x-5 gap-y-1 text-ink"><span className="flex items-center gap-2"><CalendarClock size={17} aria-hidden="true" className="flex-none text-vif" /><strong>{summary(plan.paymentMode, rows)}</strong></span>
        <span className="flex items-center gap-2"><ShieldCheck size={17} aria-hidden="true" className="flex-none text-vif" /><strong>{withHolder(plan.holderName)[plan.settlementMode].name}</strong></span></div>
      {canEdit && !proposal && <ToolButton disabled={busy} onClick={() => setEditing(true)}>Modifier</ToolButton>}
    </div>
    {proposal && !editing && <div className="space-y-2.5 rounded-field border border-deck-line border-l-4 border-l-deck-amber p-3.5 text-ink" data-testid="plan-proposal">
      <p><strong>{proposal.mine ? 'Votre proposition' : `Proposition ${proposal.role === 'client' ? 'du Client' : 'de l’Artisan'}`} :</strong> {summary(proposal.paymentMode, proposal.installments).toLowerCase()}, {lowerFirst(withHolder(proposal.holderName)[proposal.settlementMode].name)}.</p>
      {proposal.installments.length > 0 && <ul className="divide-y divide-deck-line">{proposal.installments.map(l => <li key={l.no} className="flex justify-between gap-4 py-2"><span><strong>{l.label}</strong>{l.dueDate ? <span className="text-ink/65"> · {day(l.dueDate)}</span> : null}</span><span className="tabular-nums">{formatMillimes(l.amountMillimes ?? '0')}</span></li>)}</ul>}
      {proposal.accepted ? <p className="text-ink/75">En attente de la réponse de {partyName[lot.viewerRole === 'client' ? 'contractor' : 'client']}.</p>
        : proposal.otherChanges ? <p className="text-ink/75">Cette proposition change aussi d’autres conditions. <Link href={`/app/awards/${lot.awardId}/conditions`} className="font-semibold text-teal hover:underline">Lire et répondre</Link></p> : null}
      <div className="flex flex-wrap gap-2">
        {!proposal.accepted && !proposal.otherChanges && <Primary type="button" disabled={busy} onClick={() => void agree(async () => { await accept(proposal.agreementId, proposal.versionId); }, 'Façon de payer acceptée.')}>Accepter</Primary>}
        {canEdit && (proposal.accepted || !proposal.otherChanges) && <ToolButton disabled={busy} onClick={() => setEditing(true)}>{proposal.mine ? 'Modifier ma proposition' : 'Proposer autre chose'}</ToolButton>}
      </div>
    </div>}
    {editing && options ? <PlanForm lot={lot} options={options} busy={busy} agree={agree} onClose={() => setEditing(false)} />
      : rows.length > 0 && <DataTable label="Échéances du lot" rows={rows} columns={columns} rowKey={l => String(l.no)} deck />}
  </section>;
}
