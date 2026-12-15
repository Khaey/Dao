'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import WeeklyReport from '../../../../../components/execution-native/WeeklyReport';

/** Rapport de situation hebdomadaire du chantier (#619 C8), imprimable en PDF. */
export default function ProjectWeeklyReportPage() {
  const { id } = useParams<{ id: string }>();
  return <section className="space-y-5" aria-labelledby="report-title">
    <Link href={`/app/projects/${id}`} data-print-hide className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-teal hover:underline"><ChevronLeft size={16} aria-hidden="true" />Retour au chantier</Link>
    <header>
      <p className="text-xs font-bold uppercase tracking-[0.16em] text-teal">Chantier</p>
      <h1 id="report-title" className="mt-1 text-[1.75rem] font-bold leading-tight tracking-tight text-ink sm:text-3xl">Rapport de situation</h1>
    </header>
    <WeeklyReport projectId={id} />
  </section>;
}
