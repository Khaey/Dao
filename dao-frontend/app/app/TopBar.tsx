'use client';

import Link from 'next/link';
import { Suspense } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { ChevronRight, CircleHelp } from 'lucide-react';
import NotificationShortcut from './NotificationShortcut';
import { buildBreadcrumb } from '../../../dao-backend/src/project-journey/breadcrumb';
import { useProjectTitle } from '../../lib/use-project-title';

/** Fil d'Ariane de la maquette validée : `Accueil › Chantier › Entrée`. Grand écran seulement ; vide pour le personnel D.A.O. */
function Breadcrumb() {
  const pathname = usePathname() ?? '';
  const tab = useSearchParams().get('tab');
  const id = /^\/app\/projects\/([0-9a-f-]{36})$/i.exec(pathname)?.[1] ?? '';
  const title = useProjectTitle(id);
  const crumbs = buildBreadcrumb(pathname, tab, title);
  if (crumbs.length === 0) return <div className="mr-auto" />;
  return <nav aria-label="Fil d’Ariane" className="mr-auto hidden min-w-0 lg:block">
    <ol className="flex min-w-0 items-center gap-1.5 text-sm text-black/55">
      {crumbs.map((crumb, index) => {
        const last = index === crumbs.length - 1;
        return <li key={`${index}-${crumb.label}`} className="flex min-w-0 items-center gap-1.5">
          {index > 0 && <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-black/30" />}
          {crumb.href && !last ? <Link href={crumb.href} className="truncate rounded px-1 font-medium transition hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal">{crumb.label}</Link>
            : <span aria-current={last ? 'page' : undefined} className={['truncate px-1', last ? 'font-bold text-ink' : ''].join(' ')}>{crumb.label}</span>}
        </li>;
      })}
    </ol>
  </nav>;
}

/** Desktop top bar: breadcrumb on the left, help and notifications on the right. On mobile the bell stays in the fixed header. */
export default function TopBar() {
  return <div className="contents lg:sticky lg:top-0 lg:z-30 lg:flex lg:h-14 lg:items-center lg:justify-end lg:gap-2 lg:border-b lg:border-black/5 lg:bg-sand/95 lg:px-10 lg:backdrop-blur print:hidden">
    <Suspense fallback={null}><Breadcrumb /></Suspense>
    <button type="button" onClick={() => window.dispatchEvent(new Event('dao:open-assistant'))}
      className="hidden min-h-11 items-center gap-2 rounded-control px-3 text-sm font-semibold text-black/60 transition hover:bg-white hover:text-teal focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal lg:inline-flex">
      <CircleHelp size={18} aria-hidden="true" />Aide
    </button>
    <NotificationShortcut />
  </div>;
}
