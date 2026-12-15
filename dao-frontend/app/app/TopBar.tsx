'use client';

import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ChevronDown, ChevronRight, CircleHelp, Home, LogOut, Mail, MessageCircle, Settings, UserRound } from 'lucide-react';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { noteDeliberateSignOut } from '../../lib/session-return';
import { onUnreadChanged } from '../../lib/unread-events';
import NotificationShortcut from './NotificationShortcut';
import { buildBreadcrumb } from '../../../dao-backend/src/project-journey/breadcrumb';
import { PROJECT_HERO } from '../../../dao-backend/src/project-journey/hero';
import { resolveProjectTab } from '../../../dao-backend/src/project-journey/navigation';
import { useProjectTitle } from '../../lib/use-project-title';

/** Fil d'Ariane de la maquette validée : `Accueil › Chantier › Entrée`. Grand écran seulement ; vide pour le personnel D.A.O. */
function Breadcrumb() {
  const pathname = usePathname() ?? '';
  const tab = useSearchParams().get('tab');
  const id = /^\/app\/projects\/([0-9a-f-]{36})$/i.exec(pathname)?.[1] ?? '';
  const title = useProjectTitle(id);
  const base = buildBreadcrumb(pathname, tab, title);
  // Maquette 5 : sur un écran de chantier dont le titre diffère de l'entrée (Travaux), le titre de l'écran termine le fil.
  const pageTitle = id ? PROJECT_HERO[resolveProjectTab(tab) ?? 'today'].title : null;
  const crumbs = pageTitle && base.length > 0 && pageTitle !== base[base.length - 1].label ? [...base, { label: pageTitle }] : base;
  if (crumbs.length === 0) return <div className="mr-auto" />;
  return <nav aria-label="Fil d’Ariane" className="mr-auto hidden min-w-0 lg:block">
    <ol className="flex min-w-0 items-center gap-1.5 text-[15px] text-black/55">
      {crumbs.map((crumb, index) => {
        const last = index === crumbs.length - 1;
        const home = index === 0 && crumb.label === 'Accueil';
        return <li key={`${index}-${crumb.label}`} className="flex min-w-0 items-center gap-1.5">
          {index > 0 && <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-black/30" />}
          {crumb.href && !last ? <Link href={crumb.href} aria-label={home ? 'Accueil' : undefined} className="truncate rounded px-1 font-medium transition hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal">{home ? <Home size={16} aria-hidden="true" /> : crumb.label}</Link>
            : <span aria-current={last ? 'page' : undefined} className={['truncate px-1', last ? 'font-bold text-ink' : ''].join(' ')}>{crumb.label}</span>}
        </li>;
      })}
    </ol>
  </nav>;
}


/** Maquette 5 : l'identité (profil, paramètres, déconnexion) vit dans une fenêtre sous l'avatar, en haut à droite. Grand écran seulement. */
function ProfileMenu() {
  const router = useRouter();
  const pathname = usePathname();
  const [email, setEmail] = useState('');
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const [personal, setPersonal] = useState(false);
  const [supportUnread, setSupportUnread] = useState(0);
  useEffect(() => {
    const supabase = supabaseBrowser();
    void supabase.auth.getSession().then(async ({ data }) => {
      setEmail(data.session?.user.email ?? '');
      if (!data.session) return;
      const { data: rows } = await supabase.from('user_roles').select('role').eq('user_id', data.session.user.id);
      const roles = ((rows ?? []) as { role: string }[]).map(row => row.role);
      setPersonal(!roles.some(role => role === 'dao_admin' || role === 'dao_reviewer') && (roles.includes('client') || roles.includes('contractor')));
    }).catch(() => setEmail(''));
  }, []);
  useEffect(() => {
    if (!personal) return;
    let active = true;
    const refresh = () => void import('../../lib/support-client').then(({ supportAvailability }) => supportAvailability())
      .then(result => { if (active) setSupportUnread(result.state === 'available' ? result.summary.unread : 0); }).catch(() => undefined);
    refresh();
    const stop = onUnreadChanged(refresh);
    return () => { active = false; stop(); };
  }, [personal, pathname]);
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown); document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  async function signOut() { noteDeliberateSignOut(); await supabaseBrowser().auth.signOut(); router.replace('/auth/login'); }
  const item = 'flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium text-ink/80 hover:bg-sand hover:text-ink';
  return <div ref={root} className="relative hidden lg:block">
    <button type="button" aria-label="Menu du profil" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(v => !v)} className="inline-flex items-center gap-1.5 rounded-full p-0.5 pr-1.5 hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal">
      <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-full bg-ink text-xs font-bold text-white">{email.slice(0, 1).toUpperCase() || 'D'}</span><ChevronDown size={16} aria-hidden="true" className="text-ink/60" />
    </button>
    {open && <div role="group" aria-label="Profil" className="absolute right-0 top-12 z-50 w-60 rounded-xl border border-[#e7ded2] bg-white p-1.5 shadow-xl">
      <p className="truncate px-3 py-2 text-xs text-ink/55"><span className="sr-only">Connecté en tant que </span>{email}</p>
      <Link href="/app/profile" className={item}><UserRound size={17} aria-hidden="true" />Mon profil</Link>
      {personal && <Link href="/app/invitations" className={item}><Mail size={17} aria-hidden="true" />Mes invitations</Link>}
      {personal && <Link href="/app/messages" className={item}><MessageCircle size={17} aria-hidden="true" />Messages & Assistance{supportUnread > 0 && <span className="ml-auto rounded-full bg-clay px-2 py-0.5 text-xs font-bold text-white">{supportUnread}<span className="sr-only"> réponse{supportUnread > 1 ? 's' : ''} de D.A.O. non lue{supportUnread > 1 ? 's' : ''}</span></span>}</Link>}
      <Link href="/app/settings" className={item}><Settings size={17} aria-hidden="true" />Paramètres</Link>
      <button type="button" onClick={() => void signOut()} className={item}><LogOut size={17} aria-hidden="true" />Déconnexion</button>
    </div>}
  </div>;
}

/** Desktop top bar: breadcrumb on the left, help and notifications on the right. On mobile the bell stays in the fixed header. */
export default function TopBar() {
  return <div className="contents lg:sticky lg:top-0 lg:z-30 lg:flex lg:h-14 lg:items-center lg:justify-end lg:gap-2 lg:border-b lg:border-black/5 lg:bg-sand/60 lg:px-10 lg:backdrop-blur-md print:hidden">
    <Suspense fallback={null}><Breadcrumb /></Suspense>
    <button type="button" onClick={() => window.dispatchEvent(new Event('dao:open-assistant'))}
      className="hidden min-h-11 items-center gap-2 rounded-control px-3 text-sm font-semibold text-black/60 transition hover:bg-white hover:text-teal focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal lg:inline-flex">
      <CircleHelp size={18} aria-hidden="true" />Aide
    </button>
    <NotificationShortcut />
    <ProfileMenu />
  </div>;
}
