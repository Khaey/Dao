'use client';

import { useParams, useSearchParams } from 'next/navigation';
import ProjectWorksTable from '../../../../../components/work-items/ProjectWorksTable';
import ProjectHero from '../../../../../components/project-tabs/ProjectHero';
import { defaultProjectPhoto } from '../../../../../../dao-backend/src/project-journey/hero';

/** #619 E1 — Ouvrages et quantités : lots, sous-lots, ouvrages et métrés sur un seul écran. */
export default function ProjectWorksPage() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const view = params.get('vue') === 'metres' ? 'metres' : 'ouvrages';
  const backToNotebook = params.get('retour') === 'carnet';
  return <section className="space-y-4" aria-label="Ouvrages et quantités">
    <ProjectHero slim back={{ href: `/app/projects/${id}${backToNotebook ? '/existing-team' : ''}`, label: backToNotebook ? 'Retour au carnet privé' : 'Retour au chantier' }} photo={defaultProjectPhoto('construction')} title="Ouvrages et quantités" titleId="works-title" as="h1">Lots, sous-lots, ouvrages et métrés. Vos prix et métrés restent privés.</ProjectHero>
    <ProjectWorksTable projectId={id} initialView={view} />
  </section>;
}
