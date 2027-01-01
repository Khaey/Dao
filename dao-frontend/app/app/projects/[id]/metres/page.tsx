'use client';

import { Suspense } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import ProjectTakeoffs from '../../../../../components/takeoffs/ProjectTakeoffs';
import ProjectHero from '../../../../../components/project-tabs/ProjectHero';
import { defaultProjectPhoto } from '../../../../../../dao-backend/src/project-journey/hero';

/** Métrés du chantier (#560) : dimensions réelles → calcul justifié (#548) → validation → budget (#551). */
export default function ProjectTakeoffsPage() {
  return <Suspense fallback={null}><TakeoffsContent /></Suspense>;
}

function TakeoffsContent() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const planView = useSearchParams().get('vue') === 'plan';
  const setPlanView = (active: boolean) => router.replace(`/app/projects/${id}/metres${active ? '?vue=plan' : ''}`, { scroll: false });
  return <section className="space-y-4" aria-labelledby="takeoffs-title">
    <ProjectHero slim back={planView ? { onClick: () => setPlanView(false), label: 'Retour aux métrés' } : { href: `/app/projects/${id}?tab=travaux`, label: 'Retour au chantier' }} photo={defaultProjectPhoto('construction')} title={planView ? 'Métré sur plan' : 'Quantités (métrés)'} titleId="takeoffs-title" as="h1">{planView ? 'Indiquez l’échelle, tracez les surfaces et ajoutez les quantités en brouillon.' : 'Dimensions réelles, calcul justifié, corrections conservées.'}</ProjectHero>
    <ProjectTakeoffs projectId={id} planView={planView} onPlanViewChange={setPlanView} />
  </section>;
}
