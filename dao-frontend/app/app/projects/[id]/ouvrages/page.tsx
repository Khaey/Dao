'use client';

import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import ProjectWorksTable from '../../../../../components/work-items/ProjectWorksTable';

/** #619 E1 — Ouvrages et quantités : lots, sous-lots, ouvrages et métrés sur un seul écran. */
export default function ProjectWorksPage() {
  const { id } = useParams<{ id: string }>();
  const view = useSearchParams().get('vue') === 'metres' ? 'metres' : 'ouvrages';
  return <section className="space-y-5" aria-label="Ouvrages et quantités">
    <Link href={`/app/projects/${id}`} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-teal hover:underline"><ChevronLeft size={16} aria-hidden="true" />Retour au chantier</Link>
    <ProjectWorksTable projectId={id} initialView={view} />
  </section>;
}
