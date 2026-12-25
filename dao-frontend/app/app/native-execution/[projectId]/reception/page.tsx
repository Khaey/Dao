'use client';

import { useParams } from 'next/navigation';
import ReceptionReport from '../../../../../components/execution-native/ReceptionReport';
import ProjectHero from '../../../../../components/project-tabs/ProjectHero';
import { defaultProjectPhoto } from '../../../../../../dao-backend/src/project-journey/hero';

/** Bilan technique de réception du chantier (#850), imprimable en PDF. */
export default function ReceptionReportPage() {
  const { projectId } = useParams<{ projectId: string }>();
  return <section className="mx-auto w-full max-w-7xl space-y-4" aria-labelledby="reception-title">
    <ProjectHero slim back={{ href: `/app/native-execution/${projectId}`, label: 'Suivi du chantier' }} photo={defaultProjectPhoto('construction')} title="Bilan technique de réception" titleId="reception-title" as="h1">Contrôles, réserves, corrections et levées de chaque lot, dans un seul document.</ProjectHero>
    <ReceptionReport projectId={projectId} />
  </section>;
}
