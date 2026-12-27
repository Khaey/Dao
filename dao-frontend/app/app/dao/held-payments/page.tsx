'use client';
// Argent confié : l'équipe confirme à la main ce qui est arrivé chez l'intermédiaire et ce qui en est sorti.
import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { StaffButton, StaffHeader } from '../../../../components/backoffice/PageChrome';
import { heldState } from '../../../../components/payments/HeldPayments';
import type { HeldState } from '../../../../components/payments/model';
import { day, field, label } from '../../../../components/payments/parts';
import { Card, DataTable, SidePanel, StatusBadge, ToolButton, type DataColumn } from '../../../../components/ui';
import { workItemKey, workItemsApi } from '../../../../components/work-items/workItemsApi';
import { formatMillimes } from '../../../../lib/money';

type Row = { depositId: string; projectTitle: string; lotTitle: string; label: string; clientName: string; contractorName: string; holderName: string; amountMillimes: string; reference: string; state: HeldState; at: string;
  account: { holder: string; rib: string } | null; returnAgreed: boolean };
const API = '/api/projects/payments';

export default function HeldPaymentsPage() {
  const [rows, setRows] = useState<Row[] | null>(null), [open, setOpen] = useState<Row | null>(null), [error, setError] = useState(''), [message, setMessage] = useState('');
  const load = useCallback(async () => { try { setRows((await workItemsApi<{ rows: Row[] }>(`${API}?held=all`)).rows); setError(''); } catch (e: any) { setError(e?.message ?? 'Liste indisponible.'); } }, []);
  useEffect(() => { void load(); }, [load]);
  const columns: DataColumn<Row>[] = [
    { id: 'step', header: 'Étape', sortValue: r => r.label, cell: r => <span><strong>{r.label}</strong><span className="block text-xs text-ink/65">{r.projectTitle} · {r.lotTitle}</span></span> },
    { id: 'client', header: 'Client', hideBelow: 'md', sortValue: r => r.clientName, cell: r => r.clientName },
    { id: 'who', header: 'Artisan', hideBelow: 'md', sortValue: r => r.contractorName, cell: r => r.contractorName },
    { id: 'holder', header: 'Gardé par', hideBelow: 'sm', cell: r => r.holderName },
    { id: 'state', header: 'État', cell: r => <StatusBadge vivid tone={heldState[r.state].tone}>{heldState[r.state].label}</StatusBadge> },
    { id: 'amount', header: 'Montant', align: 'right', sortValue: r => Number(r.amountMillimes), cell: r => <strong>{formatMillimes(r.amountMillimes)}</strong> }];
  return <section className="space-y-6"><StaffHeader group="Dossiers" title="Argent confié" crumb="Argent confié" description="Confirmez l’argent arrivé chez l’intermédiaire, puis le paiement de l’Artisan." />
    {message && <p role="status" className="rounded-field border border-deck-line border-l-4 border-l-deck-green px-3.5 py-2.5 text-sm text-ink">{message}</p>}
    <Card className="p-3.5 sm:p-6">{error ? <div className="space-y-3"><p role="alert" className="text-sm text-red-700">{error}</p><ToolButton onClick={() => void load()}>Réessayer</ToolButton></div>
      : rows === null ? <p role="status" className="text-sm text-ink/60">Chargement…</p>
      : <DataTable label="Argent confié" rows={rows} columns={columns} rowKey={r => r.depositId} deck onRowActivate={r => { setMessage(''); setOpen(r); }} rowActionLabel={r => `Ouvrir : ${r.label}`} empty="Aucun argent confié pour le moment." />}</Card>
    <SidePanel open={Boolean(open)} title={open?.label ?? ''} onClose={() => setOpen(null)} label="Argent confié">{open && <HeldPanel key={open.depositId} row={open} onDone={text => { setOpen(null); setMessage(text); void load(); }} />}</SidePanel></section>;
}

function HeldPanel({ row, onDone }: { row: Row; onDone: (text: string) => void }) {
  const [reference, setReference] = useState(''), [date, setDate] = useState(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis' }).format(new Date())), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const step = row.state === 'declared' ? { action: 'held_receive', button: 'Argent reçu', done: 'Dépôt confirmé. Le Client et l’Artisan sont prévenus.' }
    : row.state === 'verified' ? { action: 'held_release', button: 'Artisan payé', done: 'Paiement confirmé. Le Client et l’Artisan sont prévenus.' } : null;
  async function send(action: string, done: string) {
    if (reference.trim().length < 3) { setError('Écrivez la référence du virement : elle reste dans l’historique.'); return; }
    setBusy(true); setError('');
    try { await workItemsApi(API, { idempotencyKey: workItemKey(action), action, depositId: row.depositId, reference: reference.trim(), date }); onDone(done); } catch (e: any) { setError(e?.message ?? 'Confirmation non enregistrée.'); setBusy(false); }
  }
  const facts: Array<[string, string]> = [['Chantier', row.projectTitle], ['Lot', row.lotTitle], ['Client', row.clientName], ['Artisan', row.contractorName], ['Gardé par', row.holderName], ['Montant', formatMillimes(row.amountMillimes)], ['Référence du dépôt', row.reference], [heldState[row.state].label, day(row.at)],
    ...(row.state === 'verified' && row.account ? [['Titulaire du compte', row.account.holder], ['RIB de l’Artisan', row.account.rib]] as Array<[string, string]> : [])];
  return <div className="space-y-4 text-sm">
    <dl className="divide-y divide-deck-line border-y border-deck-line">{facts.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2.5"><dt className="text-ink/65">{k}</dt><dd className="text-right font-semibold tabular-nums text-ink">{v}</dd></div>)}</dl>
    {step || row.returnAgreed ? <><div className="grid grid-cols-2 gap-3"><label className={label}>Date du virement<input type="date" className={field} value={date} disabled={busy} onChange={e => setDate(e.target.value)} /></label>
      <label className={label}>Référence du virement<input className={field} maxLength={80} value={reference} disabled={busy} onChange={e => setReference(e.target.value)} /></label></div>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">{step && !row.returnAgreed && <StaffButton type="button" disabled={busy} onClick={() => void send(step.action, step.done)}><CheckCircle2 size={16} aria-hidden="true" className="mr-2" />{step.button}</StaffButton>}
        {row.returnAgreed && <StaffButton type="button" disabled={busy} onClick={() => void send('held_return', 'Argent rendu au Client. Les deux parties sont prévenues.')}>Argent rendu au Client</StaffButton>}</div></>
      : <p className="text-ink/75">Rien à confirmer pour le moment.</p>}</div>;
}
