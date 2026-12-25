'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import ProjectEstimate from '../../../../../components/estimate/ProjectEstimate';
import ProjectHero from '../../../../../components/project-tabs/ProjectHero';
import { defaultProjectPhoto } from '../../../../../../dao-backend/src/project-journey/hero';

/** Budget prévisionnel indicatif du chantier (#551), rattaché à la fiche chantier. */
export default function ProjectEstimatePage() {
  const { id } = useParams<{ id: string }>();
  return <section className="space-y-4" aria-labelledby="estimate-title">
    <ProjectHero slim back={{ href: `/app/projects/${id}`, label: 'Retour au chantier' }} photo={defaultProjectPhoto('construction')} title="Budget prévisionnel" titleId="estimate-title" as="h1">Estimation indicative à partir des tarifs vérifiés et des <Link href={`/app/projects/${id}/metres`} className="font-semibold text-white underline">métrés validés</Link>.</ProjectHero>
    <ProjectEstimate projectId={id} />
  </section>;
}
