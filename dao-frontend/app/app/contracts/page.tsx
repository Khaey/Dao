'use client';

import ProjectHero from '../../../components/project-tabs/ProjectHero';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Badge, Card, DataTable, SectionHeading, StatusBadge, ToolButton, type DataColumn } from '../../../components/ui';
import { workItemsApi } from '../../../components/work-items/workItemsApi';
import { contractStatus, formatDate, formatTnd, listContracts, roleLabel, type ContractSummary } from '../../../lib/contracts';
import { formatMillimes } from '../../../lib/money';
import { contractState, WORK_CONTRACTS_API, type WorkContractRow } from '../../../lib/work-contract';

// #900 — contrats de travaux facultatifs, une ligne par attribution ; « Sans contrat » est un état normal, pas une tâche.
const columns: DataColumn<WorkContractRow>[] = [
  { id: 'project', header: 'Chantier', sortValue: r => r.projectTitle, cell: r => <span className="min-w-0"><Link href={`/app/awards/${r.awardId}/contrat`} onClick={e => e.stopPropagation()} className="block font-semibold text-ink hover:text-teal focus:outline-none focus-visible:ring-2 focus-visible:ring-teal/40">{r.projectTitle ?? 'Chantier'}</Link><span className="block text-xs font-normal text-ink/60">{(r.lots ?? []).join(' · ')}</span></span> },
  { id: 'party', header: 'Avec', stackLabel: 'Avec', sortValue: r => r.otherParty, cell: r => r.otherParty ?? 'À préciser' },
  { id: 'total', header: 'Montant attribué', stackLabel: 'Montant', align: 'right', sortValue: r => Number(r.totalMillimes), cell: r => <span className="font-semibold tabular-nums">{formatMillimes(r.totalMillimes)}</span> },
  { id: 'state', header: 'Contrat', sortValue: r => contractState[r.state].label, cell: r => <StatusBadge vivid tone={r.mine || r.amendment?.mine ? 'action' : contractState[r.state].tone}>{r.mine || r.amendment?.mine ? 'Votre réponse est attendue' : contractState[r.state].label}</StatusBadge> },
];

// Dossiers tripartites préparés avec D.A.O. (#390) : consultation seule, aucune signature ni effet juridique.
const dossierColumns: DataColumn<ContractSummary>[] = [
  { id: 'dossier', header: 'Dossier', sortValue: r => r.created_at, cell: r => <><Link href={`/app/contracts/${r.id}`} onClick={e => e.stopPropagation()} className="block font-semibold text-ink hover:text-teal focus:outline-none focus-visible:ring-2 focus-visible:ring-teal/40">Dossier contractuel — en préparation</Link><span className="block text-xs text-black/50">{r.item_count} lot{r.item_count > 1 ? 's' : ''} · {r.amendment_count} proposition{r.amendment_count > 1 ? 's' : ''} d’avenant</span></> },
  { id: 'status', header: 'État', sortValue: r => contractStatus[r.status] ?? r.status, cell: r => <div className="flex flex-wrap gap-1.5"><StatusBadge vivid tone={r.status === 'ready' ? 'action' : r.status === 'cancelled' ? 'problem' : 'waiting'}>{contractStatus[r.status] ?? r.status}</StatusBadge><Badge>Non signé</Badge></div> },
  { id: 'parties', header: 'Parties', hideBelow: 'md', cell: r => <span className="text-black/65">{r.parties.map(party => `${roleLabel[party.role] ?? party.role} : ${party.legal_name}`).join(' · ')}</span> },
  { id: 'total', header: 'Montant de référence', align: 'right', sortValue: r => Number(r.total_millimes), cell: r => <span className="font-semibold tabular-nums">{formatTnd(r.total_millimes)}</span> },
  { id: 'created', header: 'Créé le', hideBelow: 'sm', sortValue: r => r.created_at, cell: r => <span className="whitespace-nowrap tabular-nums text-black/60">{formatDate(r.created_at)}</span> },
];

export default function ContractsPage() {
  const router = useRouter();
  const [rows, setRows] = useState<WorkContractRow[] | null>(null);
  const [dossiers, setDossiers] = useState<ContractSummary[]>([]);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    workItemsApi<WorkContractRow[]>(WORK_CONTRACTS_API).then(data => { if (active) setRows(data); }).catch(e => { if (active) setError(e.message); });
    listContracts().then(data => { if (active) setDossiers(data); }).catch(() => undefined); // Secondaire : son absence ne masque pas les contrats.
    return () => { active = false; };
  }, [attempt]);
  return <section className="space-y-4">
    <ProjectHero slim photo="/simulateur/analyse.webp" title="Mes contrats" titleId="contracts-title" as="h1">Le contrat est facultatif : ouvrez un chantier pour en ajouter un, sur papier ou en ligne.</ProjectHero>
    {error && <Card className="space-y-3"><p role="alert" className="text-sm text-red-700">{error}</p><ToolButton onClick={() => setAttempt(value => value + 1)}>Réessayer</ToolButton></Card>}
    {!error && <DataTable deck className="bg-deck-card" label="Contrats de travaux" rows={rows ?? []} loading={rows === null} rowKey={row => row.awardId} columns={columns}
      onRowActivate={row => router.push(`/app/awards/${row.awardId}/contrat`)} rowActionLabel={row => `Ouvrir le contrat : ${row.projectTitle ?? 'chantier'}`} empty="Aucun lot attribué : un contrat peut être ajouté après l’attribution." />}
    {dossiers.length > 0 && <Card className="space-y-4 p-3.5 sm:p-6">
      <SectionHeading title="Dossiers préparés avec D.A.O." description="Consultation seule : aucune modification ni signature." />
      <div className="rounded-field border border-clay/20 bg-clay/[0.06] p-3.5 text-sm text-ink" role="note"><div className="flex items-start gap-3"><ShieldCheck aria-hidden="true" className="mt-0.5 shrink-0 text-clay" size={20} /><div><p className="font-bold">Non signé — aucun effet juridique</p><p className="mt-1 text-black/60">Les accords et contrôles affichés sont des preuves techniques de préparation. Ils ne rendent pas le contrat exécutoire.</p></div></div></div>
      <DataTable deck label="Dossiers contractuels" rows={dossiers} rowKey={row => row.id} columns={dossierColumns} initialSort={{ columnId: 'created', direction: 'desc' }}
        onRowActivate={row => router.push(`/app/contracts/${row.id}`)} rowActionLabel={row => `Consulter le dossier contractuel du ${formatDate(row.created_at)}`} />
    </Card>}
  </section>;
}
