'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FolderSearch, Lock, RefreshCw, Search } from 'lucide-react';
import { Badge, Card, Input, Button, DataTable, type DataColumn } from '../ui';
import { displayProjectStatus, effectiveProjectStatus, statusLabel } from '../../lib/utils';
import { journeyPhase, isPublishedLike, phaseLabel, phaseTone, type JourneyInput } from '../../../dao-backend/src/project-journey/presentation';
import { useStaffAttribution } from './attribution';
import { readAllBackoffice } from '../../lib/backoffice';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { AssignmentBadge, assignmentOf, pendingReview, rememberList } from './assignment';
import { StaffHeader } from './PageChrome';

type Filters = { q: string; status: string; mine: boolean; ready: boolean };
// « Publié » et « Publication clôturée » existaient comme états affichés sans filtre correspondant (#568).
const statuses = ['draft', 'client_review', 'dao_review', 'approved', 'rejected', 'published', 'closed', 'archived'];
const filterLabel: Record<string, string> = { published: 'Publié', closed: 'Publication clôturée' };
const tone = (status: string): 'red' | 'success' | 'clay' | 'neutral' => status === 'rejected' ? 'red' : status === 'approved' ? 'success' : pendingReview(status) ? 'clay' : 'neutral';
const selectClass = 'min-h-11 w-full rounded-xl border border-black/10 bg-white px-3 text-sm text-ink outline-none transition focus:border-teal focus:ring-4 focus:ring-teal/10';
const check = 'flex min-h-11 items-center gap-2 rounded-xl border border-black/10 bg-white px-3 text-sm font-medium text-ink has-[:checked]:border-teal has-[:checked]:bg-teal/[0.06]';

function toQuery(filters: Filters) {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set('q', filters.q.trim());
  if (filters.status) params.set('status', filters.status);
  if (filters.mine) params.set('mine', 'true');
  if (filters.ready) params.set('publishable', 'true');
  const query = params.toString();
  return `/app/dao/projects${query ? `?${query}` : ''}`;
}

export default function Projects() {
  const router = useRouter();
  const [filters, setFilters] = useState<Filters>({ q: '', status: '', mine: false, ready: false });
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<any[] | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [initialized, setInitialized] = useState(false);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const q = params.get('q') || '';
    setFilters({ q, status: params.get('status') || '', mine: params.get('mine') === 'true', ready: params.get('publishable') === 'true' });
    setQuery(q); setInitialized(true);
    void supabaseBrowser().auth.getUser().then(({ data }) => setViewerId(data.user?.id ?? null));
  }, []);
  // Debounce the free-text search; other filters apply at once.
  useEffect(() => { const timer = setTimeout(() => setFilters(current => current.q === query ? current : { ...current, q: query }), 300); return () => clearTimeout(timer); }, [query]);
  // The URL carries the filters so « retour » from a dossier restores the same list.
  useEffect(() => {
    if (!initialized) return;
    const href = toQuery(filters);
    try { if (window.location.pathname + window.location.search !== href) window.history.replaceState(window.history.state, '', href); } catch { /* history unavailable */ }
    rememberList(href);
  }, [filters, initialized]);
  useEffect(() => {
    if (!initialized) return;
    let active = true; setLoading(true); setError('');
    void readAllBackoffice('projects', { q: filters.q, mine: String(filters.mine) })
      .then(all => { if (active) setRows(all.map((p: any) => ({ ...p, version: { ...p.version, status: effectiveProjectStatus(p.status, p.version.status) } }))); })
      .catch(e => { if (active) { setError((e as Error).message || 'Chantiers indisponibles.'); setRows(null); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [filters.q, filters.mine, initialized, attempt]);

  // #568 : situation réelle des chantiers publiés (attribution par lot), lue avec les droits staff existants.
  const publishedIds = useMemo(() => (rows ?? []).filter((p: any) => isPublishedLike(p.status)).map((p: any) => p.id as string), [rows]);
  const attribution = useStaffAttribution(publishedIds, Boolean(rows));
  const journey = (p: any): JourneyInput => { const known = attribution.ready && !attribution.failed ? attribution.byProject[p.id] : undefined; return { projectStatus: p.status, versionStatus: p.version.status, stage: p.project_stage, lots: known?.lots ?? null, awardedLots: known ? known.awardedLots : null }; };
  const filtered = useMemo(() => (rows ?? []).filter((p: any) => (!filters.status || displayProjectStatus(p.version.status) === filters.status) && (!filters.ready || (p.version.status === 'approved' && Number(p.publishable_lots) > 0))), [rows, filters.status, filters.ready]);
  const active = Boolean(filters.q || filters.status || filters.mine || filters.ready);
  const update = (next: Partial<Filters>) => { setFilters(current => ({ ...current, ...next })); };
  const stateOf = (p: any) => isPublishedLike(p.status) ? { label: phaseLabel(journey(p)), tone: phaseTone(journeyPhase(journey(p))) } : { label: statusLabel[p.version.status] || p.version.status, tone: tone(p.version.status) };
  // #619 U1 — gestion en tableau : le titre reste un lien (ouverture au clavier et au clic), l'état et la prise en charge
  // sont triables ; les colonnes secondaires se masquent sur petit écran, sans défilement horizontal de la page.
  const columns: DataColumn<any>[] = [
    { id: 'title', header: 'Chantier', sortValue: p => p.version.title, cell: p => <><Link href={`/app/dao/projects/${p.id}`} onClick={e => e.stopPropagation()} className="block break-words font-semibold text-ink hover:text-teal focus:outline-none focus-visible:ring-2 focus-visible:ring-teal/40">{p.version.title}</Link><span className="block truncate text-xs text-black/55 md:hidden">{p.client_name || 'Client non affecté'}</span></> },
    { id: 'state', header: 'État', sortValue: p => stateOf(p).label, cell: p => { const s = stateOf(p); return <Badge vivid tone={s.tone}>{s.label}</Badge>; } },
    { id: 'client', header: 'Client', hideBelow: 'md', sortValue: p => p.client_name || '', cell: p => <span className="break-words">{p.client_name || 'Non affecté'}</span> },
    { id: 'version', header: 'Version', hideBelow: 'lg', align: 'right', width: '6rem', sortValue: p => Number(p.version.version_no), cell: p => p.version.version_no },
    { id: 'reviewer', header: 'Prise en charge', hideBelow: 'sm', sortValue: p => p.reviewer_name || '', cell: p => p.reviewer_id || pendingReview(p.version.status) ? <AssignmentBadge state={assignmentOf(p.reviewer_id, viewerId)} name={p.reviewer_name} /> : <span className="text-black/45">—</span> },
    { id: 'access', header: 'Accès', hideBelow: 'lg', sortValue: p => p.can_manage ? 0 : 1, cell: p => p.can_manage ? <span className="text-sm font-semibold text-teal">Gérer</span> : <span className="inline-flex items-center gap-1 text-sm text-black/55"><Lock aria-hidden="true" size={14} />Lecture seule</span> },
  ];
  const reset = () => { setQuery(''); setFilters({ q: '', status: '', mine: false, ready: false }); };

  return <section className="space-y-5">
    <StaffHeader group="Dossiers" title="Chantiers" description="Tous les chantiers et leur suivi D.A.O. Vous gérez les dossiers qui vous sont attribués ; les autres s’ouvrent en lecture seule." />

    <Card className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_14rem_auto_auto]" role="search">
      <label className="relative block sm:col-span-2 lg:col-span-1"><span className="sr-only">Rechercher un chantier</span><Search aria-hidden="true" size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-black/35" />
        <Input className="pl-10" aria-label="Rechercher un chantier" placeholder="Titre ou client" value={query} onChange={e => setQuery(e.target.value)} /></label>
      <select aria-label="État du chantier" className={selectClass} value={filters.status} onChange={e => update({ status: e.target.value })}><option value="">Tous les états</option>{statuses.map(s => <option key={s} value={s}>{filterLabel[s] || statusLabel[s] || s}</option>)}</select>
      <label className={check}><input type="checkbox" className="h-4 w-4 accent-teal" checked={filters.mine} onChange={e => update({ mine: e.target.checked })} />Mes revues</label>
      <label className={check}><input type="checkbox" className="h-4 w-4 accent-teal" checked={filters.ready} onChange={e => update({ ready: e.target.checked })} />Prêts à publier uniquement</label>
    </Card>

    <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-sm text-black/55" aria-live="polite">
      <span>{loading ? 'Chargement…' : error ? '' : `${filtered.length} chantier${filtered.length > 1 ? 's' : ''}${active ? ' correspondant aux filtres' : ''}`}</span>
      {attribution.failed && <span role="alert" className="text-xs text-red-700">Attributions indisponibles : seul l’état de publication est affiché.</span>}
      {active && <button type="button" onClick={reset} className="min-h-11 font-semibold text-teal hover:underline">Réinitialiser les filtres</button>}
    </div>

    {error && <Card className="space-y-3"><p role="alert" className="text-sm font-semibold text-red-700">{error}</p><Button type="button" className="gap-2 bg-white text-ink ring-1 ring-black/10 hover:bg-sand" onClick={() => setAttempt(n => n + 1)}><RefreshCw aria-hidden="true" size={16} />Réessayer</Button></Card>}
    {loading && !rows ? <div aria-busy="true" className="h-64 animate-pulse rounded-panel bg-black/5" />
      : !error && filtered.length === 0 ? <Card className="flex items-start gap-3 border-dashed"><FolderSearch aria-hidden="true" size={20} className="mt-0.5 shrink-0 text-black/35" /><div><p className="text-sm font-semibold text-ink">{filters.mine ? 'Aucun chantier ne vous est attribué avec ces filtres.' : active ? 'Aucun chantier ne correspond à ces filtres.' : 'Aucun chantier.'}</p>{active && <button type="button" onClick={reset} className="mt-1 min-h-11 text-sm font-semibold text-teal hover:underline">Réinitialiser les filtres</button>}</div></Card>
      : !error && <DataTable deck label="Chantiers" rows={filtered} rowKey={(p: any) => p.id} loading={loading} className={loading ? 'bg-deck-card opacity-60' : 'bg-deck-card'}
        columns={columns} onRowActivate={(p: any) => router.push(`/app/dao/projects/${p.id}`)} rowActionLabel={(p: any) => `Ouvrir le dossier ${p.version.title}`} />}
  </section>;
}
