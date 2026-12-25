'use client';

import { useParams } from 'next/navigation';
import WeeklyReport from '../../../../../components/execution-native/WeeklyReport';
import ProjectHero from '../../../../../components/project-tabs/ProjectHero';
import { defaultProjectPhoto } from '../../../../../../dao-backend/src/project-journey/hero';

/** Rapport de situation hebdomadaire du chantier (#619 C8), imprimable en PDF. */
export default function ProjectWeeklyReportPage() {
  const { id } = useParams<{ id: string }>();
  return <section className="space-y-4" aria-labelledby="report-title">
    <ProjectHero slim back={{ href: `/app/projects/${id}`, label: 'Retour au chantier' }} photo={defaultProjectPhoto('construction')} title="Rapport de situation" titleId="report-title" as="h1">Budget, avancement et reports de la semaine.</ProjectHero>
    <WeeklyReport projectId={id} />
  </section>;
}
