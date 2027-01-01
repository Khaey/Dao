'use client';

import Link from 'next/link';
import { releasePhone } from '../../lib/phone';
import { Suspense, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ChevronDown, ChevronRight, CircleHelp, Home, Languages, LogOut, Mail, MessageCircle, Settings, UserRound } from 'lucide-react';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { noteDeliberateSignOut } from '../../lib/session-return';
import { useUnreadCounts } from '../../lib/unread-store';
import LanguageSwitch from '../../components/i18n/LanguageSwitch';
import NotificationShortcut from './NotificationShortcut';
import { buildBreadcrumb } from '../../../dao-backend/src/project-journey/breadcrumb';
import { PROJECT_HERO } from '../../../dao-backend/src/project-journey/hero';
import { resolveProjectTab } from '../../../dao-backend/src/project-journey/navigation';
import { useProjectTitle } from '../../lib/use-project-title';

/** Fil d'Ariane de la maquette validée : `Accueil › Chantier › Entrée`. Grand écran seulement ; vide pour le personnel D.A.O. */
function Breadcrumb() {
  const pathname = usePathname() ?? '';
  const params = useSearchParams();
  const tab = params.get('tab');
  const id = /^\/app\/projects\/([0-9a-f-]{36})(?:\/(?:metres|ouvrages))?$/i.exec(pathname)?.[1] ?? '';
  const title = useProjectTitle(id);
  const base = buildBreadcrumb(pathname, tab, title, params.get('vue') === 'plan');
  // Maquette 5 : sur un écran de chantier dont le titre diffère de l'entrée (Travaux), le titre de l'écran termine le fil.
  const pageTitle = id && !pathname.endsWith('/metres') && !pathname.endsWith('/ouvrages') ? PROJECT_HERO[resolveProjectTab(tab) ?? 'today'].title : null;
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
  const [invited, setInvited] = useState(false);
  const { support } = useUnreadCounts();
  const supportUnread = personal ? support : 0;
  useEffect(() => {
    const supabase = supabaseBrowser();
    void supabase.auth.getSession().then(async ({ data }) => {
      setEmail(data.session?.user.email ?? '');
      if (!data.session) return;
      const { data: rows } = await supabase.from('user_roles').select('role').eq('user_id', data.session.user.id);
      const roles = ((rows ?? []) as { role: string }[]).map(row => row.role);
      const works = roles.includes('client') || roles.includes('contractor');
      setInvited(works);
      setPersonal(!roles.some(role => role === 'dao_admin' || role === 'dao_reviewer') && (works || roles.includes('engineering') || roles.includes('supplier')));
    }).catch(() => setEmail(''));
  }, []);
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown); document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  async function signOut() { noteDeliberateSignOut(); await releasePhone(); await supabaseBrowser().auth.signOut(); router.replace('/auth/login'); }
  const item = 'group flex min-h-12 w-full items-center gap-3 rounded-xl px-2.5 text-left text-[14.5px] font-medium text-ink hover:bg-deck-closed';
  const chip = 'flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FFE3CF] text-vif';
  return <div ref={root} className="relative hidden lg:block">
    <button type="button" aria-label="Menu du profil" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(v => !v)} className="inline-flex items-center gap-1.5 rounded-full p-0.5 pr-1.5 hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal">
      <span aria-hidden="true" className="relative flex h-9 w-9 items-center justify-center rounded-full bg-ink text-xs font-bold text-white">{email.slice(0, 1).toUpperCase() || 'D'}{supportUnread > 0 && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-sand bg-vif" />}</span><ChevronDown size={16} aria-hidden="true" className="text-ink/60" />
    </button>
    {open && <div role="group" aria-label="Profil" className="absolute right-0 top-12 z-50 w-[300px] overflow-hidden rounded-2xl border border-t-4 border-deck-line border-t-vif bg-deck-card p-2 shadow-[0_18px_40px_rgba(20,33,31,.18)]">
      <div className="relative flex items-center gap-3 overflow-hidden px-2.5 pb-3 pt-2.5">
        <span aria-hidden="true" className="pointer-events-none absolute -right-8 -top-10 h-24 w-24 rounded-full border border-deck-arc/35" />
        <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink text-sm font-bold text-white">{email.slice(0, 1).toUpperCase() || 'D'}</span>
        <p className="min-w-0"><span className="block text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5E584F]">Mon espace</span><span className="sr-only">Connecté en tant que </span><span className="block truncate text-sm font-bold text-ink">{email}</span></p>
      </div>
      <div className="border-t border-deck-line pt-1.5">
        <Link href="/app/profile" className={item}><span className={chip}><UserRound size={17} aria-hidden="true" /></span>Mon profil</Link>
        {personal && invited && <Link href="/app/invitations" className={item}><span className={chip}><Mail size={17} aria-hidden="true" /></span>Mes invitations</Link>}
        {personal && <Link href="/app/messages" className={item}><span className={chip}><MessageCircle size={17} aria-hidden="true" /></span>Messages & Assistance{supportUnread > 0 && <span className="ml-auto rounded-full bg-clay px-2 py-0.5 text-xs font-bold text-white">{supportUnread}<span className="sr-only"> réponse{supportUnread > 1 ? 's' : ''} de D.A.O. non lue{supportUnread > 1 ? 's' : ''}</span></span>}</Link>}
        <Link href="/app/settings" className={item}><span className={chip}><Settings size={17} aria-hidden="true" /></span>Paramètres</Link>
        {personal && <LanguageSwitch className={item} icon={<span className={chip}><Languages size={17} aria-hidden="true" /></span>} />}
      </div>
      <div className="mt-1.5 border-t border-deck-line pt-1.5">
        <button type="button" onClick={() => void signOut()} className="flex min-h-12 w-full items-center gap-3 rounded-xl px-2.5 text-left text-[14.5px] font-semibold text-[#D93A2B] hover:bg-[#FCE9E6]"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FCE9E6]"><LogOut size={17} aria-hidden="true" /></span>Déconnexion</button>
      </div>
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
