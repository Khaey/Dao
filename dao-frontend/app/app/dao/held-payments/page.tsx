'use client';
// Argent confié : l'équipe confirme à la main ce qui est arrivé chez l'intermédiaire et ce qui en est sorti.
import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { StaffButton, StaffHeader } from '../../../../components/backoffice/PageChrome';
import { heldState } from '../../../../components/payments/HeldPayments';
import { showRib, type HeldState } from '../../../../components/payments/model';
import { day, field, label } from '../../../../components/payments/parts';
import { Card, DataTable, SidePanel, StatusBadge, ToolButton, type DataColumn } from '../../../../components/ui';
import { workItemKey, workItemsApi } from '../../../../components/work-items/workItemsApi';
import { formatMillimes } from '../../../../lib/money';

type Row = { depositId: string; projectTitle: string | null; lotTitle: string | null; label: string; clientName: string | null; contractorName: string; holderName: string; amountMillimes: string; reference: string; state: HeldState; at: string;
  returning: 'asked' | 'agreed' | null; account: { holder: string; rib: string } | null; photos: Array<{ documentId: string; note: string | null; place: string | null; at: string; url: string | null }> | null };
const place = (row: Row) => `${row.projectTitle ?? 'Chantier'} · ${row.lotTitle ?? 'Lot attribué'}`;
const badge = (row: Row) => row.returning === 'agreed' ? { label: 'Argent à rendre', tone: 'action' as const } : row.returning ? { label: 'Retour demandé', tone: 'waiting' as const } : row.state === 'ready' ? { label: 'À vérifier', tone: 'action' as const } : heldState[row.state];
const API = '/api/projects/payments';

export default function HeldPaymentsPage() {
  const [rows, setRows] = useState<Row[] | null>(null), [open, setOpen] = useState<Row | null>(null), [error, setError] = useState(''), [message, setMessage] = useState('');
  const load = useCallback(async () => { try { setRows((await workItemsApi<{ rows: Row[] }>(`${API}?held=all`)).rows); setError(''); } catch (e: any) { setError(e?.message ?? 'Liste indisponible.'); } }, []);
  useEffect(() => { void load(); }, [load]);
  const columns: DataColumn<Row>[] = [
    { id: 'step', header: 'Étape', sortValue: r => r.label, cell: r => <span><strong>{r.label}</strong><span className="block text-xs text-ink/65">{place(r)}</span></span> },
    { id: 'client', header: 'Client', hideBelow: 'md', sortValue: r => r.clientName ?? '', cell: r => r.clientName ?? 'Client' },
    { id: 'who', header: 'Artisan', hideBelow: 'md', sortValue: r => r.contractorName, cell: r => r.contractorName },
    { id: 'holder', header: 'Gardé par', hideBelow: 'sm', cell: r => r.holderName },
    { id: 'state', header: 'État', cell: r => <StatusBadge vivid tone={badge(r).tone}>{badge(r).label}</StatusBadge> },
    { id: 'amount', header: 'Montant', align: 'right', sortValue: r => Number(r.amountMillimes), cell: r => <strong>{formatMillimes(r.amountMillimes)}</strong> }];
  return <section className="space-y-6"><StaffHeader group="Dossiers" title="Argent confié" crumb="Argent confié" description="Confirmez l’argent arrivé chez l’intermédiaire, puis le paiement de l’Artisan." />
    {message && <p role="status" className="rounded-field border border-deck-line border-l-4 border-l-deck-green px-3.5 py-2.5 text-sm text-ink">{message}</p>}
    <Card className="p-3.5 sm:p-6">{error ? <div className="space-y-3"><p role="alert" className="text-sm text-red-700">{error}</p><ToolButton onClick={() => void load()}>Réessayer</ToolButton></div>
      : rows === null ? <p role="status" className="text-sm text-ink/60">Chargement…</p>
      : <DataTable label="Argent confié" rows={rows} columns={columns} rowKey={r => r.depositId} deck onRowActivate={r => { setMessage(''); setOpen(r); }} rowActionLabel={r => `Ouvrir : ${r.label}`} empty="Aucun argent confié pour le moment." />}</Card>
    <SidePanel open={Boolean(open)} title={open?.label ?? ''} onClose={() => setOpen(null)} label="Argent confié">{open && <HeldPanel key={open.depositId} row={open} onDone={text => { setOpen(null); setMessage(text); void load(); }} />}</SidePanel></section>;
}

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis' }).format(new Date());
function HeldPanel({ row, onDone }: { row: Row; onDone: (text: string) => void }) {
  const [reference, setReference] = useState(''), [date, setDate] = useState(today), [note, setNote] = useState(''), [photos, setPhotos] = useState<Row['photos']>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const checking = row.state === 'ready' && !row.returning;
  useEffect(() => { if (!checking) return; let live = true;
    workItemsApi<{ rows: Row[] }>(`${API}?held=${row.depositId}`).then(d => { if (live) setPhotos(d.rows[0]?.photos ?? []); }, e => { if (live) { setPhotos([]); setError(e?.message ?? 'Photos indisponibles.'); } });
    return () => { live = false; }; }, [checking, row.depositId]);
  const move = row.returning === 'agreed' ? { action: 'held_return', button: 'Argent rendu au Client', done: 'Argent rendu. Le Client et l’Artisan sont prévenus.' } : row.returning ? null
    : row.state === 'declared' ? { action: 'held_receive', button: 'Argent reçu', done: 'Dépôt confirmé. Le Client et l’Artisan sont prévenus.' }
    : row.state === 'verified' ? { action: 'held_release', button: 'Artisan payé', done: 'Paiement confirmé. L’Artisan doit dire qu’il l’a bien reçu.' } : null;
  async function send(action: string, done: string, body: object) {
    setBusy(true); setError('');
    try { await workItemsApi(API, { idempotencyKey: workItemKey(action), action, depositId: row.depositId, ...body }); onDone(done); } catch (e: any) { setError(e?.message ?? 'Confirmation non enregistrée.'); setBusy(false); }
  }
  function moved() { if (!move) return; if (reference.trim().length < 3) { setError('Écrivez la référence du virement : elle reste dans l’historique.'); return; } void send(move.action, move.done, { reference: reference.trim(), date }); }
  function remark(action: string, done: string, required: boolean) {
    if (note.trim().length < 5 && (required || note.trim())) { setError('Écrivez votre remarque, en 5 caractères au moins.'); return; }
    void send(action, done, note.trim() ? { note: note.trim() } : {});
  }
  const facts: Array<[string, string]> = [['Chantier', row.projectTitle ?? 'Chantier'], ['Lot', row.lotTitle ?? 'Lot attribué'], ['Client', row.clientName ?? 'Client'], ['Artisan', row.contractorName], ['Gardé par', row.holderName], ['Montant', formatMillimes(row.amountMillimes)], ['Référence du dépôt', row.reference], [badge(row).label, day(row.at)],
    ...(row.account && move?.action === 'held_release' ? [['Titulaire du compte', row.account.holder], ['RIB de l’Artisan', showRib(row.account.rib)]] as Array<[string, string]> : [])];
  const remarkField = <label className={label}>{checking ? 'Votre avis, visible par le Client et l’Artisan' : 'Si le virement n’est pas arrivé, écrivez au Client'}<textarea value={note} maxLength={1000} disabled={busy} onChange={e => setNote(e.target.value)} className={`${field} min-h-20`} /></label>;
  return <div className="space-y-4 text-sm">
    <dl className="divide-y divide-deck-line border-y border-deck-line">{facts.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2.5"><dt className="text-ink/65">{k}</dt><dd className="text-right font-semibold tabular-nums text-ink">{v}</dd></div>)}</dl>
    {checking && (photos === null ? <p role="status" className="text-ink/60">Chargement des photos…</p> : photos.length === 0 ? <p className="text-ink/75">Aucune photo de ce lot dans le carnet. Vous pouvez en demander avec « À corriger ».</p>
      : <div className="grid grid-cols-2 gap-2">{photos.map(p => p.url && <a key={p.documentId} href={p.url} target="_blank" rel="noopener noreferrer" className="block"><img src={p.url} alt={`Photo du ${day(p.at)}${p.place ? `, ${p.place}` : ''}`} className="aspect-video w-full rounded-field object-cover" /><span className="mt-1 block truncate text-xs text-ink/65">{day(p.at)}{p.note ? ` · ${p.note}` : ''}</span></a>)}</div>)}
    {checking && remarkField}
    {move && <div className="grid grid-cols-2 gap-3"><label className={label}>Date du virement<input type="date" className={field} max={today()} value={date} disabled={busy} onChange={e => setDate(e.target.value)} /></label>
      <label className={label}>Référence du virement<input className={field} maxLength={80} value={reference} disabled={busy} onChange={e => setReference(e.target.value)} /></label></div>}
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {move && <StaffButton type="button" disabled={busy} onClick={moved}><CheckCircle2 size={16} aria-hidden="true" className="mr-2" />{move.button}</StaffButton>}
    {checking && <div className="flex flex-wrap gap-2"><StaffButton type="button" disabled={busy} onClick={() => remark('held_verify', 'Étape vérifiée. L’Artisan peut être payé.', false)}><CheckCircle2 size={16} aria-hidden="true" className="mr-2" />Étape vérifiée</StaffButton><ToolButton disabled={busy} onClick={() => remark('held_fix', 'Correction demandée. L’Artisan est prévenu.', true)}>À corriger</ToolButton></div>}
    {move?.action === 'held_receive' && <div className="space-y-3 border-t border-deck-line pt-4">{remarkField}<ToolButton disabled={busy} onClick={() => remark('held_missing', 'Le Client est prévenu : il peut refaire sa déclaration.', true)}>Virement non trouvé</ToolButton></div>}
    {!move && !checking && <p className="text-ink/75">{row.returning ? 'L’Artisan doit répondre à la demande de retour.' : row.state === 'to_fix' ? 'L’Artisan corrige son étape.' : 'L’argent est arrivé. L’Artisan travaille sur cette étape.'}</p>}</div>;
}
