'use client';
// Contrats à trois parties : après le Client et l'Artisan, le compte signataire vérifie tout, puis signe pour D.A.O.
import { useCallback, useEffect, useState } from 'react';
import { Download, FileSignature, Upload } from 'lucide-react';
import { StaffButton, StaffHeader } from '../../../../components/backoffice/PageChrome';
import { PROJECT_FILE_ACCEPT, projectFileMime, signedDocumentUrl, uploadSignedProjectFile } from '../../../../components/documents/dossier-model';
import { day, field, label } from '../../../../components/payments/parts';
import { Card, DataTable, SidePanel, StatusBadge, ToolButton, type DataColumn } from '../../../../components/ui';
import { workItemKey, workItemsApi } from '../../../../components/work-items/workItemsApi';
import { formatMillimes } from '../../../../lib/money';
import { WORK_CONTRACTS_API, type Amendment, type DaoSigner } from '../../../../lib/work-contract';

type Row = { contractId: string; reference: string; projectTitle: string | null; lots: string[]; clientName: string | null; contractorName: string; totalMillimes: string; state: 'parties' | 'dao_review' | 'dao_to_fix' | 'dao_signed'; at: string; documentId: string | null; finalDocumentId: string | null; note: string | null; amendment?: (Amendment & { contractReference: string }) | null };
type Data = { rows: Row[]; signer: Pick<DaoSigner, 'name' | 'quality' | 'company'> | null; canSign: boolean };
const states = { parties: { label: 'Le Client et l’Artisan signent', tone: 'neutral' }, dao_review: { label: 'À vérifier et signer', tone: 'action' }, dao_to_fix: { label: 'Correction demandée', tone: 'waiting' }, dao_signed: { label: 'Signé par les trois', tone: 'success' } } as const;
const checks = ['Les noms, CIN ou matricules et adresses sont remplis', 'Les travaux et le prix correspondent au devis attribué', 'Les dates et les étapes de paiement sont complètes', 'Le Client et l’Artisan ont signé toutes les parties prévues', 'Les documents joints sont présents, assurances comprises'];
const amendmentChecks = ['La référence du contrat d’origine est la bonne', 'Le changement est écrit clairement', 'Le prix et les jours en plus correspondent à l’accord', 'Le Client et l’Artisan ont signé toutes les parties prévues'];

export default function DaoContractsPage() {
  const [data, setData] = useState<Data | null>(null), [open, setOpen] = useState<Row | null>(null), [error, setError] = useState(''), [message, setMessage] = useState('');
  const load = useCallback(async () => { try { setData(await workItemsApi<Data>(`${WORK_CONTRACTS_API}?dao=all`)); setError(''); } catch (e: any) { setError(e?.message ?? 'Liste indisponible.'); } }, []);
  useEffect(() => { void load(); }, [load]);
  const columns: DataColumn<Row>[] = [
    { id: 'contract', header: 'Contrat', sortValue: r => r.projectTitle ?? '', cell: r => <span><strong>{r.projectTitle ?? 'Chantier'}</strong><span className="block text-xs text-ink/65">{r.amendment && <strong className="font-semibold text-teal">Avenant n° {r.amendment.number} · </strong>}{r.lots.join(' · ')} · {r.reference}</span></span> },
    { id: 'client', header: 'Client', hideBelow: 'md', sortValue: r => r.clientName ?? '', cell: r => r.clientName ?? 'Client' },
    { id: 'artisan', header: 'Artisan', hideBelow: 'md', sortValue: r => r.contractorName, cell: r => r.contractorName },
    { id: 'at', header: 'Depuis le', hideBelow: 'sm', sortValue: r => r.at, cell: r => <span className="tabular-nums">{day(r.at)}</span> },
    { id: 'state', header: 'État', cell: r => <StatusBadge vivid tone={states[r.state].tone}>{states[r.state].label}</StatusBadge> },
    { id: 'amount', header: 'Montant', align: 'right', sortValue: r => Number(r.totalMillimes), cell: r => <strong>{formatMillimes(r.totalMillimes)}</strong> }];
  return <section className="space-y-6"><StaffHeader group="Dossiers" title="Contrats à signer" crumb="Contrats à signer" description="Après le Client et l’Artisan, vérifiez le contrat puis signez pour D.A.O." />
    {message && <p role="status" className="rounded-field border border-deck-line border-l-4 border-l-deck-green px-3.5 py-2.5 text-sm text-ink">{message}</p>}
    {data && <p className="text-sm text-ink/75">{data.signer ? <>Signataire de D.A.O. : <strong className="text-ink">{data.signer.name}</strong>, {data.signer.quality.toLowerCase()} de {data.signer.company}</> : 'Aucun compte signataire : l’Admin le choisit dans Utilisateurs & rôles.'}</p>}
    <Card className="p-3.5 sm:p-6">{error ? <div className="space-y-3"><p role="alert" className="text-sm text-red-700">{error}</p><ToolButton onClick={() => void load()}>Réessayer</ToolButton></div>
      : data === null ? <p role="status" className="text-sm text-ink/60">Chargement…</p>
      : <DataTable label="Contrats à signer" rows={data.rows} columns={columns} rowKey={r => r.contractId} deck onRowActivate={r => { setMessage(''); setOpen(r); }} rowActionLabel={r => `Ouvrir : ${r.reference}`} empty="Aucun contrat à trois parties pour le moment." />}</Card>
    <SidePanel open={Boolean(open)} title={open?.projectTitle ?? 'Contrat'} onClose={() => setOpen(null)} label="Contrat à signer">{open && data && <ContractCheck key={open.contractId} row={open} data={data} onDone={text => { setOpen(null); setMessage(text); void load(); }} />}</SidePanel></section>;
}

function ContractCheck({ row, data, onDone }: { row: Row; data: Data; onDone: (text: string) => void }) {
  const list = row.amendment ? amendmentChecks : checks, it = row.amendment ? 'l’avenant' : 'le contrat';
  const [done, setDone] = useState<number[]>([]), [note, setNote] = useState(''), [asking, setAsking] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const all = done.length === list.length, mine = row.state === 'dao_review' && data.canSign;
  async function guard(work: () => Promise<void>) { setBusy(true); setError(''); try { await work(); } catch (e: any) { setError(e?.message ?? 'Opération non enregistrée.'); } finally { setBusy(false); } }
  const read = (id: string) => guard(async () => { window.open(await signedDocumentUrl(id), '_blank', 'noopener,noreferrer'); });
  const send = (body: object) => workItemsApi(WORK_CONTRACTS_API, { idempotencyKey: workItemKey('contract'), contractId: row.contractId, ...body });
  const sign = (file: File) => guard(async () => {
    const prepared = await workItemsApi<{ documentId: string; path: string; token: string }>(WORK_CONTRACTS_API, { action: 'upload', contractId: row.contractId, name: file.name, mime: projectFileMime(file), size: file.size });
    await uploadSignedProjectFile(prepared.path, prepared.token, file);
    await send({ action: 'dao_sign', documentId: prepared.documentId }); onDone(`${row.amendment ? 'Avenant signé' : 'Contrat signé'} par les trois parties. Le Client et l’Artisan sont prévenus.`);
  });
  const facts: Array<[string, string]> = [['Référence', row.reference], ['Lot', row.lots.join(', ')], ['Client', row.clientName ?? 'Client'], ['Artisan', row.contractorName], ...(row.amendment ? [['Modifie le contrat', row.amendment.contractReference], ['Montant avant', formatMillimes(row.amendment.previousMillimes)]] as Array<[string, string]> : []), [row.amendment ? 'Nouveau montant' : 'Montant', formatMillimes(row.totalMillimes)], ...(row.amendment?.extraDays ? [['Délai', `+${row.amendment.extraDays} ${row.amendment.extraDays > 1 ? 'jours' : 'jour'}`]] as Array<[string, string]> : [])];
  return <div className="space-y-4 text-sm">
    <dl className="divide-y divide-deck-line border-y border-deck-line">{facts.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2.5"><dt className="text-ink/65">{k}</dt><dd className="text-right font-semibold tabular-nums text-ink">{v}</dd></div>)}</dl>
    {row.amendment && <div><p className="font-bold text-ink">Ce qui change</p><p className="mt-1 whitespace-pre-wrap break-words text-ink/80">{row.amendment.changes}</p></div>}
    {row.documentId && row.state !== 'dao_signed' && <ToolButton disabled={busy} onClick={() => void read(row.documentId!)}><Download size={16} aria-hidden="true" />{row.amendment ? 'Avenant signé' : 'Contrat signé'} par les deux parties</ToolButton>}
    {row.finalDocumentId && <ToolButton disabled={busy} onClick={() => void read(row.finalDocumentId!)}><Download size={16} aria-hidden="true" />{row.amendment ? 'Avenant final' : 'Contrat final'}</ToolButton>}
    {row.state === 'parties' && <p className="text-ink/75">Le Client et l’Artisan n’ont pas encore signé tous les deux. D.A.O. signe en dernier.</p>}
    {row.state === 'dao_to_fix' && <p className="text-ink/75">Correction demandée : {row.note}</p>}
    {row.state === 'dao_review' && !data.canSign && <p className="text-ink/75">Seul le compte signataire peut vérifier et signer.</p>}
    {mine && !asking && <><fieldset className="space-y-1"><legend className="mb-1 font-bold text-ink">À vérifier avant de signer</legend>{list.map((text, index) => <label key={text} className="flex min-h-10 cursor-pointer items-start gap-2.5 py-2 text-ink"><input type="checkbox" className="mt-0.5 h-4 w-4 flex-none accent-vif" checked={done.includes(index)} disabled={busy} onChange={e => setDone(list => e.target.checked ? [...list, index] : list.filter(n => n !== index))} />{text}</label>)}</fieldset>
      <p className="text-ink/75">Imprimez {it}, signez-le, puis déposez l’exemplaire aux trois signatures.</p>
      <div className="flex flex-wrap gap-2"><label className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-field bg-vif px-4 font-bold text-white focus-within:ring-4 focus-within:ring-teal/15 hover:bg-teal ${busy || !all ? 'pointer-events-none opacity-50' : ''}`}><Upload size={16} aria-hidden="true" />{busy ? 'Envoi…' : 'Signer et déposer'}
        <input type="file" aria-label="Signer et déposer" className="sr-only" accept={PROJECT_FILE_ACCEPT.replace(',.dwg', '')} disabled={busy || !all} onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void sign(file); }} /></label>
        <ToolButton disabled={busy} onClick={() => setAsking(true)}>À corriger</ToolButton></div></>}
    {mine && asking && <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (note.trim().length >= 5) void guard(async () => { await send({ action: 'dao_return', reason: note.trim() }); onDone('Correction demandée. Le Client et l’Artisan sont prévenus.'); }); }}>
      <label className={label}>Que faut-il corriger ?<textarea className={`${field} min-h-24`} maxLength={2000} value={note} disabled={busy} onChange={e => setNote(e.target.value)} /></label>
      <div className="flex flex-wrap gap-2"><StaffButton type="submit" disabled={busy || note.trim().length < 5}><FileSignature size={16} aria-hidden="true" className="mr-2" />Demander la correction</StaffButton><ToolButton disabled={busy} onClick={() => setAsking(false)}>Annuler</ToolButton></div></form>}
    {error && <p role="alert" className="text-red-700">{error}</p>}</div>;
}
