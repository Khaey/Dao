'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { FileText, ShieldCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Badge, Card, DataTable, StatusBadge, type DataColumn } from '../../../components/ui';
import { WorkspaceHeader } from '../../../components/WorkspaceChrome';
import { contractStatus, formatDate, formatTnd, listContracts, roleLabel, type ContractSummary } from '../../../lib/contracts';

// #619 U3 — contrats en tableau de gestion ; consultation seule, aucune signature ni effet juridique.
const columns: DataColumn<ContractSummary>[] = [
  { id: 'dossier', header: 'Dossier', sortValue: r => r.created_at, cell: r => <><Link href={`/app/contracts/${r.id}`} onClick={e => e.stopPropagation()} className="block font-semibold text-ink hover:text-teal focus:outline-none focus-visible:ring-2 focus-visible:ring-teal/40">Dossier contractuel — en préparation</Link><span className="block text-xs text-black/50">{r.item_count} lot{r.item_count > 1 ? 's' : ''} · {r.amendment_count} proposition{r.amendment_count > 1 ? 's' : ''} d’avenant</span></> },
  { id: 'status', header: 'État', sortValue: r => contractStatus[r.status] ?? r.status, cell: r => <div className="flex flex-wrap gap-1.5"><StatusBadge vivid tone={r.status === 'ready' ? 'action' : r.status === 'cancelled' ? 'problem' : 'waiting'}>{contractStatus[r.status] ?? r.status}</StatusBadge><Badge vivid>Non signé</Badge></div> },
  { id: 'parties', header: 'Parties', hideBelow: 'md', cell: r => <span className="text-black/65">{r.parties.map(party => `${roleLabel[party.role] ?? party.role} : ${party.legal_name}`).join(' · ')}</span> },
  { id: 'total', header: 'Montant de référence', align: 'right', sortValue: r => Number(r.total_millimes), cell: r => <span className="font-semibold tabular-nums">{formatTnd(r.total_millimes)}</span> },
  { id: 'created', header: 'Créé le', hideBelow: 'sm', sortValue: r => r.created_at, cell: r => <span className="whitespace-nowrap tabular-nums text-black/60">{formatDate(r.created_at)}</span> },
];

export default function ContractsPage() {
  const router = useRouter();
  const [rows, setRows] = useState<ContractSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => { listContracts().then(setRows).catch(error => setError(error.message)).finally(() => setLoading(false)); }, []);
  return <section className="space-y-6">
    <WorkspaceHeader photo="/simulateur/analyse.webp" title="Mes contrats" titleId="contracts-title" stats={loading || error ? [] : [{ value: rows.length, label: rows.length > 1 ? 'dossiers' : 'dossier' }]}>Les dossiers contractuels auxquels vous êtes partie, en consultation seule.</WorkspaceHeader>
    <div className="rounded-panel border border-deck-line bg-deck-open p-4 text-sm text-ink" role="note"><div className="flex items-start gap-3"><ShieldCheck className="mt-0.5 shrink-0 text-clay" size={20}/><div><p className="font-bold">Non signé — aucun effet juridique</p><p className="mt-1 text-black/60">Les accords et contrôles affichés sont des preuves techniques de préparation. Ils ne rendent pas le contrat exécutoire.</p></div></div></div>
    {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}</p>}
    {loading ? <div aria-label="Chargement des contrats" className="h-40 animate-pulse rounded-2xl bg-black/5"/> : rows.length === 0 ?
      <Card className="border-dashed py-14 text-center"><FileText className="mx-auto text-black/25"/><h2 className="mt-3 font-bold">Aucun dossier contractuel</h2><p className="mt-2 text-sm text-black/55">Un contrat préparé après une attribution apparaîtra ici pour ses parties autorisées.</p></Card> :
      <DataTable deck className="rounded-none border-0" label="Contrats" rows={rows} rowKey={row => row.id} columns={columns} initialSort={{ columnId: 'created', direction: 'desc' }}
        onRowActivate={row => router.push(`/app/contracts/${row.id}`)} rowActionLabel={row => `Consulter le dossier contractuel du ${formatDate(row.created_at)}`} />}
  </section>;
}
