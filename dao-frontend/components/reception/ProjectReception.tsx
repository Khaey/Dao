'use client';

import { primaryAction } from '../ui/primary-action';
// #911 — Réception des lots, garanties, solde final et clôture du chantier.
// Le Client choisit s'il demande un procès-verbal ; sans cette case, aucune étape n'est ajoutée. D.A.O. n'y est pas partie et
// aucun paiement n'est déclenché. L'écran n'affiche que les actions autorisées par la base.
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ClipboardCheck, Coins, Download, Flag, Plus, ShieldCheck, Trash2, TriangleAlert, Upload } from 'lucide-react';
import { cn } from '../../lib/utils';
import { formatMillimes } from '../../lib/money';
import { PROJECT_FILE_ACCEPT, projectFileMime, signedDocumentUrl, uploadSignedProjectFile } from '../documents/dossier-model';
import { balanceParts } from '../../../dao-backend/src/project-journey/balance';
import { overpaid } from '../payments/balance';
import { day, field, label, Primary, ReasonForm, type Run } from '../payments/parts';
import SummaryTile, { summaryGrid } from '../project-tabs/SummaryTile';
import { Card, DataTable, SectionHeading, StatusBadge, ToolButton, type DataColumn } from '../ui';
import { lotIcon } from '../ui/lot-icon';
import { WorkItemsError, workItemKey, workItemsApi } from '../work-items/workItemsApi';
import { downloadReceptionPdf, lotStatus, RECEPTION_API, receptionEvent, remainingItems, roleName, warrantyActive, type Reception, type ReceptionLot, type ReceptionSnapshot, type Rule } from './model';

type Guard = (work: () => Promise<void>) => Promise<boolean>;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis' }).format(new Date());
const note = 'rounded-field border border-deck-line border-l-4 bg-transparent px-3.5 py-2.5 text-sm text-ink';
const link = 'inline-flex min-h-10 items-center text-sm font-semibold text-teal hover:underline';
const check = 'mt-0.5 h-4 w-4 flex-none accent-vif';
const balance = (value: string | null) => value === null ? 'À préciser' : BigInt(value) < BigInt(0) ? `${formatMillimes(String(-BigInt(value)))} versés en plus` : formatMillimes(value);

export default function ProjectReception({ projectId }: { projectId: string }) {
  const [data, setData] = useState<ReceptionSnapshot | null>(null);
  const [failure, setFailure] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { setData(await workItemsApi<ReceptionSnapshot>(`${RECEPTION_API}?project_id=${encodeURIComponent(projectId)}`)); setFailure(''); }
    catch (e: any) { setFailure(e instanceof WorkItemsError && e.status === 403 ? 'La réception est réservée au Client, à l’Artisan titulaire du lot et au gestionnaire du chantier.' : e?.message ?? 'Réception indisponible.'); }
  }, [projectId]);
  useEffect(() => { void load(); }, [load]);

  const guard: Guard = async work => {
    setBusy(true); setError(''); setMessage('');
    try { await work(); return true; }
    catch (e: any) { setError(e?.message ?? 'Opération refusée.'); if (e instanceof WorkItemsError && e.status === 409) await load(); return false; }
    finally { setBusy(false); }
  };
  const run: Run = (body, done) => guard(async () => {
    setData(await workItemsApi<ReceptionSnapshot>(RECEPTION_API, { idempotencyKey: workItemKey('reception'), ...body }));
    setMessage(done);
  });

  const rule = data?.rule ?? 'none';
  const lots = data?.lots ?? [];
  const requested = rule !== 'none';
  const columns = useMemo<DataColumn<ReceptionLot>[]>(() => [
    { id: 'lot', header: 'Lot', sortValue: l => l.title ?? '', cell: l => { const [Icon, color] = lotIcon(l.title ?? ''); return <span className="flex items-center gap-2.5"><Icon size={18} aria-hidden="true" className="flex-none" style={{ color }} /><span className="min-w-0"><span className="block font-semibold">{l.title ?? 'Lot attribué'}</span><span className="block text-xs font-normal text-ink/60">{l.contractorName}{l.active ? '' : ' · attribution terminée'}</span></span></span>; } },
    { id: 'state', header: 'Réception', cell: l => { const s = lotStatus(l, rule); return <StatusBadge vivid tone={s.tone}>{s.label}</StatusBadge>; } },
    { id: 'reserves', header: 'Réserves à lever', stackLabel: 'Réserves', align: 'right', sortValue: l => l.openReserves.length, cell: l => l.reserveCount ? `${l.openReserves.length}/${l.reserveCount}` : '0' },
    { id: 'warranty', header: 'Garanties jusqu’au', stackLabel: 'Garanties', hideBelow: 'md', cell: l => { const ends = l.reception?.state === 'confirmed' ? l.reception.content.warranties.map(w => w.endsOn).sort().at(-1) : undefined; return ends ? day(ends) : '—'; } },
    { id: 'balance', header: 'Reste à payer', align: 'right', sortValue: l => l.money.balanceMillimes === null ? null : Number(l.money.balanceMillimes), cell: l => <strong>{balance(l.money.balanceMillimes)}</strong> },
  ], [rule]);

  if (!data) return <Card className="space-y-3">{failure ? <><p role="alert" className="text-sm text-red-700">{failure}</p><ToolButton onClick={() => { setFailure(''); void load(); }}>Réessayer</ToolButton></> : <p role="status" className="text-sm text-ink/60">Chargement de la réception…</p>}</Card>;

  const active = lots.filter(l => l.active);
  const current = lots.find(l => l.awardItemId === selected) ?? lots.find(l => l.reception?.canDispute) ?? lots.find(l => l.canPrepare) ?? lots.find(l => l.reception) ?? null;
  const showDetail = current && (requested || current.reception);
  const reserves = active.reduce((n, l) => n + l.openReserves.length, 0);
  const warranties = lots.flatMap(l => l.reception?.state === 'confirmed' ? l.reception.content.warranties : []).filter(w => warrantyActive(w, today())).length;
  const parts = balanceParts(active.map(l => l.money.balanceMillimes));

  return <div className="space-y-4" data-testid="project-reception">
    {active.length > 0 && <div className={summaryGrid}>
      {requested ? <SummaryTile icon={<ClipboardCheck size={20} />} testId="reception-done" value={`${active.filter(l => l.done).length}/${active.length}`} label="Lots réceptionnés" mobileLabel="Réceptionnés" />
        : <SummaryTile icon={<ClipboardCheck size={20} />} testId="reception-lots" value={String(active.length)} label={active.length > 1 ? 'Lots attribués' : 'Lot attribué'} mobileLabel="Lots" />}
      <SummaryTile icon={<TriangleAlert size={20} />} testId="reception-reserves" value={String(reserves)} label="Réserves à lever" mobileLabel="Réserves" />
      <SummaryTile icon={<ShieldCheck size={20} />} testId="reception-warranties" value={String(warranties)} label="Garanties en cours" mobileLabel="Garanties" />
      <SummaryTile icon={<Coins size={20} />} testId="reception-balance" value={parts ? formatMillimes(parts.remainingMillimes) : 'À préciser'} label="Reste à payer" hint={parts ? overpaid(parts) : 'Connu quand chaque historique est complet'} />
    </div>}
    {message && <p role="status" className={cn(note, 'border-l-deck-green')}>{message}</p>}
    {error && <p role="alert" className="rounded-field border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">{error}</p>}
    {data.closure.closed && <p role="status" className={cn(note, 'border-l-deck-green')} data-testid="project-closed"><strong>Chantier clôturé le {day(data.closure.at)}.</strong> Les réserves, les paiements et les garanties restent accessibles.</p>}

    <Card className="space-y-4 p-3.5 sm:p-6">
      <SectionHeading title="Réception par lot" description="Contrôlez les travaux, levez les réserves, puis vérifiez le reste à payer de chaque lot." />
      <RuleChoice rule={rule} canSet={data.closure.canSetRule} busy={busy} onChange={next => void run({ action: 'set_rule', projectId, rule: next }, next === 'none' ? 'Aucun procès-verbal n’est demandé sur ce chantier.' : next === 'signed' ? 'Un procès-verbal et son exemplaire signé sont demandés pour chaque lot.' : 'Un procès-verbal accepté par les deux parties est demandé pour chaque lot.')} />
      <DataTable label="Réception par lot" rows={lots} columns={columns} rowKey={l => l.awardItemId} deck selectedKey={showDetail ? current.awardItemId : null}
        onRowActivate={requested || lots.some(l => l.reception) ? l => setSelected(l.awardItemId) : undefined} rowActionLabel={l => `Voir la réception : ${l.title ?? 'lot attribué'}`} empty="Aucun lot attribué : la réception vient après l’attribution et les travaux." />
      <nav aria-label="Pièces de la réception" className="flex flex-wrap gap-x-5 border-t border-deck-line pt-2">
        <Link href={`/app/native-execution/${projectId}`} className={link}>Contrôles et réserves</Link>
        <Link href={`/app/native-execution/${projectId}?section=versements`} className={link}>Paiements</Link>
        <Link href={`/app/native-execution/${projectId}/reception`} className={link}>Bilan technique (PDF)</Link>
      </nav>
    </Card>
    {showDetail && <LotReception key={current.awardItemId} lot={current} rule={rule} projectId={projectId} scroll={selected === current.awardItemId} busy={busy} run={run} guard={guard} />}
    <Closure data={data} busy={busy} run={run} />
  </div>;
}

function RuleChoice({ rule, canSet, busy, onChange }: { rule: Rule; canSet: boolean; busy: boolean; onChange: (rule: Rule) => void }) {
  if (!canSet) return <p className="text-sm text-ink/75" data-testid="reception-rule">{rule === 'none' ? 'Le Client ne demande pas de procès-verbal sur ce chantier.' : rule === 'signed' ? 'Le Client demande un procès-verbal accepté par les deux parties, avec un exemplaire signé.' : 'Le Client demande un procès-verbal accepté par les deux parties.'}</p>;
  const line = 'flex items-start gap-2.5 text-sm text-ink';
  return <fieldset className="space-y-2.5 rounded-field border border-deck-line px-3.5 py-3" data-testid="reception-rule" disabled={busy}>
    <legend className="px-1 text-xs font-semibold text-ink/75">Votre choix pour ce chantier</legend>
    <label className={line}><input type="checkbox" className={check} checked={rule !== 'none'} onChange={e => onChange(e.target.checked ? 'agreement' : 'none')} /><span><strong>Procès-verbal obligatoire</strong><span className="block text-ink/65">Vous et l’Artisan acceptez la réception de chaque lot. Décoché : rien n’est demandé.</span></span></label>
    {rule !== 'none' && <label className={cn(line, 'ml-6')}><input type="checkbox" className={check} checked={rule === 'signed'} onChange={e => onChange(e.target.checked ? 'signed' : 'agreement')} /><span><strong>Exemplaire signé obligatoire</strong><span className="block text-ink/65">Le PDF est imprimé, signé, puis ajouté ici.</span></span></label>}
  </fieldset>;
}

function LotReception({ lot, rule, projectId, scroll, busy, run, guard }: { lot: ReceptionLot; rule: Rule; projectId: string; scroll: boolean; busy: boolean; run: Run; guard: Guard }) {
  const [editing, setEditing] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  // Sur mobile, le détail est sous la liste : le lot choisi vient sous les yeux.
  useEffect(() => { if (scroll) anchor.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, [scroll]);
  const r = lot.reception; const status = lotStatus(lot, rule);
  const [Icon, color] = lotIcon(lot.title ?? '');
  const form = lot.canPrepare || (editing && r?.canEdit);
  return <div ref={anchor} className="scroll-mt-20"><Card className="space-y-4 p-3.5 sm:p-6" data-testid="lot-reception">
    <div className="flex items-center justify-between gap-2.5 rounded-r-field border-l-4 border-vif bg-deck-open px-3 py-2.5">
      <h2 className="flex min-w-0 items-center gap-2.5 text-[15px] font-bold text-ink"><Icon size={18} aria-hidden="true" className="flex-none" style={{ color }} /><span className="min-w-0">{lot.title ?? 'Lot attribué'}<span className="block text-xs font-normal text-ink/65">{lot.contractorName}{r ? ` · ${r.reference}` : ''}</span></span></h2>
      <StatusBadge vivid tone={status.tone}>{status.label}</StatusBadge>
    </div>
    {form ? <PrepareForm key={r?.id ?? 'new'} lot={lot} busy={busy} onCancel={r ? () => setEditing(false) : undefined}
      onSubmit={async body => { if (await run({ action: 'prepare', awardItemId: lot.awardItemId, ...body }, `Procès-verbal envoyé. ${roleName[lot.viewerRole === 'client' ? 'contractor' : 'client']} doit maintenant l’accepter ou le contester.`)) setEditing(false); }} />
      : r ? <Report lot={lot} reception={r} rule={rule} projectId={projectId} busy={busy} run={run} guard={guard} onEdit={() => setEditing(true)} />
        : <p className="text-sm text-ink/70">Aucun procès-verbal n’est encore préparé pour ce lot.</p>}
    <p className="text-xs text-ink/60">Procès-verbal entre le Client et l’Artisan : D.A.O. fournit le modèle et garde l’historique, sans être partie ni certifier la réception. Aucun paiement n’est déclenché.</p>
  </Card></div>;
}

type Draft = { label: string; months: string };
function PrepareForm({ lot, busy, onSubmit, onCancel }: { lot: ReceptionLot; busy: boolean; onSubmit: (body: Record<string, unknown>) => Promise<void>; onCancel?: () => void }) {
  const before = lot.reception?.content;
  const [receivedOn, setReceivedOn] = useState(before?.receivedOn ?? today());
  const [warranties, setWarranties] = useState<Draft[]>(before?.warranties.map(w => ({ label: w.label, months: String(w.months) })) ?? []);
  const [notes, setNotes] = useState(before?.notes ?? '');
  const valid = (w: Draft) => w.label.trim().length >= 3 && /^\d{1,3}$/.test(w.months) && Number(w.months) >= 1 && Number(w.months) <= 240;
  const ready = Boolean(receivedOn) && receivedOn <= today() && warranties.every(valid);
  const change = (index: number, patch: Partial<Draft>) => setWarranties(list => list.map((w, i) => i === index ? { ...w, ...patch } : w));
  return <form className="space-y-4" aria-label="Préparer le procès-verbal" onSubmit={e => { e.preventDefault(); if (ready && !busy) void onSubmit({ receivedOn, ...(notes.trim() ? { notes: notes.trim() } : {}), ...(warranties.length ? { warranties: warranties.map(w => ({ label: w.label.trim(), months: Number(w.months) })) } : {}) }); }}>
    <div className="grid gap-4 md:grid-cols-[220px_minmax(0,1fr)]">
      <label className={label}>Date de réception<input className={field} type="date" required max={today()} value={receivedOn} disabled={busy} onChange={e => setReceivedOn(e.target.value)} /></label>
      <div className="text-sm text-ink"><p className="text-xs font-semibold text-ink/75">Réserves reprises dans le procès-verbal</p>
        {lot.openReserves.length ? <ul className="mt-1.5 list-disc space-y-0.5 pl-5">{lot.openReserves.map(r => <li key={r.id}>{r.title}{r.location ? <span className="text-ink/60"> · {r.location}</span> : null}</li>)}</ul>
          : <p className="mt-1.5 text-ink/75">Aucune réserve à lever : réception sans réserve.</p>}</div>
    </div>
    <div className="space-y-2">
      <p className="text-xs font-semibold text-ink/75">Garanties convenues (facultatif)</p>
      {warranties.map((w, index) => <div key={index} className="flex items-end gap-2">
        <label className={cn(label, 'min-w-0 flex-1')}>Travaux garantis<input className={field} maxLength={120} value={w.label} disabled={busy} placeholder="Étanchéité de la terrasse" onChange={e => change(index, { label: e.target.value })} /></label>
        <label className={cn(label, 'w-24 flex-none')}>Mois<input className={field} inputMode="numeric" maxLength={3} value={w.months} disabled={busy} placeholder="12" onChange={e => change(index, { months: e.target.value.replace(/\D/g, '') })} /></label>
        <button type="button" aria-label={`Retirer la garantie ${index + 1}`} disabled={busy} onClick={() => setWarranties(list => list.filter((_, i) => i !== index))} className="inline-flex h-11 w-11 flex-none items-center justify-center rounded-field border border-deck-line text-ink hover:bg-sand"><Trash2 size={16} aria-hidden="true" /></button>
      </div>)}
      {warranties.length < 5 && <ToolButton disabled={busy} onClick={() => setWarranties(list => [...list, { label: '', months: '' }])}><Plus size={16} aria-hidden="true" />Ajouter une garantie</ToolButton>}
      {warranties.length > 0 && <p className="text-xs text-ink/60">Écrivez la durée convenue entre vous. Elle est comptée depuis la date de réception.</p>}
    </div>
    <label className={label}>Remarques (facultatif)<textarea className={cn(field, 'min-h-20')} maxLength={4000} value={notes} disabled={busy} placeholder="Clés remises, notices, nettoyage…" onChange={e => setNotes(e.target.value)} /></label>
    <div className="flex flex-wrap gap-2"><Primary type="submit" disabled={busy || !ready}>{busy ? 'Envoi…' : 'Envoyer le procès-verbal'}</Primary>{onCancel && <ToolButton disabled={busy} onClick={onCancel}>Annuler</ToolButton>}</div>
  </form>;
}

function Report({ lot, reception: r, rule, projectId, busy, run, guard, onEdit }: { lot: ReceptionLot; reception: Reception; rule: Rule; projectId: string; busy: boolean; run: Run; guard: Guard; onEdit: () => void }) {
  const [asking, setAsking] = useState<'dispute' | 'withdraw' | null>(null);
  const now = today();
  const other = lot.viewerRole === 'client' ? 'L’Artisan' : 'Le Client';
  async function attach(file: File) {
    let documentId = '';
    const ok = await guard(async () => {
      const prepared = await workItemsApi<{ documentId: string; path: string; token: string }>(RECEPTION_API, { action: 'upload', receptionId: r.id, name: file.name, mime: projectFileMime(file), size: file.size });
      await uploadSignedProjectFile(prepared.path, prepared.token, file);
      documentId = prepared.documentId;
    });
    if (ok) await run({ action: 'attach', receptionId: r.id, documentId }, 'Exemplaire signé ajouté. L’autre partie peut l’ouvrir.');
  }
  const heading = 'text-[13px] font-bold text-ink';
  return <div className="space-y-4 text-sm text-ink">
    {r.state === 'disputed' && <p className={cn(note, 'border-l-red-600')}>Contesté : {r.events.find(e => e.event === 'disputed')?.reason}</p>}
    {r.outdated && <p className={cn(note, 'border-l-deck-amber')}>Une réserve a été ajoutée depuis la préparation. {r.canEdit ? 'Préparez une nouvelle version pour la reprendre.' : 'Contestez ce procès-verbal pour recevoir une version à jour.'}</p>}
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-field border border-deck-line p-3.5 sm:grid-cols-4">
      {[['Reçu le', day(r.content.receivedOn)], ['Réserves', r.reserves.length ? `${r.reserves.filter(x => x.lifted).length}/${r.reserves.length} levées` : 'Sans réserve'], ['Montant du lot', formatMillimes(lot.money.revisedMillimes)], ['Reste à payer aujourd’hui', balance(lot.money.balanceMillimes)]].map(([name, value]) =>
        <div key={name} className="min-w-0"><dt className="text-xs text-ink/60">{name}</dt><dd className="mt-0.5 font-bold tabular-nums">{value}</dd></div>)}
    </dl>
    <div className="grid gap-4 md:grid-cols-2">
      <div><h3 className={heading}>Réserves inscrites</h3>
        {r.reserves.length ? <ul className="mt-1 divide-y divide-deck-line">{r.reserves.map(x => <li key={x.id} className="flex items-center justify-between gap-3 py-2"><span className="min-w-0">{x.title}{x.location ? <span className="text-ink/60"> · {x.location}</span> : null}</span><StatusBadge vivid tone={x.lifted ? 'success' : 'waiting'}>{x.lifted ? 'Levée' : 'À lever'}</StatusBadge></li>)}</ul> : <p className="mt-1 text-ink/70">Aucune.</p>}
        {r.reservesSince > 0 && <p className="mt-1 text-ink/75">{r.reservesSince} point{r.reservesSince > 1 ? 's' : ''} signalé{r.reservesSince > 1 ? 's' : ''} depuis la réception.</p>}
        <Link href={`/app/native-execution/${projectId}`} className={link}>{r.state === 'confirmed' && lot.viewerRole === 'client' ? 'Signaler un défaut ou lever une réserve' : 'Voir les réserves'}</Link></div>
      <div><h3 className={heading}>Garanties convenues</h3>
        {r.content.warranties.length ? <ul className="mt-1 divide-y divide-deck-line">{r.content.warranties.map((w, i) => <li key={i} className="flex items-center justify-between gap-3 py-2"><span className="min-w-0">{w.label}<span className="block text-ink/60">{w.months} mois, jusqu’au {day(w.endsOn)}</span></span>{r.state === 'confirmed' && <StatusBadge vivid tone={warrantyActive(w, now) ? 'success' : 'neutral'}>{warrantyActive(w, now) ? 'En cours' : 'Terminée'}</StatusBadge>}</li>)}</ul> : <p className="mt-1 text-ink/70">Aucune durée écrite.</p>}</div>
    </div>
    {r.content.notes && <div><h3 className={heading}>Remarques</h3><p className="mt-1 whitespace-pre-wrap break-words text-ink/80">{r.content.notes}</p></div>}
    {r.documents.length > 0 && <div><h3 className={heading}>Exemplaire signé</h3><ul className="mt-1">{r.documents.map(d => <li key={d.id}><button type="button" className={cn(link, 'text-left')} disabled={busy} onClick={() => void guard(async () => { window.open(await signedDocumentUrl(d.id), '_blank', 'noopener,noreferrer'); })}>{d.name}</button><span className="text-ink/60"> · ajouté le {day(d.at)}</span></li>)}</ul></div>}

    {asking ? <div className="rounded-field border border-deck-line border-l-4 border-l-deck-amber p-3.5">{asking === 'dispute'
      ? <ReasonForm title="Qu’est-ce qui ne va pas dans ce procès-verbal ?" submit="Contester" busy={busy} onCancel={() => setAsking(null)} onSubmit={async reason => { if (await run({ action: 'dispute', receptionId: r.id, reason }, 'Procès-verbal contesté. Une nouvelle version peut être préparée.')) setAsking(null); }} />
      : <div className="space-y-2.5"><p>Retirer ce procès-verbal ? Vous pourrez en préparer un autre.</p><div className="flex flex-wrap gap-2"><Primary type="button" disabled={busy} onClick={async () => { if (await run({ action: 'withdraw', receptionId: r.id }, 'Procès-verbal retiré.')) setAsking(null); }}>Retirer</Primary><ToolButton disabled={busy} onClick={() => setAsking(null)}>Annuler</ToolButton></div></div>}</div>
      : <div className="space-y-2.5">
        {r.state === 'to_confirm' && !r.canDispute && <p className={cn(note, 'border-l-deck-amber')}>{lot.viewerRole === 'observer' ? 'En attente de la réponse de l’autre partie.' : `${other} doit accepter ou contester ce procès-verbal.`}</p>}
        {r.state === 'confirmed' && rule === 'signed' && !r.documents.length && <p className={cn(note, 'border-l-deck-amber')}>Accepté le {day(r.confirmedAt)}. Il reste à imprimer le PDF, à le signer tous les deux et à l’ajouter ici.</p>}
        <div className="flex flex-wrap gap-2">
          {r.canConfirm && <Primary type="button" disabled={busy} onClick={() => void run({ action: 'confirm', receptionId: r.id }, 'Réception acceptée par les deux parties.')}><Check size={16} aria-hidden="true" />Accepter la réception</Primary>}
          {r.canDispute && <ToolButton disabled={busy} onClick={() => setAsking('dispute')}>Contester</ToolButton>}
          {r.canEdit && <ToolButton disabled={busy} onClick={onEdit}>Nouvelle version</ToolButton>}
          <ToolButton disabled={busy} onClick={() => void guard(() => downloadReceptionPdf(projectId, r))}><Download size={16} aria-hidden="true" />{r.state === 'confirmed' ? 'PDF à signer' : 'Lire le PDF'}</ToolButton>
          {r.canAttach && <SignedCopy primary={rule === 'signed' && !r.documents.length} busy={busy} onFile={attach} />}
          {r.canWithdraw && <ToolButton disabled={busy} onClick={() => setAsking('withdraw')}>Retirer</ToolButton>}
        </div>
      </div>}
    <details><summary className="cursor-pointer py-1 font-semibold text-teal">Historique</summary>
      <ol className="mt-1 divide-y divide-deck-line">{[...r.events].reverse().map((e, i) => <li key={i} className="flex justify-between gap-4 py-2"><span className="min-w-0">{roleName[e.role]} {receptionEvent[e.event] ?? e.event}{e.reason ? <span className="block text-ink/65">{e.reason}</span> : null}</span><time dateTime={e.at} className="tabular-nums text-ink/60">{day(e.at)}</time></li>)}</ol></details>
  </div>;
}

function SignedCopy({ busy, primary, onFile }: { busy: boolean; primary: boolean; onFile: (file: File) => Promise<void> }) {
  return <label className={cn('inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-field px-4 text-sm font-bold focus-within:ring-4 focus-within:ring-teal/15', primary ? primaryAction : 'border border-deck-line text-ink hover:bg-sand', busy && 'pointer-events-none opacity-60')}>
    <Upload size={16} aria-hidden="true" />{busy ? 'Envoi…' : 'Ajouter l’exemplaire signé'}
    <input type="file" aria-label="Ajouter l’exemplaire signé" className="sr-only" accept={PROJECT_FILE_ACCEPT.replace(',.dwg', '')} disabled={busy} onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void onFile(file); }} />
  </label>;
}

function Closure({ data, busy, run }: { data: ReceptionSnapshot; busy: boolean; run: Run }) {
  const [asking, setAsking] = useState<'close' | 'reopen' | null>(null);
  const { closure, rule, projectId } = data;
  const past = closure.remainingAtClosure;
  if (!closure.remaining || (!closure.closed && closure.remaining.lots === 0)) return null;
  const items = remainingItems(closure.remaining, rule);
  const open = items.filter(i => !i.done);
  const blocked = closure.remaining.withoutReception > 0;
  const close = (reason?: string) => run({ action: 'close', projectId, ...(reason ? { reason } : {}) }, '').then(ok => { if (ok) setAsking(null); });
  return <Card className="space-y-4 p-3.5 sm:p-6" data-testid="project-closure">
    <SectionHeading title={closure.closed ? 'Chantier clôturé' : 'Clôturer le chantier'} description={closure.closed ? 'Un défaut peut encore être signalé et un paiement noté.' : 'Dernière étape : le chantier passe à « Terminé ». Vous pourrez le rouvrir.'} />
    <p className="text-sm text-ink/75">La clôture du chantier ne confirme pas le règlement. Vérifiez séparément les acomptes et les honoraires.</p>
    {closure.closed && <>
      <h3 className="font-bold">À la clôture du {day(closure.at)}</h3>
      {past ? <ul className="grid gap-2 text-sm text-ink sm:grid-cols-2">
        <li>Lots suivis à la clôture : {past.lots}</li>
        <li>Réserves à lever : {past.openReserves}</li>
        <li>Paiements sans réponse ou contestés : {past.pendingPayments}</li>
        <li>Lots avec un solde non nul : {past.unsettled}</li>
        <li>Lots avec un solde inconnu : {past.unknownBalance}</li>
      </ul> : <p>État à la clôture indisponible.</p>}
      <h3 className="font-bold">Aujourd’hui</h3>
    </>}
    {closure.remaining.unknownBalance > 0 && <p className="text-sm text-ink">Lots avec un solde inconnu : {closure.remaining.unknownBalance}</p>}
    <ul className="grid gap-2 text-sm text-ink sm:grid-cols-2">{items.map(i => <li key={i.key} className="flex items-center gap-2.5"><span aria-hidden="true" className={cn('inline-flex h-6 w-6 flex-none items-center justify-center rounded-full', i.done ? 'bg-deck-green text-white' : 'border-2 border-deck-amber')}>{i.done && <Check size={14} />}</span>{i.text}</li>)}</ul>
    {closure.closed && closure.reason && <p className="text-sm text-ink/75">Explication donnée à la clôture : {closure.reason}</p>}
    {asking === 'close' ? <div className="rounded-field border border-deck-line border-l-4 border-l-deck-amber p-3.5"><ReasonForm title={`Il reste ${open.length} point${open.length > 1 ? 's' : ''} ouvert${open.length > 1 ? 's' : ''}. Pourquoi clôturer maintenant ?`} submit="Clôturer quand même" busy={busy} onCancel={() => setAsking(null)} onSubmit={close} /></div>
      : asking === 'reopen' ? <div className="rounded-field border border-deck-line border-l-4 border-l-deck-amber p-3.5"><ReasonForm title="Pourquoi rouvrir ce chantier ?" submit="Rouvrir" busy={busy} onCancel={() => setAsking(null)} onSubmit={async reason => { if (await run({ action: 'reopen', projectId, reason }, 'Chantier rouvert.')) setAsking(null); }} /></div>
        : <div className="flex flex-wrap items-center gap-2">
          {closure.canClose && <Primary type="button" disabled={busy || blocked} onClick={() => { if (open.length) setAsking('close'); else void close(); }}><Flag size={16} aria-hidden="true" />Clôturer le chantier</Primary>}
          {closure.canReopen && <ToolButton disabled={busy} onClick={() => setAsking('reopen')}>Rouvrir le chantier</ToolButton>}
          {closure.closed && closure.canReopen && <Link href="/app/reviews" className={cn(link, 'px-2')}>Donner mon avis</Link>}
          {closure.canClose && blocked && <p className="text-sm text-ink/70">Terminez d’abord les procès-verbaux demandés, ou décochez la case.</p>}
        </div>}
  </Card>;
}
