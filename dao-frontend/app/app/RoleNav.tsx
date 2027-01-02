'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Activity, BadgeCheck, Landmark, ChevronDown, Languages, Menu, Smartphone, X, LayoutDashboard, FolderKanban, HardHat, Megaphone, LogOut, Mail, ReceiptText, MessageCircle, UserRound, Bell, FileSignature, FileText, Settings, Star, LifeBuoy, ClipboardCheck, Contact, History, Inbox, Hammer, CalendarDays, Wallet, Camera, Users, ShieldCheck, UserCog, BookOpen, Calculator, Eye, BadgeDollarSign, DraftingCompass, Truck, type LucideIcon } from 'lucide-react';
import { mobileBarTabs, PRIMARY_PROJECT_TABS, PROJECT_TABS, SECONDARY_PROJECT_TABS, projectTabSlug, resolveProjectTab, type ProjectTab } from '../../../dao-backend/src/project-journey/navigation';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { announceWorkspaceChange } from '../../lib/workspace-events';
import { useProjectTitle } from '../../lib/use-project-title';
import { screenName } from '../../../dao-backend/src/project-journey/breadcrumb';
import { useClosedProjectTabs, useDecisionNavigationCount, useFoldedProjectTabs } from '../../components/project-tabs/decision-navigation';
import { isDaoStaff, type AppRole } from '../../lib/roles';
import { useUnreadCounts } from '../../lib/unread-store';
import { useUnreadTotal } from './NotificationShortcut';
import { isDemo, releasePhone } from '../../lib/phone';
import LanguageSwitch from '../../components/i18n/LanguageSwitch';
import ProjectSidebarCard from './ProjectSidebarCard';
import { expiredSessionLoginUrl, noteDeliberateSignOut, wasDeliberateSignOut } from '../../lib/session-return';

export const projectTabIcons: Record<ProjectTab, LucideIcon> = { today: LayoutDashboard, decisions: Inbox, works: Hammer, planning: CalendarDays, budget: Wallet, proofs: Camera, team: Users, documents: FileText, history: History, consultation: ShieldCheck };

const CHANTIER_PATH = /^\/app\/projects\/([0-9a-f-]{36})$/i;
const NATIVE_FOLLOW_PATH = /^\/app\/native-execution\/([0-9a-f-]{36})$/i;
const CARNET_PATH = /^\/app\/carnet\/([0-9a-f-]{36})$/i;
const nativeSectionTabs: Record<string, ProjectTab | 'dashboard'> = {
  planning: 'planning', journal: 'proofs', metres: 'works', perimetre: 'works',
  choix: 'decisions', versements: 'dashboard', reception: 'planning', documents: 'documents', conditions: 'budget',
};
const nativeProjectTab = (section: string | null): ProjectTab | 'dashboard' => nativeSectionTabs[section ?? 'planning'] ?? 'planning';
/** Décision d'Ahmed (13/12/2026) : un seul menu en arborescence ; le chantier ouvert se déplie sous « Mes chantiers », son nom est sa synthèse. */
function ProjectTree({ pathname, onNavigate, dark = false, unfolded = false }: { pathname: string; onNavigate: () => void; dark?: boolean; unfolded?: boolean }) {
  const search = useSearchParams();
  const tab = search.get('tab');
  const followUp = NATIVE_FOLLOW_PATH.exec(pathname);
  const match = CHANTIER_PATH.exec(pathname) ?? followUp;
  const id = match?.[1] ?? '';
  const decisionCount = useDecisionNavigationCount(id);
  const closed = useClosedProjectTabs(id);
  const folded = useFoldedProjectTabs(id);
  const title = useProjectTitle(id);
  if (!match) return null;
  const nativeSection = followUp ? search.get('section') : null;
  const current = followUp ? nativeProjectTab(nativeSection) : resolveProjectTab(tab) ?? 'today';
  const origin = search.get('from') === 'dao' ? '&from=dao' : '';
  const href = (entry: ProjectTab) => `/app/projects/${id}?tab=${projectTabSlug(entry)}${origin}`;
  const lot = followUp ? search.get('lot') : null;
  const paymentQuery = new URLSearchParams({ section: 'versements' });
  if (lot) paymentQuery.set('lot', lot);
  if (origin) paymentQuery.set('from', 'dao');
  const paymentsHref = `/app/native-execution/${id}?${paymentQuery.toString()}`;
  const visible = PROJECT_TABS.map(entry => entry.id).filter(entry => !closed.includes(entry));
  return <ProjectTreeView {...{ title, current, decisionCount, href, paymentsHref, paymentsCurrent: Boolean(followUp && nativeSection === 'versements'), native: !!followUp, onNavigate, dark, visible, folded: unfolded || dark ? undefined : folded }} key={id} />;
}

export function ProjectTreeView({ title, current, decisionCount, href, paymentsHref, paymentsCurrent = false, native = false, onNavigate, visible, folded, dark = false }: {
  title?: string | null; current: ProjectTab | 'dashboard'; decisionCount: number | null;
  href: (entry: ProjectTab) => string; paymentsHref?: string; paymentsCurrent?: boolean; native?: boolean;
  onNavigate: (event: React.MouseEvent<HTMLAnchorElement>, entry: ProjectTab) => void;
  visible?: readonly ProjectTab[];
  /** Entrées rangées sous « Plus » ; celle qui est ouverte reste toujours affichée. */
  folded?: readonly ProjectTab[];
  dark?: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const cls = (on: boolean, nested: boolean) => ['flex min-h-11 items-center gap-3 rounded-control py-2.5 pr-3 text-[15px] transition', nested ? (on ? 'pl-3 lg:-ml-7 lg:pl-10' : 'pl-3') : 'px-3', on ? 'bg-vif font-semibold text-white lg:rounded-xl shadow-[0_8px_18px_rgba(242,107,29,.35)]' : dark ? 'font-medium text-white/70 hover:bg-white/5 hover:text-white' : 'font-medium text-ink/75 hover:bg-white hover:text-ink'].join(' ');
  const dot = (on: boolean) => on ? <span aria-hidden="true" className="ml-auto h-2 w-2 shrink-0 rounded-full bg-white" /> : null;
  const link = (entry: { id: ProjectTab; label: string }) => {
    if (visible && !visible.includes(entry.id)) return null;
    const Icon = projectTabIcons[entry.id]; const on = current === entry.id;
    return <Link key={entry.id} href={href(entry.id)} scroll={false} onClick={event => onNavigate(event, entry.id)} aria-current={on ? 'page' : undefined} className={cls(on, true)}>
      <Icon size={19} strokeWidth={1.8} className="shrink-0" aria-hidden="true" /><span>{entry.label}</span>{entry.id !== 'decisions' && dot(on)}{entry.id === 'decisions' && (decisionCount === null || decisionCount > 0) && <span data-testid="decision-navigation-count" className={`ml-auto rounded-full px-1.5 py-0.5 text-xs font-bold tabular-nums ${dark ? 'bg-white/15' : 'bg-ink/[0.06]'}`} aria-label={decisionCount === null ? 'Nombre de décisions non confirmé' : undefined}>{decisionCount === null ? '—' : decisionCount}</span>}</Link>;
  };
  const later = PROJECT_TABS.filter(entry => entry.id !== 'today' && entry.id !== current && folded?.includes(entry.id) && (!visible || visible.includes(entry.id)));
  const now = (entry: { id: ProjectTab }) => entry.id !== 'today' && !later.some(item => item.id === entry.id);
  const paymentLink = paymentsHref && (native
        ? <a href={paymentsHref} onClick={event => onNavigate(event, 'budget')} aria-current={paymentsCurrent ? 'page' : undefined} data-testid="project-payments-link" className={cls(paymentsCurrent, true)}><Wallet size={19} strokeWidth={1.8} className="shrink-0" aria-hidden="true" /><span>Paiements</span>{dot(paymentsCurrent)}</a>
        : <Link href={paymentsHref} scroll={false} onClick={event => onNavigate(event, 'budget')} aria-current={paymentsCurrent ? 'page' : undefined} data-testid="project-payments-link" className={cls(paymentsCurrent, true)}><Wallet size={19} strokeWidth={1.8} className="shrink-0" aria-hidden="true" /><span>Paiements</span>{dot(paymentsCurrent)}</Link>);
  const synthesis = current === 'today';
  return <><div role="group" aria-label="Ce chantier" className={`ml-3 border-l pl-2 ${dark ? 'border-white/15' : 'border-black/10'}`}>
    <Link href={href('today')} scroll={false} onClick={event => onNavigate(event, 'today')} data-testid="project-synthesis-link" aria-current={synthesis ? 'page' : undefined} className={cls(synthesis, true)}>
      <span className="min-w-0 flex-1 truncate font-bold">{title || 'Ce chantier'}</span></Link>
    <div className="space-y-1 pl-2">{PRIMARY_PROJECT_TABS.filter(now).map(link)}
      {(native || !folded) && paymentLink}
    </div>
    <div className={`mt-1 space-y-1 border-t pl-2 pt-1 ${dark ? 'border-white/10' : 'border-black/5'}`}>{SECONDARY_PROJECT_TABS.filter(now).map(link)}
      {showAll && later.map(link)}
      {later.length > 0 && <button type="button" aria-expanded={showAll} onClick={() => setShowAll(value => !value)} className={cls(false, true) + ' w-full'}><ChevronDown size={19} strokeWidth={1.8} className={`shrink-0 transition ${showAll ? 'rotate-180' : ''}`} aria-hidden="true" /><span>{showAll ? 'Moins' : 'Plus'}</span></button>}</div>
  </div>{!native && folded && paymentsHref && (showAll || paymentsCurrent) && <div className="ml-3 border-l pl-4">{paymentLink}</div>}</>;
}

/** Barre du bas façon application (mobile) : entrées du chantier ouvert, sinon entrées générales ; « Plus » ouvre le menu complet. */
function MobileTabBar({ pathname, staff, client, engineer, supplier, menuOpen, onMore }: { pathname: string; staff: boolean; client: boolean; engineer: boolean; supplier: boolean; menuOpen: boolean; onMore: () => void }) {
  const search = useSearchParams();
  const tab = search.get('tab');
  // Le carnet du Client reste dans son chantier ; un Artisan titulaire n'est pas toujours membre du chantier.
  const carnet = client ? CARNET_PATH.exec(pathname) : null;
  const followUp = NATIVE_FOLLOW_PATH.exec(pathname);
  const match = CHANTIER_PATH.exec(pathname) ?? carnet ?? followUp;
  const id = match?.[1] ?? '';
  const decisionCount = useDecisionNavigationCount(id);
  const closed = useClosedProjectTabs(id);
  const folded = useFoldedProjectTabs(id);
  const unread = useUnreadTotal();
  const current = carnet ? 'proofs' : followUp ? nativeProjectTab(search.get('section')) : resolveProjectTab(tab) ?? 'today';
  type Item = { key: string; label: string; href: string; icon: LucideIcon; on: boolean; badge?: number | null };
  const items: Item[] = match
    ? mobileBarTabs([...closed, ...folded]).map(key => ({ key, label: key === 'today' ? 'Synthèse' : PROJECT_TABS.find(entry => entry.id === key)!.label, href: `/app/projects/${id}?tab=${projectTabSlug(key)}`, icon: projectTabIcons[key], on: current === key, badge: key === 'decisions' ? decisionCount : undefined }))
    : [
      { key: 'home', label: 'Accueil', href: '/app', icon: LayoutDashboard, on: pathname === '/app' },
      ...(engineer ? [
        { key: 'projects', label: 'Mes chantiers', href: '/app/engineering/mandates', icon: FolderKanban, on: pathname === '/app/engineering/mandates' },
        { key: 'controls', label: 'Contrôles', href: '/app/engineering/controls', icon: ClipboardCheck, on: pathname === '/app/engineering/controls' },
      ] : supplier ? [
        { key: 'requests', label: 'Demandes', href: '/app/fournisseur/demandes', icon: Inbox, on: pathname.startsWith('/app/fournisseur/demandes') },
        { key: 'orders', label: 'Commandes', href: '/app/fournisseur/commandes', icon: Truck, on: pathname.startsWith('/app/fournisseur/commandes') },
      ] : [
      { key: 'projects', label: 'Mes chantiers', href: '/app/projects', icon: FolderKanban, on: pathname === '/app/projects' || pathname.startsWith('/app/projects/') },
      { key: 'messages', label: 'Messages', href: '/app/messages', icon: MessageCircle, on: pathname.startsWith('/app/messages') },
      ]),
    ];
  if (staff && !match) return null;
  const more = match ? !items.some(item => item.on) : false;
  return <MobileNavigation items={items} more={more} unread={unread} chantier={!!match} menuOpen={menuOpen} onMore={onMore} />;
}

export function MobileNavigation({ items, more, unread, chantier, menuOpen, onMore, select }: {
  items: { key: string; label: string; href: string; icon: LucideIcon; on: boolean; badge?: number | null }[];
  more: boolean; unread: number; chantier: boolean; menuOpen: boolean; onMore: () => void; select?: (index: number) => void;
}) {
  const base = 'relative flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-semibold transition';
  return <nav aria-label={chantier ? 'Navigation du chantier' : 'Navigation principale'} data-testid="mobile-tab-bar" className="fixed inset-x-0 bottom-0 z-40 border-t border-black/10 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
    <div className="mx-auto flex max-w-xl items-stretch">
      {items.map((item, index) => { const Icon = item.icon; return <Link key={item.key} href={item.href} onClick={select ? event => { event.preventDefault(); select(index); } : undefined} scroll={false} aria-current={item.on ? 'page' : undefined} className={[base, item.on ? 'text-teal' : 'text-black/55'].join(' ')}>
        <span className="relative"><Icon size={21} strokeWidth={item.on ? 2.2 : 1.8} aria-hidden="true" />{item.badge !== undefined && (item.badge === null || item.badge > 0) && <span data-testid={item.key === 'decisions' ? 'decision-navigation-count' : undefined} className="absolute -right-2.5 -top-1.5 min-w-4 rounded-full bg-vif px-1 text-center text-[10px] font-bold leading-4 text-ink">{item.badge === null ? '—' : item.badge}</span>}</span>
        <span className="max-w-full truncate">{item.label}</span></Link>; })}
      <button type="button" onClick={onMore} aria-haspopup="dialog" aria-expanded={menuOpen} className={[base, more || menuOpen ? 'text-teal' : 'text-black/55'].join(' ')}><span className="relative"><Menu size={21} strokeWidth={1.8} aria-hidden="true" />{unread > 0 && <span aria-hidden="true" className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-clay" />}</span><span>Plus</span></button>
    </div>
  </nav>;
}

/** En-tête mobile : nom de l'écran courant à côté du logo (maquette validée). */
function MobileScreenName({ pathname, fallback, staff }: { pathname: string; fallback: string; staff: boolean }) {
  const search = useSearchParams();
  const tab = search.get('tab');
  const name = staff ? '' : NATIVE_FOLLOW_PATH.test(pathname)
    ? ({ planning: 'Suivi du chantier', journal: 'Carnet de chantier', metres: 'Quantités réalisées', perimetre: 'Modifications des travaux', choix: 'Choix du Client', versements: 'Paiements', reception: 'Réception', documents: 'Documents', conditions: 'Conditions et échéances' } as Record<string, string>)[search.get('section') ?? 'planning'] ?? 'Suivi du chantier'
    : screenName(pathname, tab);
  return <span className={staff ? 'block truncate text-[10px] font-semibold text-black/55' : 'min-w-0 truncate text-sm font-medium text-black/55'}>{name || fallback}</span>;
}

export default function RoleNav() {
  const router = useRouter();
  const pathname = usePathname();
  const [roles, setRoles] = useState<AppRole[]>([]);
  const [email, setEmail] = useState('');
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menuPanel = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [ready, setReady] = useState(false);
  const [workspace, setWorkspace] = useState<'client'|'contractor'>('client');
  const [switching, setSwitching] = useState(false);
  const [subscriptions, setSubscriptions] = useState(false);

  useEffect(() => {
    const supabase = supabaseBrowser();
    let active = true;
    let authReloadTimer: ReturnType<typeof setTimeout> | null = null;
    const load = async (knownSession?: Awaited<ReturnType<typeof supabase.auth.getSession>>['data']['session']) => {
      const data = knownSession === undefined ? (await supabase.auth.getSession()).data : { session: knownSession };
      if (!active) return;
      if (!data.session && knownSession === undefined) {
        // A transient storage/refresh hiccup must not look like an expiry: confirm once before leaving.
        await new Promise(resolve => setTimeout(resolve, 600));
        if (!active) return;
        const retry = (await supabase.auth.getSession()).data;
        if (retry.session) { void load(retry.session); return; }
      }
      // Sans réseau, une session à renouveler n'est pas perdue : le carnet reste ouvert et la lecture reprend au retour du réseau.
      if (!data.session && !navigator.onLine) { window.addEventListener('online', () => { if (active) void load(); }, { once: true }); return; }
      if (!data.session) { setRoles([]);setEmail('');setReady(false);router.replace(wasDeliberateSignOut() ? '/auth/login' : expiredSessionLoginUrl(window.location.pathname + window.location.search));return; }
      const userId=data.session.user.id;
      setReady(false);setRoles([]);setEmail(data.session.user.email ?? '');
      const [{ data: roleRows, error: rolesError }, { data: profile, error: profileError }] = await Promise.all([
        supabase.from('user_roles').select('role').eq('user_id', userId),
        supabase.from('profiles').select('last_workspace').eq('user_id', userId).maybeSingle(),
      ]);
      if (!active) return;
      const current=(await supabase.auth.getSession()).data.session?.user.id;
      if(current!==userId)return;
      if (rolesError || profileError) {
        // Serveur lent ou injoignable : un menu sans rôle serait faux. On relit plus tard.
        authReloadTimer ??= setTimeout(() => { authReloadTimer = null; void load(); }, 10_000);
        return;
      }
      setRoles((roleRows ?? []).map((row: { role: AppRole }) => row.role));
      setWorkspace(profile?.last_workspace === 'contractor' ? 'contractor' : 'client');
      setReady(true);
    };
    void load();
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      // Supabase API calls made synchronously from this callback can deadlock
      // the auth client and swallow the next cross-tab identity event.
      if (authReloadTimer) clearTimeout(authReloadTimer);
      authReloadTimer = setTimeout(() => {
        authReloadTimer = null;
        void load(session);
      }, 0);
    });
    return () => {
      active = false;
      if (authReloadTimer) clearTimeout(authReloadTimer);
      subscription.subscription.unsubscribe();
    };
  }, [router]);

  useEffect(() => { setOpen(false); }, [pathname]);
  // Unread D.A.O. support replies (Client/Artisan). Silent when the support API is not deployed or fails.
  const supportUser = ready && !roles.some(role => role === 'dao_admin' || role === 'dao_reviewer') && (roles.includes('client') || roles.includes('contractor') || roles.includes('engineering') || roles.includes('supplier'));
  // Abonnements éteints ou sans objet pour cette personne : aucune entrée de menu.
  useEffect(() => {
    if (!supportUser) return;
    let active = true;
    void supabaseBrowser().rpc('subscription_menu_v1').then(({ data }: { data: unknown }) => { if (active) setSubscriptions(data === true); });
    return () => { active = false; };
  }, [supportUser]);
  const { support } = useUnreadCounts();
  const supportUnread = supportUser ? support : 0;


  useLayoutEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButton.current?.focus();
    const desktop = window.matchMedia('(min-width: 1024px)');
    const closeOnDesktop = () => { if (desktop.matches) setOpen(false); };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); setOpen(false); return; }
      if (event.key !== 'Tab') return;
      const controls = Array.from(menuPanel.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])') ?? [])
        .filter(element => element.tabIndex >= 0 && element.getClientRects().length > 0);
      const first = controls[0], last = controls[controls.length - 1];
      if (!first || !last) return;
      if (!menuPanel.current?.contains(document.activeElement)) {
        event.preventDefault(); first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first.focus();
      }
    };
    desktop.addEventListener('change', closeOnDesktop);
    closeOnDesktop();
    document.addEventListener('keydown', onKeyDown);
    return () => {
      desktop.removeEventListener('change', closeOnDesktop);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      menuButton.current?.focus();
    };
  }, [open]);

  async function signOut() { noteDeliberateSignOut(); await releasePhone(); await supabaseBrowser().auth.signOut(); router.replace('/auth/login'); }
  async function switchWorkspace(next:'client'|'contractor') { setSwitching(true); const {error}=await supabaseBrowser().rpc('set_my_workspace',{p_workspace:next}); if(!error){setWorkspace(next);setOpen(false);announceWorkspaceChange();router.push('/app');router.refresh()} setSwitching(false); }
  const has = (role: AppRole) => roles.includes(role);
  const staff = isDaoStaff(roles);
  const homeHref = staff ? '/app/dao' : '/app';
  const unread = useUnreadTotal();
  // Sans personnel D.A.O. : en-tête sobre + barre du bas ; la cloche flottante est alors masquée sur mobile (CSS) et reprise dans « Plus ».
  useEffect(() => {
    if (!ready) return;
    if (staff) delete document.documentElement.dataset.chrome; else document.documentElement.dataset.chrome = 'tabbar';
    return () => { delete document.documentElement.dataset.chrome; };
  }, [ready, staff]);
  const active = (href: string) => href==='/app/projects' && CHANTIER_PATH.test(pathname) ? false : href==='/app/artisan'
    ? pathname===href||pathname.startsWith('/app/artisan/publications/')
    : href==='/app/contracts' && /^\/app\/awards\/[^/]+\/contrat$/.test(pathname) ? true
    : pathname === href || (!['/app', '/app/dao'].includes(href) && pathname.startsWith(`${href}/`));
  // Architecte / Bureau d'études (#1014) : son menu ne contient pas d'appels d'offres. Un compte qui est aussi Client ou Artisan garde son menu.
  const engineer = !staff && has('engineering') && !has('client') && !has('contractor');
  // Fournisseur / Loueur (#1088) : ni chantiers, ni appels d'offres ; il ne voit que ce qu'on lui demande.
  const supplier = !staff && has('supplier') && !has('client') && !has('contractor');
  // Staff links are grouped by intent: Admin governs the platform, Gestionnaire moves dossiers forward.
  const admin = has('dao_admin');
  const links: Array<{ href: string; label: string; icon: LucideIcon; show: boolean; group?: string }> = [
    { href: '/app', label: 'Tableau de bord', icon: LayoutDashboard, show: !staff && (has('client') || has('contractor') || engineer || supplier) },
    { href: '/app/engineering/mandates', label: 'Mes chantiers', icon: FolderKanban, show: engineer },
    { href: '/app/engineering/controls', label: 'Contrôles et visites', icon: ClipboardCheck, show: engineer },
    { href: '/app/engineering/studies', label: 'Plans et études', icon: DraftingCompass, show: engineer },
    { href: '/app/engineering/offers', label: 'Avis sur les offres', icon: ReceiptText, show: engineer },
    { href: '/app/engineering/payments', label: 'Mes paiements', icon: Wallet, show: engineer },
    { href: '/app/engineering/qualifications', label: 'Mon dossier', icon: BadgeCheck, show: engineer },
    { href: '/app/fournisseur/demandes', label: 'Demandes de prix', icon: Inbox, show: supplier },
    { href: '/app/fournisseur/commandes', label: 'Commandes', icon: Truck, show: supplier },
    { href: '/app/fournisseur/dossier', label: 'Mon dossier', icon: BadgeCheck, show: supplier },
    { href: '/app/dao', label: 'Tableau de bord', icon: LayoutDashboard, show: staff },
    { href: '/app/projects', label: 'Mes chantiers', icon: FolderKanban, show: has('client') || has('contractor') },
    { href: '/app/artisan', label: 'DAO disponibles', icon: HardHat, show: has('contractor') },
    { href: '/app/artisan/offers', label: 'Mes offres', icon: ReceiptText, show: has('contractor') },
    { href: '/app/artisan/profile', label: 'Mon dossier', icon: BadgeCheck, show: has('contractor') },
    { href: '/app/professionals', label: 'Professionnels', icon: HardHat, show: has('client') },
    { href: '/app/invitations', label: 'Mes invitations', icon: Mail, show: !staff && (has('client') || has('contractor')) },
    { href: '/app/messages', label: 'Messages & Assistance', icon: MessageCircle, show: !staff && (has('client') || has('contractor') || engineer || supplier) },
    { href: '/app/abonnement', label: 'Mon abonnement', icon: BadgeDollarSign, show: supportUser && subscriptions },
    { href: '/app/dao/review', label: 'Revues', icon: ClipboardCheck, show: staff, group: 'Dossiers' },
    { href: '/app/dao/projects', label: 'Chantiers', icon: FolderKanban, show: staff, group: 'Dossiers' },
    { href: '/app/dao/tracking', label: 'Suivi terrain', icon: Activity, show: staff, group: 'Dossiers' },
    { href: '/app/dao/payment-checks', label: 'Étapes à vérifier', icon: BadgeCheck, show: staff, group: 'Dossiers' },
    { href: '/app/dao/held-payments', label: 'Argent confié', icon: Landmark, show: staff, group: 'Dossiers' },
    { href: '/app/dao/contracts', label: 'Contrats à signer', icon: FileSignature, show: staff, group: 'Dossiers' },
    { href: '/app/dao/publications', label: 'Publications', icon: Megaphone, show: staff, group: 'Dossiers' },
    { href: '/app/contracts', label: 'Mes contrats', icon: FileText, show: has('client') || has('contractor') || admin, group: staff ? 'Dossiers' : undefined },
    { href: '/app/dao/professionals', label: 'Professionnels', icon: HardHat, show: staff, group: 'Relations' },
    { href: '/app/dao/clients', label: 'Clients', icon: Contact, show: staff, group: 'Relations' },
    { href: '/app/dao/reviews', label: 'Avis', icon: Star, show: staff, group: 'Relations' },
    { href: '/app/dao/support', label: 'Assistance', icon: LifeBuoy, show: staff, group: 'Relations' },
    { href: '/app/dao/users', label: 'Utilisateurs & rôles', icon: UserCog, show: admin, group: 'Gouvernance' },
    { href: '/app/dao/subscriptions', label: 'Abonnements', icon: BadgeDollarSign, show: admin, group: 'Gouvernance' },
    { href: '/app/dao/visits', label: 'Visites', icon: Eye, show: admin, group: 'Gouvernance' },
    { href: '/app/dao/referential', label: 'Référentiel', icon: BookOpen, show: admin, group: 'Gouvernance' },
    { href: '/app/dao/simulator', label: 'Barème simulateur', icon: Calculator, show: admin, group: 'Gouvernance' },
    { href: '/app/dao/history', label: 'Historique', icon: History, show: staff, group: admin ? 'Gouvernance' : 'Traçabilité' },
  ];

  const workspaceLabel = staff ? (admin ? 'Espace Admin DAO' : 'Espace Gestionnaire DAO') : 'Espace de travail';
  // Règle du propriétaire (24/12/2026) : menu noir pour le Gestionnaire et l'Admin seulement ; menu clair de la maquette pour le Client et l'Artisan.
  const darkMenu = staff;
  const workspacePurpose = staff ? (admin ? 'Gouvernance de la plateforme' : 'Suivi opérationnel des dossiers') : '';
  const workspaceSwitch = (dark = false) => has('client') && has('contractor') && <div className={['mb-3 grid grid-cols-2 rounded-xl p-1 text-xs font-semibold', dark ? 'bg-white/10' : 'bg-sand'].join(' ')}>
    <button disabled={switching} onClick={() => void switchWorkspace('client')} className={['min-h-11 rounded-lg px-2 py-2', workspace === 'client' ? 'bg-white text-teal shadow-sm' : dark ? 'text-white/70' : 'text-black/50'].join(' ')}>Client</button>
    <button disabled={switching} onClick={() => void switchWorkspace('contractor')} className={['min-h-11 rounded-lg px-2 py-2', workspace === 'contractor' ? 'bg-white text-teal shadow-sm' : dark ? 'text-white/70' : 'text-black/50'].join(' ')}>Artisan</button>
  </div>;
  const renderLink = (item: typeof links[number], dark = false) => {
    const Icon = item.icon;
    return <Link key={item.href} href={item.href} onClick={() => setOpen(false)} aria-current={active(item.href) ? 'page' : undefined}
      className={['flex min-h-11 items-center gap-3 rounded-control px-3 py-3 text-[15px] transition lg:py-2.5', active(item.href) ? 'bg-vif font-semibold text-white shadow-[0_6px_14px_rgba(242,107,29,.28)]' : (dark ? 'font-semibold text-white/65 hover:bg-white/5 hover:text-white' : 'font-medium text-ink/75 hover:bg-white hover:text-ink')].join(' ')}>
      <Icon size={19} strokeWidth={1.8} className="shrink-0" /><span>{item.label}</span>{active(item.href) && !dark && item.href !== '/app/messages' && <span aria-hidden="true" className="ml-auto h-2 w-2 shrink-0 rounded-full bg-white" />}
      {item.href === '/app/messages' && supportUnread > 0 && <span className="ml-auto rounded-full bg-clay px-2 py-0.5 text-xs font-bold text-white">
        {supportUnread}<span className="sr-only"> réponse{supportUnread > 1 ? 's' : ''} de D.A.O. non lue{supportUnread > 1 ? 's' : ''}</span></span>}
    </Link>;
  };
  const visibleLinks = links.filter(item => item.show);
  const groups = [...new Set(visibleLinks.map(item => item.group).filter((group): group is string => !!group))];
  const navigationLinks = (dark = false, desktop = false) => <>
    {visibleLinks.filter(item => !item.group && !(desktop && (item.href === '/app/invitations' || item.href === '/app/messages'))).map(item => item.href === '/app/projects' ? <div key={item.href} className="space-y-1">{renderLink(item, dark)}<Suspense fallback={null}><ProjectTree dark={dark} unfolded={!desktop} pathname={pathname} onNavigate={() => setOpen(false)} /></Suspense></div> : renderLink(item, dark))}
    {!visibleLinks.some(item => item.href === '/app/projects') && <Suspense fallback={null}><ProjectTree dark={dark} unfolded={!desktop} pathname={pathname} onNavigate={() => setOpen(false)} /></Suspense>}
    {groups.map(group => <div key={group} role="group" aria-label={group} className="pt-3">
      <p aria-hidden="true" className={['px-3 pb-1 text-[11px] font-bold uppercase tracking-[0.14em]', dark ? 'text-white/40' : 'text-black/35'].join(' ')}>{group}</p>
      <div className="space-y-1">{visibleLinks.filter(item => item.group === group).map(item => renderLink(item, dark))}</div>
    </div>)}
  </>;
  // Personal account and platform settings (Admin) or delegations share one entry, with tabs on the page.
  const settingsActive = active('/app/settings') || pathname === '/app/dao/settings' || pathname === '/app/profile';
  const account = (dark = false) => <div className={['shrink-0 border-t pt-3', dark ? 'border-white/10' : 'border-black/5'].join(' ')}>
    <Link href="/app/settings" onClick={() => setOpen(false)} aria-current={settingsActive ? 'page' : undefined}
      className={['flex min-h-11 items-center gap-3 rounded-control px-3 py-3 text-sm font-semibold transition', settingsActive ? 'bg-vif text-white' : (dark ? 'text-white/65 hover:bg-white/5 hover:text-white' : 'text-black/60 hover:bg-sand hover:text-ink')].join(' ')}>
      <Settings size={18} className="shrink-0" aria-hidden="true" />Paramètres
    </Link>
    {!staff && !isDemo() && <Link href="/app/telephone" onClick={() => setOpen(false)} className="flex min-h-11 items-center gap-3 rounded-control px-3 py-3 text-sm font-semibold text-black/60 hover:bg-sand hover:text-ink lg:hidden"><Smartphone size={18} className="shrink-0" aria-hidden="true" />Icône et alertes</Link>}
    {!staff && <LanguageSwitch icon={<Languages size={18} className="shrink-0" aria-hidden="true" />} className="flex min-h-11 w-full items-center gap-3 rounded-control px-3 py-3 text-sm font-semibold text-black/60 hover:bg-sand hover:text-ink" />}
    <div className="hidden min-w-0 items-center gap-3 p-3 lg:flex">
      <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink text-xs font-bold text-white">{email.slice(0, 1).toUpperCase() || 'D'}</span>
      <span className="min-w-0 flex-1"><span className="sr-only">Connecté en tant que </span><span className={['block truncate text-xs', dark ? 'text-white/55' : 'text-black/45'].join(' ')}>{email}</span></span>
    </div>
    <button type="button" onClick={() => void signOut()} className={['flex min-h-11 w-full items-center gap-3 rounded-control px-3 py-3 text-sm font-semibold', dark ? 'text-white/65 hover:bg-white/5 hover:text-white' : 'text-black/60 hover:bg-sand hover:text-ink'].join(' ')}><LogOut size={18} className="shrink-0" />Déconnexion</button>
  </div>;

  if (!ready) return <div className="h-10 w-10 animate-pulse rounded-xl bg-sand" aria-label="Chargement de la navigation" />;
  return <>
    {staff ? <header className="fixed inset-x-0 top-0 z-40 border-b border-black/5 bg-sand/95 backdrop-blur lg:hidden">
      <div className="grid h-16 grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-3 px-4">
        <button ref={menuButton} type="button" className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-black/10 bg-white" aria-label="Ouvrir le menu" aria-haspopup="dialog" aria-expanded={open} aria-controls="mobile-workspace-menu" onClick={() => setOpen(true)}><Menu size={21} /></button>
        <Link href={homeHref} className="min-w-0 justify-self-center text-center"><span className="block text-xl font-bold tracking-tight">D.A.O<span className="text-vif">.</span></span><Suspense fallback={<span className="block truncate text-[10px] font-semibold text-black/55">{workspaceLabel}</span>}><MobileScreenName pathname={pathname} fallback={workspaceLabel} staff={staff} /></Suspense></Link>
        <Link href="/app/profile" aria-label="Mon compte" className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-black/10 bg-white text-teal"><UserRound size={21} /></Link>
      </div>
    </header> : <header className="fixed inset-x-0 top-0 z-40 border-b border-black/5 bg-sand/95 backdrop-blur lg:hidden">
      {/* Maquette validée : « D.A.O. » et le nom de l'écran, rien d'autre ; menu, notifications et compte sont dans « Plus ». */}
      <div className="flex h-[50px] items-center justify-between gap-3 px-4">
        <Link href={homeHref} className="text-xl font-bold tracking-tight">D.A.O<span className="text-vif">.</span></Link>
        <Suspense fallback={<span className="truncate text-sm font-medium text-black/55">{workspaceLabel}</span>}><MobileScreenName pathname={pathname} fallback={workspaceLabel} staff={false} /></Suspense>
      </div>
    </header>}
    <Suspense fallback={null}><MobileTabBar pathname={pathname} staff={staff} client={has('client') && workspace === 'client'} engineer={engineer} supplier={supplier} menuOpen={open} onMore={() => setOpen(true)} /></Suspense>
    <aside className={['hidden w-64 shrink-0 border-r lg:flex lg:flex-col', darkMenu ? 'border-night bg-night text-white' : 'border-deck-line bg-deck-card'].join(' ')}>
      <div className={'sticky top-0 flex h-dvh min-h-0 flex-col p-4'}>
       <div className={'flex min-h-0 flex-1 flex-col'}>
        <Link href={homeHref} className="shrink-0 px-3 py-3 text-[26px] font-bold leading-none tracking-tight">D.A.O<span className="text-vif">.</span></Link>
        <div className={['shrink-0 px-3', staff ? 'pb-3' : 'pb-1'].join(' ')}>
          <p className={[staff ? 'inline-flex' : 'sr-only', 'rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.14em]', staff ? 'bg-white/10 text-white' : 'px-0 text-black/35'].join(' ')}>{workspaceLabel}</p>
          {workspacePurpose && <p className="mt-1.5 text-xs text-white/55">{workspacePurpose}</p>}
        </div>
        <nav aria-label={workspaceLabel} className="-mx-4 min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain px-4 pb-5">{workspaceSwitch(darkMenu)}{navigationLinks(darkMenu, true)}</nav>
       </div>
       {!staff && <div className="shrink-0"><Suspense fallback={null}><ProjectSidebarCard key={pathname} pathname={pathname} /></Suspense></div>}
      </div>
    </aside>
    {open && <div className="fixed inset-0 z-50 lg:hidden">
      <button type="button" tabIndex={-1} aria-label="Fermer la navigation" className="absolute inset-0 bg-ink/30" onClick={() => setOpen(false)} />
      <aside id="mobile-workspace-menu" ref={menuPanel} role="dialog" aria-modal="true" aria-label="Menu de navigation" className="relative flex h-dvh max-h-full w-[min(86vw,20rem)] min-w-0 flex-col bg-white shadow-2xl">
        <div className="shrink-0 border-b border-black/5 p-4">
          <div className="flex items-center justify-between gap-3"><Link href={homeHref} onClick={() => setOpen(false)} className="text-xl font-bold">D.A.O<span className="text-vif">.</span></Link><button ref={closeButton} type="button" aria-label="Fermer le menu" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl hover:bg-sand" onClick={() => setOpen(false)}><X size={21} /></button></div>
          <p className="mt-1 text-[11px] font-bold uppercase tracking-[0.12em] text-black/45">{workspaceLabel}</p>
          {workspacePurpose && <p className="mt-0.5 text-xs text-black/45">{workspacePurpose}</p>}
        </div>
        <nav aria-label={workspaceLabel} className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain p-3">{workspaceSwitch()}{!staff && <div className="space-y-1 border-b border-black/5 pb-3">
          <Link href="/app/notifications" onClick={() => setOpen(false)} className="flex min-h-11 items-center gap-3 rounded-control px-3 py-3 text-sm font-semibold text-black/60 hover:bg-sand hover:text-ink"><Bell size={18} className="shrink-0" aria-hidden="true" /><span>Mes notifications</span>{unread > 0 && <span className="ml-auto rounded-full bg-clay px-2 py-0.5 text-xs font-bold text-white">{unread > 99 ? '99+' : unread}<span className="sr-only"> non lue{unread > 1 ? 's' : ''}</span></span>}</Link>
          <Link href="/app/profile" onClick={() => setOpen(false)} className="flex min-h-11 items-center gap-3 rounded-control px-3 py-3 text-sm font-semibold text-black/60 hover:bg-sand hover:text-ink"><UserRound size={18} className="shrink-0" aria-hidden="true" /><span>Mon compte</span></Link>
        </div>}{navigationLinks()}</nav>
        <div className="shrink-0 px-3 pb-3">{account()}</div>
      </aside>
    </div>}
  </>;
}
