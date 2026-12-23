import Link from 'next/link';
import ProjectHero from './project-tabs/ProjectHero';

/** Bandeau photo de la maquette 5 pour les pages de l'espace Client et Artisan, avec ses actions à droite. */
export function WorkspaceHeader({ photo, title, titleId, actions, children }: { photo: string; title: string; titleId: string; actions?: React.ReactNode; children?: React.ReactNode }) {
  return <ProjectHero dense row photo={photo} title={title} titleId={titleId} as="h1" aside={actions && <div className="flex flex-wrap gap-2">{actions}</div>}>{children}</ProjectHero>;
}

/** Action du bandeau : orange vif pour la principale, contour clair pour les autres. */
export function HeaderLink({ href, main = false, children }: { href: string; main?: boolean; children: React.ReactNode }) {
  return <Link href={href} className={`inline-flex min-h-10 items-center gap-1.5 rounded-field px-4 text-sm font-bold text-white transition ${main ? 'bg-vif hover:bg-teal' : 'border border-white/50 hover:bg-white/15'}`}>{children}</Link>;
}

/** Puce de vue ou de section : active en orange vif, sinon contour sable. */
export const chipClass = (active: boolean) => `inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-chip border px-3.5 text-sm font-semibold transition focus:outline-none focus-visible:ring-4 focus-visible:ring-teal/25 ${active ? 'border-vif bg-vif text-white' : 'border-deck-line bg-deck-card text-ink hover:bg-sand'}`;
