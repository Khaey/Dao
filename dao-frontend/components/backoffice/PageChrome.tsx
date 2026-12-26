import { Fragment } from 'react';
import Link from 'next/link';
import ProjectHero from '../project-tabs/ProjectHero';
import { Button } from '../ui';
import { cn } from '../../lib/utils';

type StaffGroup = 'Dossiers' | 'Relations' | 'Gouvernance' | 'Traçabilité' | 'Pilotage';
// Une photo par groupe du menu : le bandeau situe la page, comme le bandeau du chantier (maquette 5).
const groupPhoto: Record<StaffGroup, string> = {
  Pilotage: '/simulateur/construire.webp', Dossiers: '/simulateur/analyse.webp', Relations: '/simulateur/idee.webp',
  Gouvernance: '/simulateur/chantier.webp', Traçabilité: '/simulateur/chantier.webp',
};

// Shared chrome of the staff pages: breadcrumb, then the photo banner of mockup 5.
export function StaffHeader({ group, title, crumb, description, action, home = false, parents = [], photo, slim = false }: { group: StaffGroup; title: string; crumb?: string; description?: React.ReactNode; action?: React.ReactNode; /** Tableau de bord : racine du fil d’Ariane, donc sans fil. */ home?: boolean; /** Étapes entre le tableau de bord et la page de détail. */ parents?: Array<{ href: string; label: string }>; /** Photo propre au dossier affiché, sinon celle du groupe. */ photo?: string; /** Écran de gestion : une seule bande, pour que le tableau soit visible dès l’ouverture. */ slim?: boolean }) {
  // Mobile : le retour est dans le bandeau, qui commence en haut de l'écran ; le fil reste sur grand écran.
  const back = parents[parents.length - 1] ?? { href: '/app/dao', label: 'Tableau de bord' };
  return <div className={slim ? 'lg:space-y-3' : 'lg:space-y-5'}>
    {!home && <nav aria-label="Fil d’Ariane" className="hidden min-w-0 flex-wrap items-center gap-x-2 text-sm text-black/50 lg:flex"><Link href="/app/dao" className="font-semibold hover:text-teal">Tableau de bord</Link>{parents.map(parent => <Fragment key={parent.href}><span aria-hidden="true">/</span><Link href={parent.href} className="font-semibold hover:text-teal">{parent.label}</Link></Fragment>)}<span aria-hidden="true">/</span><span aria-current="page" className="min-w-0 max-w-full truncate">{crumb ?? title}</span></nav>}
    <ProjectHero dense={!slim} slim={slim} photo={photo ?? groupPhoto[group]} title={title} titleId="staff-page-title" as="h1" row aside={action} back={home ? undefined : { ...back, mobileOnly: true }}>{description}</ProjectHero>
  </div>;
}

// Bouton principal des pages Admin : orange vif de la maquette 5 (une classe fournie garde la main).
export function StaffButton({ className, ...props }: React.ComponentProps<typeof Button>) {
  return <Button className={cn('rounded-field bg-vif font-bold hover:bg-teal', className)} {...props} />;
}

// Sibling views of one domain (e.g. accounts vs. public profiles) shown as tabs instead of a stray link.
export function StaffTabs({ label, tabs, current }: { label: string; tabs: Array<{ href: string; label: string }>; current: string }) {
  return <nav aria-label={label} className="flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
    {tabs.map(tab => <Link key={tab.href} href={tab.href} aria-current={tab.href === current ? 'page' : undefined}
      className={['inline-flex min-h-10 shrink-0 items-center rounded-chip border px-3.5 text-sm font-semibold transition', tab.href === current ? 'border-vif bg-vif text-white' : 'border-deck-line bg-deck-card text-ink hover:bg-sand'].join(' ')}>{tab.label}</Link>)}
  </nav>;
}

export const professionalTabs = [
  { href: '/app/dao/professionals', label: 'Comptes et vérification' },
  { href: '/app/dao/professionals/dossiers', label: 'Fiches et médias' },
  { href: '/app/dao/professionals/assurances', label: 'Assurances' },
];

// The email outbox is admin-only in the RPC, so these tabs are shown to the Admin only.
export const historyTabs = [
  { href: '/app/dao/history', label: 'Journal des actions' },
  { href: '/app/dao/history/emails', label: 'Emails de suivi' },
];
