'use client';

import { useParams } from 'next/navigation';
import ProjectTakeoffs from '../../../../../components/takeoffs/ProjectTakeoffs';
import ProjectHero from '../../../../../components/project-tabs/ProjectHero';
import { defaultProjectPhoto } from '../../../../../../dao-backend/src/project-journey/hero';

/** Métrés du chantier (#560) : dimensions réelles → calcul justifié (#548) → validation → budget (#551). */
export default function ProjectTakeoffsPage() {
  const { id } = useParams<{ id: string }>();
  return <section className="space-y-4" aria-labelledby="takeoffs-title">
    <ProjectHero slim back={{ href: `/app/projects/${id}`, label: 'Retour au chantier' }} photo={defaultProjectPhoto('construction')} title="Quantités (métrés)" titleId="takeoffs-title" as="h1">Dimensions réelles, calcul justifié, corrections conservées.</ProjectHero>
    <ProjectTakeoffs projectId={id} />
  </section>;
}
