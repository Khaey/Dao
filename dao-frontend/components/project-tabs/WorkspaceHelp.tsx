'use client';

import { CircleHelp } from 'lucide-react';

/** Aide dans le flux de l’en-tête : jamais superposée au contenu ni à la navigation. */
export default function WorkspaceHelp() {
  return <button type="button" data-workspace-help aria-label="Aide D.A.O." title="Aide D.A.O."
    className="inline-flex min-h-11 items-center gap-1.5 rounded-field bg-white px-3 text-sm font-semibold text-ink shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white lg:hidden print:hidden"
    onClick={() => window.dispatchEvent(new Event('dao:open-assistant'))}>
    <CircleHelp size={19} aria-hidden="true" />Aide
  </button>;
}
