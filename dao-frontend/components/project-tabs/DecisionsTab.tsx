'use client';
import { type DataColumn, Badge, Card, SectionHeading, DataTable } from '../ui';
import Link from 'next/link';
import { secondaryAction } from '../../app/app/projects/_components/ProjectUi';
import { DecisionRow } from './shared';
import type { ProjectDetailContext } from './context';

export default function DecisionsTab({ ctx }: { ctx: ProjectDetailContext }) {
  const { canEdit, decisionRows, id, isClient, publishedLike } = ctx;
  const decisionColumns: DataColumn<DecisionRow>[] = [
    { id: 'kind', header: 'Type', cell: row => <Badge>{row.kind}</Badge>, sortValue: row => row.kind, width: '7rem', hideBelow: 'sm' },
    { id: 'subject', header: 'Décision', cell: row => <span className="block min-w-0"><span className="block font-semibold text-ink">{row.subject}</span><span className="block text-xs text-ink/60">{row.detail}</span></span>, sortValue: row => row.subject },
    { id: 'action', header: <span className="sr-only">Action</span>, cell: row => row.action, align: 'right', width: '10rem' },
  ];
  const decisionsPanel = <div className="space-y-4">
    <Card className="p-5 sm:p-6"><SectionHeading title="Décisions en attente" description="Ce qui attend votre réponse sur ce chantier. Chaque action passe par l’écran habituel ; rien n’est accepté automatiquement." />
      <div className="mt-5"><DataTable label="Décisions en attente" rows={decisionRows} columns={decisionColumns} rowKey={row => row.key} empty={<p className="py-6 text-center text-sm text-ink/60">Aucune décision n’attend votre réponse pour l’instant.</p>} /></div>
    </Card>
    {publishedLike && <Card className="p-5 sm:p-6"><SectionHeading title="Après attribution" description="Modifications de périmètre, métrés d’exécution et conditions se décident lot par lot dans le suivi." /><div className="mt-4 flex flex-wrap gap-2"><Link href={`/app/native-execution/${id}?section=perimetre`} className={secondaryAction}>Modifications de périmètre</Link>{(isClient || canEdit) && <Link href={`/app/native-execution/${id}?section=metres`} className={secondaryAction}>Métrés d’exécution</Link>}<Link href={`/app/native-execution/${id}?section=conditions`} className={secondaryAction}>Conditions par lot</Link></div></Card>}
  </div>;
  return (
    decisionsPanel
  );
}
