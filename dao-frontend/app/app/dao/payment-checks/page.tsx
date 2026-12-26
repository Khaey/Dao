'use client';
// Étapes que les deux parties ont voulu faire contrôler par D.A.O. avant le paiement. Un avis technique, jamais une garantie.
import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { StaffButton, StaffHeader } from '../../../../components/backoffice/PageChrome';
import { day, field, label } from '../../../../components/payments/parts';
import { Card, DataTable, SidePanel, StatusBadge, ToolButton, type DataColumn } from '../../../../components/ui';
import { workItemKey, workItemsApi } from '../../../../components/work-items/workItemsApi';
import { formatMillimes } from '../../../../lib/money';

type Row = { requestId: string; projectId: string; projectTitle: string | null; lotTitle: string | null; step: string; contractorName: string; amountMillimes: string; since: string; late: boolean; openReserves: number; lastNote: string | null; photoCount: number;
  photos: Array<{ documentId: string; note: string | null; place: string | null; at: string; url: string | null }> | null };
const API = '/api/projects/payments';
const title = (row: Row) => `${row.projectTitle ?? 'Chantier'} · ${row.lotTitle ?? 'Lot attribué'}`;

export default function PaymentChecksPage() {
  const [rows, setRows] = useState<Row[] | null>(null), [open, setOpen] = useState<Row | null>(null);
  const [error, setError] = useState(''), [message, setMessage] = useState('');
  const load = useCallback(async () => { try { setRows((await workItemsApi<{ rows: Row[] }>(`${API}?checks=all`)).rows); setError(''); } catch (e: any) { setError(e?.message ?? 'Liste indisponible.'); } }, []);
  useEffect(() => { void load(); }, [load]);
  const columns: DataColumn<Row>[] = [
    { id: 'step', header: 'Étape', sortValue: r => r.step, cell: r => <span><strong>{r.step}</strong><span className="block text-xs text-ink/65">{title(r)}</span></span> },
    { id: 'who', header: 'Artisan', hideBelow: 'md', sortValue: r => r.contractorName, cell: r => r.contractorName },
    { id: 'photos', header: 'Photos', hideBelow: 'sm', align: 'right', cell: r => r.photoCount },
    { id: 'reserves', header: 'Réserves', hideBelow: 'sm', cell: r => r.openReserves ? <StatusBadge vivid tone="problem">{r.openReserves} ouverte{r.openReserves > 1 ? 's' : ''}</StatusBadge> : <StatusBadge vivid tone="success">Aucune</StatusBadge> },
    { id: 'since', header: 'Demandé le', hideBelow: 'md', sortValue: r => r.since, cell: r => <span className="flex flex-wrap items-center gap-1.5">{day(r.since)}{r.late && <StatusBadge vivid tone="problem">En retard</StatusBadge>}</span> },
    { id: 'amount', header: 'Montant', align: 'right', sortValue: r => Number(r.amountMillimes), cell: r => <strong>{formatMillimes(r.amountMillimes)}</strong> }];
  return <section className="space-y-6"><StaffHeader group="Dossiers" title="Étapes à vérifier" crumb="Étapes à vérifier" description="Contrôlez l’étape avant que le Client paie l’Artisan. D.A.O. ne reçoit et ne garantit aucun argent." />
    {message && <p role="status" className="rounded-field border border-deck-line border-l-4 border-l-deck-green px-3.5 py-2.5 text-sm text-ink">{message}</p>}
    <Card className="p-3.5 sm:p-6">{error ? <div className="space-y-3"><p role="alert" className="text-sm text-red-700">{error}</p><ToolButton onClick={() => void load()}>Réessayer</ToolButton></div>
      : rows === null ? <p role="status" className="text-sm text-ink/60">Chargement…</p>
      : <DataTable label="Étapes à vérifier" rows={rows} columns={columns} rowKey={r => r.requestId} deck onRowActivate={r => { setMessage(''); setOpen(r); }} rowActionLabel={r => `Vérifier : ${r.step}`} empty="Aucune étape à vérifier. Elles arrivent ici quand un Artisan demande un paiement après vérification." />}</Card>
    <SidePanel open={Boolean(open)} title={open?.step ?? ''} onClose={() => setOpen(null)} label="Étape à vérifier">{open && <CheckPanel key={open.requestId} row={open} onDone={text => { setOpen(null); setMessage(text); void load(); }} />}</SidePanel></section>;
}

function CheckPanel({ row, onDone }: { row: Row; onDone: (text: string) => void }) {
  const [photos, setPhotos] = useState<Row['photos']>(null), [note, setNote] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  useEffect(() => { let live = true;
    workItemsApi<{ rows: Row[] }>(`${API}?checks=${row.requestId}`).then(d => { if (live) setPhotos(d.rows[0]?.photos ?? []); }, e => { if (live) { setPhotos([]); setError(e?.message ?? 'Photos indisponibles.'); } });
    return () => { live = false; }; }, [row.requestId]);
  async function answer(action: 'check_verify' | 'check_fix') {
    if (action === 'check_fix' && note.trim().length < 5) { setError('Écrivez ce qu’il faut corriger : l’Artisan le lira.'); return; }
    if (note.trim() && note.trim().length < 5) { setError('Votre avis est trop court : 5 caractères au minimum, ou rien.'); return; }
    setBusy(true); setError('');
    try { await workItemsApi(API, { idempotencyKey: workItemKey(action), action, requestId: row.requestId, ...(note.trim() ? { note: note.trim() } : {}) }); onDone(action === 'check_verify' ? 'Étape vérifiée. Le Client et l’Artisan sont prévenus.' : 'Correction demandée. L’Artisan est prévenu.'); }
    catch (e: any) { setError(e?.message ?? 'Avis non enregistré.'); setBusy(false); }
  }
  const facts: Array<[string, string]> = [['Chantier', row.projectTitle ?? 'Chantier'], ['Lot', row.lotTitle ?? 'Lot attribué'], ['Artisan', row.contractorName], ['Montant de l’étape', formatMillimes(row.amountMillimes)],
    ['Photos envoyées', String(row.photoCount)], ['Réserves ouvertes', row.openReserves ? String(row.openReserves) : 'Aucune']];
  return <div className="space-y-4 text-sm">
    <dl className="divide-y divide-deck-line border-y border-deck-line">{facts.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2.5"><dt className="text-ink/65">{k}</dt><dd className="text-right font-semibold text-ink">{v}</dd></div>)}</dl>
    {row.lastNote && <p className="text-ink/75"><strong className="text-ink">Déjà demandé :</strong> {row.lastNote}</p>}
    {photos === null ? <p role="status" className="text-ink/60">Chargement des photos…</p> : photos.length === 0 ? <p className="text-ink/75">Aucune photo de ce lot dans le carnet. Vous pouvez en demander avec « À corriger ».</p>
      : <div className="grid grid-cols-2 gap-2">{photos.map(p => p.url && <a key={p.documentId} href={p.url} target="_blank" rel="noopener noreferrer" className="block"><img src={p.url} alt={`Photo du ${day(p.at)}${p.place ? `, ${p.place}` : ''}`} className="aspect-video w-full rounded-field object-cover" /><span className="mt-1 block truncate text-xs text-ink/65">{day(p.at)}{p.note ? ` · ${p.note}` : ''}</span></a>)}</div>}
    <label className={label}>Votre avis, visible par le Client et l’Artisan<textarea value={note} maxLength={1000} disabled={busy} onChange={e => setNote(e.target.value)} className={`${field} min-h-24`} placeholder="Gaines posées et fixées dans toutes les pièces." /></label>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    <div className="flex flex-wrap gap-2"><StaffButton type="button" disabled={busy} onClick={() => void answer('check_verify')}><CheckCircle2 size={16} aria-hidden="true" className="mr-2" />Étape vérifiée</StaffButton><ToolButton disabled={busy} onClick={() => void answer('check_fix')}>À corriger</ToolButton></div>
    <p className="text-xs text-ink/60">Un avis technique, pas une garantie. Le Client reste libre de payer.</p></div>;
}
