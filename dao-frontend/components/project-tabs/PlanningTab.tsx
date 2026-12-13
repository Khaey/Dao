'use client';
import { Card } from '../ui';
import Link from 'next/link';
import { primaryAction, secondaryAction } from '../../app/app/projects/_components/ProjectUi';
import ProjectTracking from '../ProjectTracking';
import { Camera } from 'lucide-react';
import OcePlanningSection from '../OcePlanningSection';
import ScheduleDelays from '../execution-native/ScheduleDelays';
import type { ProjectDetailContext } from './context';

export default function PlanningTab({ ctx }: { ctx: ProjectDetailContext }) {
  const { canEdit, id, project, publishedLike, requests, selectTab, setProject } = ctx;
  return (
    <div className="space-y-4">{publishedLike && <Card className="flex flex-col gap-3 border-teal/20 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6"><div className="min-w-0"><h2 className="text-base font-bold text-ink">Suivi des lots attribués</h2><p className="mt-1 text-sm text-ink/65">Lots, dates, Gantt, avancement, jalons, contrôles, situations, documents et conditions, au même endroit.</p></div><Link href={`/app/native-execution/${id}`} className={primaryAction}>Ouvrir le suivi du chantier</Link></Card>}<ProjectTracking project={project} canEdit={canEdit} onChange={setProject} />{publishedLike && <ScheduleDelays projectId={id} />}<Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6"><div className="min-w-0"><h2 className="text-base font-bold text-ink">Carnet de chantier</h2><p className="mt-1 text-sm text-ink/65">Interventions, avancement déclaré et observations sont rangés dans Preuves.</p></div><button type="button" className={secondaryAction} onClick={() => selectTab('proofs')}><Camera size={16} aria-hidden="true" />Ouvrir les preuves</button></Card><OcePlanningSection projectId={id} lots={requests.filter(request => request.status !== 'withdrawn').map(request => ({ id: request.id, title: request.title }))} canEdit={canEdit} /></div>
  );
}
