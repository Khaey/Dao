'use client';

import { useCallback, useEffect, useState } from 'react';
import { Eye, LogIn, UserPlus, Users } from 'lucide-react';
import { projectApi } from '../../lib/collaboration';
import SummaryTile, { summaryGrid } from '../project-tabs/SummaryTile';
import { Badge, Card, DataTable, SectionHeading, type DataColumn } from '../ui';
import { StaffButton as Button, StaffHeader } from './PageChrome';

type Day = { day: string; visitors: number; views: number; signups: number };
type PageViews = { page: string; views: number };
type Account = { id: string; name: string; email: string | null; email_confirmed: boolean; roles: string[]; created_at: string | null; last_seen_at: string | null };
type Data = { today: string; days: Day[]; pages: PageViews[]; accounts: Account[]; accounts_today: number; accounts_total: number };

const roleLabels: Record<string, string> = { client: 'Client', contractor: 'Artisan / Entreprise', engineering: 'Architecte / Bureau d’études', supplier: 'Fournisseur / Loueur', dao_reviewer: 'Gestionnaire', dao_admin: 'Admin' };
const pageLabels: Record<string, string> = { accueil: 'Accueil', simulateur: 'Simulateur', demonstration: 'Démonstration', professionnels: 'Professionnels', inscription: 'Inscription', connexion: 'Connexion', espace: 'Espace des inscrits', autres: 'Autres pages' };
const TZ = 'Africa/Tunis';
const tunisDay = (value: string) => new Date(value).toLocaleDateString('en-CA', { timeZone: TZ });
const number = (value: number) => value.toLocaleString('fr-FR').replace(/\s/g, ' ');
const dayLabel = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: TZ });
function moment(value: string | null, today: string) {
  if (!value) return '—';
  const at = new Date(value), hour = at.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
  return tunisDay(value) === today ? `Aujourd’hui, ${hour}` : `${at.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ })}, ${hour}`;
}

const dayColumns: DataColumn<Day>[] = [
  { id: 'day', header: 'Jour', sortValue: r => r.day, cell: r => <span className="font-semibold text-ink">{dayLabel(r.day)}</span> },
  { id: 'visitors', header: 'Visiteurs', align: 'right', stackLabel: 'Visiteurs', sortValue: r => r.visitors, cell: r => <span className="tabular-nums">{number(r.visitors)}</span> },
  { id: 'views', header: 'Pages vues', align: 'right', stackLabel: 'Pages vues', sortValue: r => r.views, cell: r => <span className="tabular-nums">{number(r.views)}</span> },
  { id: 'signups', header: 'Inscrits', align: 'right', stackLabel: 'Inscrits', sortValue: r => r.signups, cell: r => <span className="tabular-nums">{number(r.signups)}</span> },
];
const pageColumns: DataColumn<PageViews>[] = [
  { id: 'page', header: 'Page', sortValue: r => pageLabels[r.page] ?? r.page, cell: r => <span className="font-semibold text-ink">{pageLabels[r.page] ?? r.page}</span> },
  { id: 'views', header: 'Pages vues', align: 'right', stackLabel: 'Pages vues', sortValue: r => r.views, cell: r => <span className="tabular-nums">{number(r.views)}</span> },
];

/** Qui vient sur le site : les comptes par leur nom, les visiteurs sans compte en nombre seulement. */
export default function SiteVisits() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [all, setAll] = useState(false);
  const load = useCallback(async () => {
    try { setData(await projectApi<Data>('/api/dao/visits')); setError(''); }
    catch (e: any) { setError(e.message || 'Visites indisponibles.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const today = data?.today ?? '';
  const now = data?.days[0];
  // Un jour sans rien avant la première visite n'apprend rien : la liste commence au premier jour utile.
  const first = data ? data.days.findLastIndex(d => d.visitors || d.views || d.signups) : -1;
  const accountColumns: DataColumn<Account>[] = [
    { id: 'name', header: 'Nom', sortValue: r => r.name, cell: r => <><span className="block font-semibold text-ink">{r.name}</span><span className="block break-all text-xs text-black/55">{r.email || 'E-mail non renseigné'}</span>{!r.email_confirmed && <span className="mt-1 block"><Badge vivid tone="waiting">E-mail à confirmer</Badge></span>}</> },
    { id: 'roles', header: 'Profil', sortValue: r => r.roles.map(x => roleLabels[x]).join(', '), cell: r => r.roles.map(x => roleLabels[x] ?? x).join(', ') || '—' },
    { id: 'created', header: 'Inscription', stackLabel: 'Inscrit le', sortValue: r => r.created_at, cell: r => <span className="tabular-nums">{moment(r.created_at, today)}</span> },
    { id: 'seen', header: 'Dernière visite', stackLabel: 'Dernière visite', sortValue: r => r.last_seen_at, cell: r => <span className="tabular-nums">{moment(r.last_seen_at, today)}</span> },
  ];

  return <section className="mx-auto max-w-6xl space-y-5">
    <StaffHeader slim group="Gouvernance" title="Visites" description="Qui vient sur D.A.O. et quand." />
    {error && <Card className="flex flex-wrap items-center justify-between gap-3"><p role="alert" className="text-sm text-red-700">{error}</p><Button onClick={() => void load()}>Réessayer</Button></Card>}
    {!data && !error && <p role="status">Chargement…</p>}
    {data && now && <>
      <div className={summaryGrid} aria-label="Aujourd’hui">
        <SummaryTile icon={<Users size={18} />} value={number(now.visitors)} label="visiteurs aujourd’hui" mobileLabel="visiteurs auj." testId="visits-visitors" />
        <SummaryTile icon={<Eye size={18} />} value={number(now.views)} label="pages vues aujourd’hui" mobileLabel="pages vues" testId="visits-views" />
        <SummaryTile icon={<LogIn size={18} />} value={number(data.accounts_today)} label="inscrits venus aujourd’hui" mobileLabel="inscrits venus" testId="visits-seen" />
        <SummaryTile icon={<UserPlus size={18} />} value={number(now.signups)} label="nouveaux inscrits" mobileLabel="nouveaux" testId="visits-signups" />
      </div>
      <div className="space-y-3">
        <SectionHeading title="Les inscrits" description={`Derniers venus en premier, sur ${number(data.accounts_total)} compte${data.accounts_total > 1 ? 's' : ''}.`} />
        <DataTable deck className="bg-deck-card" label="Inscrits" rows={all ? data.accounts : data.accounts.slice(0, 10)} rowKey={r => r.id} columns={accountColumns} empty="Aucun compte." />
        {data.accounts.length > 10 && <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="min-h-11 text-sm font-semibold text-teal hover:underline">{all ? 'Voir moins' : `Voir les ${data.accounts.length} derniers venus`}</button>}
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[3fr_2fr]">
        <div className="min-w-0 space-y-3">
          <SectionHeading title="Jour par jour" description="Avec ou sans compte, sur 30 jours." />
          <DataTable deck className="bg-deck-card" label="Visites par jour" rows={data.days.slice(0, first + 1)} rowKey={r => r.day} columns={dayColumns} empty="Aucune visite comptée pour le moment." />
        </div>
        <div className="min-w-0 space-y-3">
          <SectionHeading title="Pages ouvertes" description="Total sur 30 jours." />
          <DataTable deck className="bg-deck-card" label="Pages ouvertes" rows={data.pages} rowKey={r => r.page} columns={pageColumns} empty="Aucune page comptée pour le moment." />
        </div>
      </div>
      <p className="text-xs text-black/55">Un visiteur sans compte est compté, jamais identifié. Les pages de l’équipe D.A.O. et les robots connus ne sont pas comptés. Les chiffres ont une minute de retard au plus.</p>
    </>}
  </section>;
}
