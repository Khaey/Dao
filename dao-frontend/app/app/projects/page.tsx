'use client';
import { ProjectProfileBadge } from '../../../components/project-profile/ProjectProfile';
import { formatMillimes } from '../../../lib/money';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent } from 'react';
import { Building2, Plus, Search, X } from 'lucide-react';
import { projectScope, readMyProjects } from '../../../lib/my-projects';
import { supabaseBrowser } from '../../../lib/supabase-browser';
import { pendingDecisions } from '../../../lib/pending-decisions';
import { shownPercent } from '../../../../dao-backend/src/project-journey/today';
import { stageLabels } from '../../../lib/collaboration';
import { effectiveProjectStatus, displayProjectStatus, approvedVersionLabel, statusLabel } from '../../../lib/utils';
import { dossierSummary, ErrorPanel, fieldClass, Pill, primaryAction, StatusPill } from './_components/ProjectUi';
import { agreementSummary, conditionsLinkLabel, useAgreementStates, useAwardedWork, type AgreementState, type AwardedProject } from '../../../components/artisan/AwardedWork';
import RowActions, { type RowAction } from '../../../components/projects/RowActions';
import { clientOfferLabels, myOfferLabels, useClientOffers, useMyOffers, type ClientOffers, type MyOfferState } from '../../../components/projects/offer-signals';
import ProjectHero from '../../../components/project-tabs/ProjectHero';
import { workspacePhoto } from '../../../lib/workspace-photo';
import { awardedLotsLabel } from '../../../../dao-backend/src/project-journey/presentation';

type ProjectRow = { id: string; title: string; project_type: string; usage_code?: string | null; scale_code?: string | null; surface_m2?: number | null; status: string; desired_end_date?: string | null; indicative_budget_millimes?: number | null; location: string; lotCount: number; client_id: string | null; project_stage: string; projectStatus: string; versionStatus?: string | null; versionNo?: number | null; myRole?: string; existingTeamV2?: boolean; v2Participant?: boolean };
/** One line per chantier (#356): readable project rows merged with the Artisan's active awards, deduplicated by id. */
type Line = { id: string; title: string; project?: ProjectRow; award?: AwardedProject; offers?: ClientOffers; myOffers?: MyOfferState };
const typeLabels: Record<string, string> = { construction: 'Construction', renovation: 'Rénovation', repair: 'Réparation', extension: 'Extension', other: 'Autre' };
const formatTnd = (value?: number | null) => value == null ? 'Non renseigné' : formatMillimes(Number(value));
const formatDate = (value?: string | null) => value ? new Intl.DateTimeFormat('fr-TN', { dateStyle: 'medium' }).format(new Date(value)) : '—';
const lotsLabel = (count: number) => `${count} lot${count > 1 ? 's' : ''}`;
const roleLabel = (role?: string) => role ? `Mon rôle : ${role === 'client' ? 'Client' : 'Artisan / Entreprise'}` : '';
const adminStatuses = ['draft', 'client_review', 'dao_review', 'rejected', 'approved', 'published', 'archived'];
const businessStatuses: Record<string, string> = { awarded: 'Attribué', partially_awarded: 'Partiellement attribué', works_in_progress: 'Travaux en cours', works_done: 'Travaux terminés' };

// The list renders only after the client-side fetch, so choosing one layout here never causes a hydration mismatch:
// only the table (xl and up, where every column fits) or the cards are built, instead of both with one hidden by CSS.
const wideQuery = '(min-width: 1280px)';
const subscribeWide = (notify: () => void) => { const media = window.matchMedia(wideQuery); media.addEventListener('change', notify); return () => media.removeEventListener('change', notify); };
const useWideLayout = () => useSyncExternalStore(subscribeWide, () => window.matchMedia(wideQuery).matches, () => true);

/** Commercial state of a line, from ACTIVE awards only; never « travaux » or « contrat » from an award alone. */
// The conditions line comes from each award's real agreement state; it stays empty while that state is unknown.
function commercial(line: Line, agreements: Record<string, AgreementState> = {}): { text: string; tone: 'teal' | 'clay'; sub?: string } | null {
  if (line.award) { const count = line.award.lots.length; return { text: count > 1 ? `${count} lots attribués` : 'Lot attribué', tone: 'teal', sub: agreementSummary(line.award.lots, agreements) }; }
  const offers = line.offers;
  if (offers && offers.awardedLots > 0) return offers.awardedLots >= offers.lots ? { text: offers.lots > 1 ? 'Tous les lots attribués' : 'Artisan choisi', tone: 'teal' } : { text: awardedLotsLabel(offers.awardedLots, offers.lots), tone: 'clay' };
  return null;
}
function businessStatus(line: Line) {
  const statuses = new Set<string>();
  const stage = line.project?.project_stage;
  if (stage === 'in_progress') statuses.add('works_in_progress');
  if (stage === 'completed') statuses.add('works_done');
  if (line.award) statuses.add('awarded');
  if (line.offers && line.offers.awardedLots > 0) statuses.add(line.offers.awardedLots >= line.offers.lots ? 'awarded' : 'partially_awarded');
  return statuses;
}

type Bucket = 'all' | 'preparation' | 'awarded' | 'works';
/** Pastilles de la maquette : même règle pour le nombre affiché et pour le filtre. */
function inBucket(line: Line, bucket: Bucket) {
  if (bucket === 'preparation') return ['draft', 'rejected', 'client_review', 'dao_review'].includes(line.project?.status ?? '');
  if (bucket === 'awarded') return businessStatus(line).has('awarded') || businessStatus(line).has('partially_awarded');
  if (bucket === 'works') return line.project?.project_stage === 'in_progress';
  return true;
}
const buckets: Array<[Bucket, string]> = [['all', 'Tous'], ['preparation', 'En préparation'], ['awarded', 'Attribués'], ['works', 'Travaux en cours']];

export default function Projects() {
  const router = useRouter();
  const wide = useWideLayout();
  const [contractor, setContractor] = useState(false);
  /** Gestionnaire et Admin sans compte Client ou Artisan : la création leur est refusée. */
  const [canCreate, setCanCreate] = useState(true);
  const awarded = useAwardedWork(contractor);
  const [rows, setRows] = useState<ProjectRow[]>([]); const [requestRows, setRequestRows] = useState<{ id: string; project_id: string }[]>([]);
  const [progress, setProgress] = useState<Record<string, { percent: number; lots: number; decisions: number }>>({});
  const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [query, setQuery] = useState(''); const [status, setStatus] = useState(''); const [offerFilter, setOfferFilter] = useState(''); const [bucket, setBucket] = useState<Bucket>('all');
  async function load() { setLoading(true); setError(''); const supabase = supabaseBrowser(); const { data: session } = await supabase.auth.getSession(); const userId = session.session?.user.id ?? null; let ids: string[] | null = []; let memberships: Awaited<ReturnType<typeof readMyProjects>>['memberships'] = [];
    if (userId) { const [{ data: roles, error: rolesError }, { data: profile, error: profileError }, mine] = await Promise.all([supabase.from('user_roles').select('role').eq('user_id', userId), supabase.from('profiles').select('last_workspace').eq('user_id', userId).maybeSingle(), readMyProjects(supabase, userId)]); if (rolesError || profileError || mine.failed) { setError('Impossible de charger vos projets.'); setLoading(false); return; } ids = projectScope((roles ?? []).map(row => row.role), mine.ids); memberships = mine.memberships; const hasContractor = Boolean(roles?.some(row => row.role === 'contractor')); const hasClient = Boolean(roles?.some(row => row.role === 'client')); setCanCreate(hasContractor || hasClient); setContractor(hasContractor && (!hasClient || profile?.last_workspace === 'contractor')); }
    const projectRows = supabase.from('projects').select('id,project_type,usage_code,scale_code,status,desired_end_date,indicative_budget_millimes,surface_m2,created_at,client_id,project_stage');
    const versionRows = supabase.from('project_versions').select('project_id,title,status,governorate_id,delegation_id,locality_id,version_no');
    const lotRows = supabase.from('project_requests').select('id,project_id,status').neq('status', 'withdrawn');
    const [projects, versions, requests, governors, delegations, privateNotebooks, privateParticipations] = await Promise.all([(ids ? projectRows.in('id', ids) : projectRows).order('created_at', { ascending: false }), (ids ? versionRows.in('project_id', ids) : versionRows).order('version_no', { ascending: false }), ids ? lotRows.in('project_id', ids) : lotRows, supabase.from('governorates').select('id,name_fr'), supabase.from('delegations').select('id,name_fr'), supabase.rpc('my_existing_team_v2_ids'), supabase.rpc('my_existing_team_v2_participations')]); if (projects.error) { setError('Impossible de charger vos projets.'); setLoading(false); return; }
    const privateIds = new Set<string>((privateNotebooks.data ?? []) as string[]);
    const participatingIds = new Set<string>((privateParticipations.data ?? []) as string[]);
    const latest = new Map<string, any>(); for (const version of versions.data ?? []) if (!latest.has(version.project_id)) latest.set(version.project_id, version);
    // 2 084 localités : seules celles des chantiers affichés sont lues (l’API plafonne une lecture à 1 000 lignes).
    const localityIds = [...new Set([...latest.values()].map(version => version.locality_id).filter(Boolean))];
    const localities = { data: (await Promise.all(Array.from({ length: Math.ceil(localityIds.length / 100) }, (_, i) => supabase.from('localities').select('id,name_fr').in('id', localityIds.slice(i * 100, i * 100 + 100))))).flatMap(part => part.data ?? []) };
    const govMap = new Map((governors.data ?? []).map(row => [row.id, row.name_fr])); const delegationMap = new Map((delegations.data ?? []).map(row => [row.id, row.name_fr])); const localityMap = new Map(localities.data.map(row => [row.id, row.name_fr])); const ownRoleByProject = new Map(memberships.map(member => [member.project_id, member.participation_role]));
    setRequestRows((requests.data ?? []) as { id: string; project_id: string }[]);
    setRows((projects.data ?? []).map(project => { const version = latest.get(project.id); return { ...project, status: effectiveProjectStatus(project.status, version?.status), projectStatus: project.status, versionStatus: version?.status ?? null, versionNo: version?.version_no ?? null, title: version?.title && version.title !== 'Nouveau projet' ? version.title : typeLabels[project.project_type] ?? 'Projet', location: [govMap.get(version?.governorate_id), delegationMap.get(version?.delegation_id), localityMap.get(version?.locality_id)].filter(Boolean).join(' · ') || 'Localisation à préciser', lotCount: (requests.data ?? []).filter(request => request.project_id === project.id).length, existingTeamV2: privateIds.has(project.id), v2Participant: participatingIds.has(project.id), myRole: project.client_id === userId && userId ? 'client' : ownRoleByProject.get(project.id) }; }));
    setLoading(false);
  }
  useEffect(() => { void load(); }, []);
  // Avancement pondéré par chantier (même RPC que le tableau de bord) ; lecture seule, silencieux si indisponible.
  useEffect(() => {
    if (!rows.length) return;
    let live = true; const supabase = supabaseBrowser();
    void Promise.all(rows.map(async row => { const [{ data, error: rpcError }, decisions] = await Promise.all([supabase.rpc('project_today_v1', { p_project_id: row.id }), pendingDecisions(row.id)]); return !rpcError && data ? [row.id, { percent: shownPercent(Number(data.global_percent ?? 0), data.lots ?? []), lots: Number(data.lots_total ?? 0), decisions: decisions ?? Number(data.decisions_pending ?? 0) }] as const : null; }))
      .then(list => { if (live) setProgress(Object.fromEntries(list.filter(Boolean) as [string, { percent: number; lots: number; decisions: number }][])); });
    return () => { live = false; };
  }, [rows.map(row => row.id).join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  // Client signals only on the chantiers he owns; Artisan signals only on his own offers/awards.
  const ownedIds = useMemo(() => rows.filter(row => row.myRole === 'client').map(row => row.id), [rows]);
  const clientOffers = useClientOffers(ownedIds, requestRows, !contractor && !loading);
  const myOffers = useMyOffers(contractor, awarded.activeByVersion, awarded.cancelledByVersion);
  const lines = useMemo<Line[]>(() => {
    const byId = new Map<string, Line>();
    for (const project of rows) byId.set(project.id, { id: project.id, title: project.title, project, offers: clientOffers.signals[project.id], myOffers: contractor ? myOffers.byProject[project.id] ?? 'none' : undefined });
    if (contractor) for (const award of awarded.projects) {
      const existing = byId.get(award.projectId);
      if (existing) existing.award = award;
      else byId.set(award.projectId, { id: award.projectId, title: award.title, award, myOffers: myOffers.byProject[award.projectId] ?? 'won' });
    }
    return [...byId.values()];
  }, [rows, awarded.projects, clientOffers.signals, myOffers.byProject, contractor]);
  const agreementStates = useAgreementStates(lines.flatMap(line => line.award?.awardIds ?? []));

  const filtered = useMemo(() => { const normalized = query.trim().toLocaleLowerCase('fr'); return lines.filter(line => {
    const project = line.project;
    const matchesStatus = !status || (status in businessStatuses ? businessStatus(line).has(status) : project ? displayProjectStatus(project.status) === status : false);
    const matchesOffers = !offerFilter || (contractor ? line.myOffers === offerFilter : line.offers?.state === offerFilter);
    const text = [line.title, project?.location, project ? typeLabels[project.project_type] : '', project ? statusLabel[displayProjectStatus(project.status)] : '', commercial(line, agreementStates)?.text, ...(line.award?.lots.map(lot => lot.title) ?? [])].join(' ').toLocaleLowerCase('fr');
    return inBucket(line, bucket) && matchesStatus && matchesOffers && (!normalized || text.includes(normalized)); }); }, [query, lines, status, offerFilter, bucket, contractor, agreementStates]);
  const filtersActive = Boolean(query || status || offerFilter || bucket !== 'all');
  const clearFilters = () => { setQuery(''); setStatus(''); setOfferFilter(''); setBucket('all'); };
  const createLabel = contractor ? 'Ajouter un chantier client' : 'Nouveau chantier';
  // Do not claim « Aucune candidature » or zero awarded lots while the Artisan's award/offer reads are unknown.
  const commercialFailed = contractor && (awarded.failed || myOffers.failed);
  const commercialLoading = contractor && !commercialFailed && (!awarded.ready || !myOffers.ready);
  const busy = loading || commercialLoading;
  const isEmpty = !busy && !error && !commercialFailed && lines.length === 0;

  // #387 phase 2: one « Suivi du chantier » destination per chantier. Awarded lots open the native follow-up (lots,
  // planning, journal, documents, conditions); a chantier followed only by its own team keeps its project tab.
  const followUp = (line: Line): RowAction => ({ label: 'Suivi du chantier', href: line.project?.v2Participant ? `/app/projects/${line.id}/shared-notes` : line.project?.existingTeamV2 ? `/app/projects/${line.id}/existing-team` : line.award || (line.offers?.awardedLots ?? 0) > 0 || !line.project ? `/app/native-execution/${line.id}` : `/app/projects/${line.id}?tab=tracking` });
  function actions(line: Line): { primary: RowAction | null; more: RowAction[] } {
    const more: RowAction[] = [];
    const conditions = (line.award?.awardIds ?? []).filter(id => agreementStates[id]).map((id, _index, list) => ({ label: list.length > 1 ? conditionsLinkLabel(line.award!.lots, id) : 'Conditions et calendrier', href: `/app/awards/${id}/conditions` }));
    const dao = line.award?.publicationId ? { label: 'Voir le DAO', href: `/app/artisan/publications/${line.award.publicationId}` } : null;
    if (line.project?.existingTeamV2) return { primary: followUp(line), more: [] };
    if (line.project) {
      const open = { label: 'Ouvrir', href: `/app/projects/${line.id}` };
      const tracking = followUp(line);
      const hasWorks = Boolean(line.award) || (line.offers?.awardedLots ?? 0) > 0 || ['in_progress', 'completed'].includes(line.project.project_stage);
      const compare = line.offers?.publicationId && line.offers.state === 'to_compare' ? { label: 'Comparer les offres', href: `/app/publications/${line.offers.publicationId}#offres` } : null;
      const primary = line.project.project_stage === 'in_progress' ? tracking : compare ?? open;
      if (primary !== open) more.push({ label: 'Ouvrir le chantier', href: open.href });
      if (line.offers?.publicationId && primary !== compare && line.offers.state !== 'none' && line.offers.state !== 'unknown') more.push({ label: 'Voir les offres et l’attribution', href: `/app/publications/${line.offers.publicationId}#offres` });
      if (hasWorks && primary !== tracking) more.push(tracking);
      more.push(...conditions);
      if (dao) more.push(dao);
      return { primary, more };
    }
    // Award without team membership: never the private project page (RLS), only award-scoped destinations.
    const primary = conditions[0] ? { label: 'Conditions', href: conditions[0].href } : dao;
    if (line.award) more.push(followUp(line));
    more.push(...conditions.slice(primary === dao ? 0 : 1));
    if (dao && primary !== dao) more.push(dao);
    return { primary, more };
  }

  // A selected Artisan without project membership can only open an award-scoped destination.
  const rowDestination = (line: Line, primary: RowAction | null) => line.project?.v2Participant ? `/app/projects/${line.id}/shared-notes` : line.project?.existingTeamV2 ? `/app/projects/${line.id}/existing-team` : line.project ? `/app/projects/${line.id}` : primary?.href ?? null;
  const openRow = (event: MouseEvent<HTMLElement>, href: string | null) => {
    if (!href || (event.target as Element).closest('a, button, input, select, textarea, [role="button"]')) return;
    router.push(href);
  };
  const openRowFromKeyboard = (event: KeyboardEvent<HTMLElement>, href: string | null) => {
    if (!href || event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    router.push(href);
  };

  const statusCell = (line: Line) => {
    if (line.project?.existingTeamV2) return <Pill>Suivi privé</Pill>;
    const business = commercial(line, agreementStates), project = line.project, version = project && ['open', 'published', 'closed'].includes(project.projectStatus) ? approvedVersionLabel(project.versionStatus, project.versionNo) : null;
    const notes = [
      business?.sub,
      project && (business ? `Dossier : ${statusLabel[displayProjectStatus(project.status)] ?? 'à préciser'}` : dossierSummary(project.status)),
      version,
      line.offers && line.offers.state !== 'none' && !business ? line.offers.state === 'unknown' ? 'Offres indisponibles, réessayez' : `${line.offers.offers} offre${line.offers.offers > 1 ? 's' : ''} reçue${line.offers.offers > 1 ? 's' : ''}` : null,
      line.myOffers && line.myOffers !== 'none' && !line.award ? `Mon offre : ${myOfferLabels[line.myOffers]}` : null,
      project && !project.client_id ? 'Client à confirmer' : null,
    ].filter(Boolean) as string[];
    return <>
      {business ? <Pill tone={business.tone}>{business.text}</Pill> : project ? <StatusPill status={displayProjectStatus(project.status)} /> : null}
      {notes.length > 0 && <p className="mt-1 text-xs leading-[1.35] text-[#5E584F]">{notes.map((note, index) => <span key={note}>{index > 0 && ' · '}<span className={note.startsWith('Offres indisponibles') ? 'text-red-700' : note.includes('reçue') ? 'font-semibold text-teal' : undefined}>{note}</span></span>)}</p>}
    </>;
  };
  const amount = (line: Line) => line.award && !line.project ? { label: 'Montant attribué', value: formatTnd(line.award.lots.reduce((sum, lot) => sum + lot.agreedMillimes, 0)) } : { label: 'Budget indicatif', value: formatTnd(line.project?.indicative_budget_millimes) };
  const lotsCell = (line: Line) => line.project ? lotsLabel(line.project.lotCount) : `${lotsLabel(line.award!.lots.length)} attribué${line.award!.lots.length > 1 ? 's' : ''}`;
  const titleCell = (line: Line, className: string) => line.project ? <Link href={rowDestination(line,null)!} className={className}>{line.title}</Link> : <span className={className}>{line.title}</span>;

  // Photo, titre, lieu et lots retenus : même bloc dans le tableau et dans la liste mobile.
  const identity = (line: Line) => { const project = line.project; return <div className="flex min-w-0 items-center gap-3">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={workspacePhoto(project?.project_type, line.id)} alt="" loading="lazy" decoding="async" className="h-11 w-11 shrink-0 rounded-[10px] object-cover" />
    <div className="min-w-0">
      {titleCell(line, 'line-clamp-2 break-words text-[15px] font-bold leading-tight text-ink hover:text-teal focus-visible:rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal')}
      <p className="mt-0.5 text-xs leading-[1.35] text-[#5E584F]">{project ? [project.location, `${typeLabels[project.project_type] ?? 'Projet'}${project.surface_m2 ? ` ${project.surface_m2} m²` : ''}`, roleLabel(project.myRole)].filter(Boolean).join(' · ') : 'Mon rôle : Artisan attributaire'}{project && <> <ProjectProfileBadge usage={project.usage_code} scale={project.scale_code} /></>}</p>
      {line.award && <ul className="mt-0.5 text-xs leading-[1.35] text-ink/80">{line.award.lots.map(lot => <li key={lot.awardItemId} className="break-words">Lot retenu : {lot.title}</li>)}</ul>}
    </div></div>; };
  const progressCell = (line: Line) => { const value = progress[line.id]; return value && value.lots > 0
    ? <div className="flex items-center gap-2.5"><div className="h-2 w-full overflow-hidden rounded-full bg-[#e6ded3]" role="progressbar" aria-label={`Avancement ${line.title}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value.percent}><span className="block h-full rounded-full bg-vif" style={{ width: `${value.percent}%` }} /></div><span className="w-11 shrink-0 whitespace-nowrap text-right tabular-nums text-ink">{value.percent} %</span></div>
    : <span className="text-xs text-[#5E584F]">{line.award ? '—' : 'Aucun lot attribué'}</span>; };
  const decisions = (line: Line) => progress[line.id]?.decisions ?? 0;
  // L'étape est saisie à la main : « Pas encore commencé » contredirait un avancement déjà déclaré.
  const stagePrefix = (line: Line) => { const stage = line.project?.project_stage; if (!stage || (stage === 'not_started' && (progress[line.id]?.percent ?? 0) > 0)) return ''; return `${stageLabels[stage] ?? 'À préciser'} · `; };
  const showCreate = canCreate && !busy && !commercialFailed && !isEmpty;

  return <section className="space-y-3" aria-labelledby="projects-title">
    <ProjectHero slim photo="/simulateur/r1loc.webp" title="Mes chantiers" titleId="projects-title" as="h1" aside={showCreate ? <Link href="/app/projects/new" aria-label={createLabel} className="inline-flex min-h-10 items-center gap-2 rounded-field bg-vif px-3 text-sm font-bold text-white shadow-sm transition hover:bg-teal min-[701px]:px-4"><Plus size={17} aria-hidden="true" /><span className="max-[700px]:sr-only">{createLabel}</span></Link> : undefined}>{contractor ? 'Vos chantiers clients et les lots qui vous sont attribués.' : 'Tous vos chantiers, leur avancement et ce qui vous attend.'}</ProjectHero>

    <div className={busy || (!commercialFailed && !isEmpty && !error) ? 'rounded-panel border border-deck-line bg-deck-card px-3 pb-1 pt-3 lg:px-5 lg:pt-4' : 'contents'}>
    {(busy || (!commercialFailed && lines.length > 0)) && <div className="space-y-2.5">
      {!busy && <div className="flex items-center justify-between gap-4">
        <div role="group" aria-label="Répartition des chantiers" className="flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{buckets.map(([value, label]) => <button key={value} type="button" aria-pressed={bucket === value} onClick={() => setBucket(value)} className={`min-h-9 shrink-0 rounded-full border px-3.5 text-[13px] transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal ${bucket === value ? 'border-vif bg-vif font-bold text-white' : 'border-deck-line bg-white text-ink hover:border-vif'}`}>{label} <span className={bucket === value ? '' : 'text-[#5E584F]'}>{lines.filter(line => inBucket(line, value)).length}</span></button>)}</div>
        <p role="status" className="shrink-0 text-xs text-[#5E584F] max-[700px]:sr-only">{filtered.length} chantier{filtered.length > 1 ? 's' : ''} affiché{filtered.length > 1 ? 's' : ''} sur {lines.length}</p>
      </div>}
      <div className="grid gap-2.5 lg:flex lg:items-center">
        <div className="relative min-w-0 flex-1">
          <Search size={17} aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink/45" />
          <input aria-label="Rechercher un projet" type="search" className={`${fieldClass} pl-10 placeholder:text-[#5E584F]`} placeholder="Rechercher un chantier, un lot ou une ville" value={query} onChange={event => setQuery(event.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-2.5 lg:contents">
          <select aria-label="Filtrer par statut" className={`${fieldClass} lg:!w-52`} value={status} onChange={event => setStatus(event.target.value)}><option value="">Tous les statuts</option><optgroup label="Dossier D.A.O.">{adminStatuses.map(value => <option key={value} value={value}>{statusLabel[value]}</option>)}</optgroup><optgroup label="Attribution et travaux">{Object.entries(businessStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</optgroup></select>
          <select aria-label={contractor ? 'Filtrer par mes offres' : 'Filtrer par offres'} className={`${fieldClass} lg:!w-52`} value={offerFilter} onChange={event => setOfferFilter(event.target.value)}><option value="">{contractor ? 'Toutes mes offres' : 'Toutes les offres'}</option>{(contractor ? Object.entries(myOfferLabels) : Object.entries(clientOfferLabels).filter(([value]) => value !== 'unknown')).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
        </div>
        {filtersActive && <button type="button" className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-field px-3 text-sm font-semibold text-teal transition hover:bg-teal/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal" onClick={clearFilters}><X size={15} aria-hidden="true" />Effacer les filtres</button>}
      </div>
      {clientOffers.failed && <p role="alert" className="text-xs text-red-700">Les offres reçues n’ont pas pu être vérifiées : le filtre « Offres » peut être incomplet. Rechargez la page pour réessayer.</p>}
    </div>}

    {error && <ErrorPanel title="Vos chantiers n’ont pas pu être chargés" message={error} onRetry={() => void load()} />}
    {!error && commercialFailed && <ErrorPanel title="Offres et attributions indisponibles" message="Impossible de vérifier vos candidatures et lots attribués. Aucun résultat commercial n'est affiché pour éviter un état erroné." onRetry={() => window.location.reload()} />}

    {busy ? <div aria-busy="true" className="space-y-3"><span className="sr-only">Chargement de vos chantiers…</span>{[0, 1, 2].map(item => <div key={item} className="flex items-center gap-4 rounded-2xl border border-deck-line bg-deck-card p-4 sm:p-5"><div className="min-w-0 flex-1 space-y-2.5"><div className="h-4 w-2/5 animate-pulse rounded bg-ink/[0.07]" /><div className="h-3 w-3/5 animate-pulse rounded bg-ink/[0.05]" /></div><div className="hidden h-6 w-28 animate-pulse rounded-full bg-ink/[0.06] sm:block" /></div>)}</div>
      : commercialFailed ? null
      : isEmpty ? <div className="rounded-2xl border border-dashed border-black/15 bg-deck-card px-6 py-14 text-center">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-sand text-teal"><Building2 size={22} aria-hidden="true" /></span>
        <h2 className="mt-4 text-lg font-bold text-ink">{contractor ? 'Aucun chantier client pour le moment' : 'Votre premier chantier commence ici'}</h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-ink/70">{contractor ? 'Ajoutez un chantier existant, rejoignez celui d’un client depuis son lien d’invitation, ou remportez un lot depuis « DAO disponibles ».' : 'Décrivez votre chantier et structurez vos lots.'}</p>
        {canCreate && <Link href="/app/projects/new" className={`${primaryAction} mt-6`}><Plus size={17} aria-hidden="true" />{createLabel}</Link>}
      </div>
      : !error && filtered.length === 0 ? <div className="rounded-2xl border border-deck-line bg-deck-card px-6 py-12 text-center">
        <p className="font-semibold text-ink">Aucun chantier ne correspond à ces critères.</p>
        <p className="mt-1 text-sm text-ink/65">Modifiez la recherche ou les filtres pour élargir les résultats.</p>
        <button type="button" onClick={clearFilters} className="mt-4 inline-flex min-h-11 items-center gap-1.5 rounded-xl px-4 text-sm font-semibold text-teal ring-1 ring-inset ring-teal/25 transition hover:bg-teal/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal"><X size={15} aria-hidden="true" />Effacer les filtres</button>
      </div>
      : filtered.length > 0 && <>
        {wide ? <table className="mt-1 w-full text-left text-sm">
            <caption className="sr-only">Liste de mes chantiers</caption>
            <thead className="text-[12.5px] text-[#5E584F]"><tr className="border-b border-deck-line [&>th]:px-2.5 [&>th]:py-2.5 [&>th]:font-normal"><th scope="col" className="!pl-0">Chantier</th><th scope="col">Statut</th><th scope="col">Avancement</th><th scope="col">Décisions</th><th scope="col" className="text-right">Montant</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{filtered.map(line => { const project = line.project, act = actions(line), money = amount(line), href = rowDestination(line, act.primary); return <tr key={line.id} data-testid={`project-row-${line.id}`} tabIndex={href ? 0 : undefined} aria-label={href ? `Ouvrir : ${line.title}` : undefined} onClick={event => openRow(event, href)} onKeyDown={event => openRowFromKeyboard(event, href)} className={`border-b border-deck-line align-middle transition-colors last:border-0 hover:bg-deck-open/50 [&>td]:px-2.5 [&>td]:py-2 ${href ? 'cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal' : ''}`}>
              <td className="!pl-0">{identity(line)}</td>
              <td className="min-w-[11rem]">{statusCell(line)}</td>
              <td className="w-[13rem] min-w-[8.5rem]">{progressCell(line)}<p className="mt-1 text-xs text-[#5E584F]">{stagePrefix(line)}{lotsCell(line)}</p></td>
              <td className="whitespace-nowrap">{decisions(line) > 0 ? <span className="font-semibold text-ink">{decisions(line)} à traiter</span> : <span className="text-[#5E584F]">—</span>}</td>
              <td className="whitespace-nowrap text-right"><span className="block tabular-nums text-ink">{money.value}</span><span className="text-xs text-[#5E584F]">{money.label}</span>{project?.desired_end_date && <span className="block text-xs text-[#5E584F]">Fin {formatDate(project.desired_end_date)}</span>}</td>
              <td className="!pr-0"><div className="flex items-center justify-end">{href && <span aria-hidden="true" className="whitespace-nowrap text-sm font-bold text-teal">Ouvrir →</span>}<RowActions title={line.title} primary={act.primary} more={act.more} menuOnly /></div></td>
            </tr>; })}</tbody>
          </table>
        : <ul className="mt-1" aria-label="Liste de mes chantiers">{filtered.map(line => { const project = line.project, act = actions(line), money = amount(line), href = rowDestination(line, act.primary); return <li key={line.id} className="border-b border-deck-line last:border-0">
          <article data-testid={`project-row-${line.id}`} tabIndex={href ? 0 : undefined} aria-label={href ? `Ouvrir : ${line.title}` : undefined} onClick={event => openRow(event, href)} onKeyDown={event => openRowFromKeyboard(event, href)} className={`min-w-0 space-y-2 py-3 ${href ? 'cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal' : ''}`}>
            {identity(line)}
            <div>{statusCell(line)}</div>
            {progress[line.id]?.lots > 0 && progressCell(line)}
            <div className="flex items-center justify-between gap-2"><p className="text-xs leading-[1.5] text-[#5E584F]">{decisions(line) > 0 && <><span className="font-semibold text-ink">{decisions(line)} à traiter</span> · </>}{stagePrefix(line)}{lotsCell(line)} · {money.label} <span className="font-semibold text-ink">{money.value}</span>{project?.desired_end_date && <> · Fin {formatDate(project.desired_end_date)}</>}</p>
              <div className="flex shrink-0 items-center">{href && <span aria-hidden="true" className="whitespace-nowrap text-sm font-bold text-teal">Ouvrir →</span>}<RowActions title={line.title} primary={act.primary} more={act.more} menuOnly /></div></div>
          </article>
        </li>; })}</ul>}
      </>}
    </div>
  </section>;
}
