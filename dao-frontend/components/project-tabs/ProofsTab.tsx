'use client';
import SiteExecutionJournal from '../SiteExecutionJournal';
import { Card } from '../ui';
import { secondaryAction } from '../../app/app/projects/_components/ProjectUi';
import { FileText, ClipboardCheck } from 'lucide-react';
import Link from 'next/link';
import ProofsGallery from '../proofs/ProofsGallery';
import type { ProjectDetailContext } from './context';

export default function ProofsTab({ ctx }: { ctx: ProjectDetailContext }) {
  const { documents, id, publishedLike, selectTab, userId } = ctx;
  return (
    <div className="space-y-4"><ProofsGallery projectId={id} /><SiteExecutionJournal projectId={id} userId={userId} documents={documents} /><Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6"><div className="min-w-0"><h2 className="text-base font-bold text-ink">Documents du chantier</h2><p className="mt-1 text-sm text-ink/65">{documents.length ? `${documents.length} document${documents.length > 1 ? 's' : ''} accessible${documents.length > 1 ? 's' : ''} : plans, photos, procès-verbaux et versions.` : 'Aucun document accessible pour l’instant.'}</p></div><button type="button" className={secondaryAction} onClick={() => selectTab('documents')}><FileText size={16} aria-hidden="true" />Voir tous les documents</button></Card>{publishedLike && <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6"><div className="min-w-0"><h2 className="text-base font-bold text-ink">Contrôles, réserves et situations</h2><p className="mt-1 text-sm text-ink/65">Contrôles techniques, réserves et justificatifs des lots attribués se consultent dans le suivi détaillé.</p></div><Link href={`/app/native-execution/${id}`} className={secondaryAction}><ClipboardCheck size={16} aria-hidden="true" />Ouvrir le suivi détaillé</Link></Card>}</div>
  );
}
