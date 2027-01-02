'use client';
import { formatMillimes } from '../../../../lib/money';
import TradeProposalLink from '../../../../components/TradeProposalLink';
import ReviewHistory from '../../../../components/backoffice/ReviewHistory';
import { readBackoffice } from '../../../../lib/backoffice';

import Link from 'next/link';
import { FormEvent, TouchEvent as ReactTouchEvent, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, Archive, ArrowRight, Building2, Camera, CalendarDays, Check, ChevronDown, ChevronLeft, ClipboardCheck, FileText, Hammer, History, Inbox, LayoutDashboard, Lock, MapPin, MessageCircle, MoreHorizontal, Pencil, Plus, RotateCcw, ShieldCheck, Sparkles, Trash2, Users, Wallet } from 'lucide-react';
import { supabaseBrowser } from '../../../../lib/supabase-browser';
import { Badge, Card, DataTable, Input, SectionHeading, StatCard, StatusBadge, LEAVE, UndoToast, useConfirm, useUnsavedChanges, type DataColumn } from '../../../../components/ui';
import ProjectTeam from '../../../../components/ProjectTeam';
import WorksControl from '../../../../components/technical-controls/WorksControl';
import EngineeringTeam from '../../../../components/EngineeringTeam';
import EngineeringFollowupPanel from '../../../../components/project-tabs/EngineeringFollowupPanel';
import { isEngineeringTab } from '../../../../../dao-backend/src/project-journey/engineering-followup';
import ProjectTracking from '../../../../components/ProjectTracking';
import SiteExecutionJournal from '../../../../components/SiteExecutionJournal';
import OcePlanningSection from '../../../../components/OcePlanningSection';
import ReviewOpportunities from '../../../../components/reviews/ReviewOpportunities';
import { emptyTeam, projectApi, stageLabels, Team } from '../../../../lib/collaboration';
import { cn, effectiveProjectStatus, displayProjectStatus, approvedVersionLabel, statusLabel } from '../../../../lib/utils';
import { DossierSteps, ErrorPanel, fieldClass, Pill, primaryAction, readableStatus, secondaryAction, StatusPill } from '../_components/ProjectUi';
import ProjectDocumentsTab from '../../../../components/documents/ProjectDocumentsTab';
import OfficialSubLotsPanel, { type OfficialSubLot } from '../../../../components/execution-native/OfficialSubLotsPanel';
import { CommercialPanel, commercialLabel, isReady, useCommercialProgress } from '../../../../components/client/CommercialProgress';
import { nextStep } from '../../../../../dao-backend/src/project-journey/presentation';
import { describeLotBudgets, summarizeLotBudgets } from '../../../../../dao-backend/src/project-journey/budget';
import { PROJECT_HERO, defaultProjectPhoto } from '../../../../../dao-backend/src/project-journey/hero';
import { ChoicePage, NewChoice } from '../../../../components/material-choices/MaterialChoices';
import ProjectHero, { ProgressRing } from '../../../../components/project-tabs/ProjectHero';
import SummaryTile, { summaryGrid } from '../../../../components/project-tabs/SummaryTile';
import { adjacentPrimaryTab, closedProjectTabs, foldedProjectTabs, isPrimaryProjectTab, PRIMARY_PROJECT_TABS, projectTabSlug, resolveProjectTab, SECONDARY_PROJECT_TABS, type ProjectTab } from '../../../../../dao-backend/src/project-journey/navigation';
import { desiredDatesLabel } from '../../../../lib/desired-dates';
import QuantitiesCard from '../../../../components/takeoffs/QuantitiesCard';
import LotWorksPanel from '../../../../components/work-items/LotWorksPanel';
import { Trade, RequestView, typeLabels, formatTnd, formatDate, moneyToMillimes, labelClass, lotLabels, iconButton, dangerIconButton, DecisionRow, BudgetRow } from '../../../../components/project-tabs/shared';
import type { ProjectDetailContext } from '../../../../components/project-tabs/context';
import TodayTab from '../../../../components/project-tabs/TodayTab';
import PaymentsSummary from '../../../../components/payments/PaymentsSummary';
import TodaySynthesis from '../../../../components/project-tabs/TodaySynthesis';
import PrivateJourneyGuide from '../../../../components/project-tabs/PrivateJourneyGuide';
import AwardNextSteps from '../../../../components/project-tabs/AwardNextSteps';
import { useProjectToday } from '../../../../components/project-tabs/use-project-today';
import { synthesisHeadline } from '../../../../../dao-backend/src/project-journey/today';
import DecisionsTab, { useTrackedDecisions } from '../../../../components/project-tabs/DecisionsTab';
import { DecisionNavigationPublisher } from '../../../../components/project-tabs/decision-navigation';
import WorksTab from '../../../../components/project-tabs/WorksTab';
import PlanningTab from '../../../../components/project-tabs/PlanningTab';
import BudgetTab from '../../../../components/project-tabs/BudgetTab';
import ProofsTab from '../../../../components/project-tabs/ProofsTab';
import { useProjectWorkItems } from '../../../../components/work-items/workItemsApi';
type Tab = ProjectTab;
// #619 C1 — six entrées principales (une question chacune) et un menu secondaire ; libellés et alias dans navigation.ts.
const tabIcons: Record<Tab, typeof FileText> = { today: LayoutDashboard, decisions: Inbox, works: Hammer, planning: CalendarDays, budget: Wallet, proofs: Camera, team: Users, documents: FileText, history: History, consultation: ShieldCheck };

export default function ProjectDetail() {
  const { id } = useParams<{ id: string }>();
  const synth = useProjectToday(id);
  const dossierRef = useRef<HTMLDetailsElement>(null);
  const router = useRouter();
  const formRef = useRef<HTMLDivElement>(null); const loadGeneration = useRef(0);
  const [team, setTeam] = useState<Team>(emptyTeam); const [userId, setUserId] = useState('');
  const [privateState, setPrivateState] = useState<'ready' | 'forbidden' | 'error'>('error');
  const [staffReview, setStaffReview] = useState<'not_staff' | 'unknown' | 'unassigned' | 'mine' | 'other' | 'admin'>('not_staff');
  const [activeTab, setActiveTab] = useState<Tab>('today');
  const [unreachable, setUnreachable] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false); const moreRef = useRef<HTMLDivElement>(null);
  // Un clic garde l'entrée dans l'adresse (lien partageable, rechargement) sans recharger la page.
  function selectTab(next: Tab) {
    setActiveTab(next); setMoreOpen(false);
    try { const url = new URL(window.location.href); url.searchParams.set('tab', projectTabSlug(next)); url.searchParams.delete('edit'); url.searchParams.delete('choix'); url.searchParams.delete('de'); window.history.replaceState(null, '', url.pathname + url.search); } catch { /* historique indisponible */ }
  }
  useEffect(() => {
    if (!moreOpen) return;
    const onPointer = (event: PointerEvent) => { if (!moreRef.current?.contains(event.target as Node)) setMoreOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setMoreOpen(false); };
    document.addEventListener('pointerdown', onPointer); document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey); };
  }, [moreOpen]);
  const [invitationLotId, setInvitationLotId] = useState<string | null>(null);
  // Le menu latéral (grand écran) change d'entrée par l'adresse : la page suit `?tab=`.
  const search = useSearchParams(), tabParam = search.get('tab'), choiceParam = search.get('choix');
  const [seenTabParam, setSeenTabParam] = useState(tabParam);
  if (tabParam !== seenTabParam) { setSeenTabParam(tabParam); const wanted = tabParam === null ? 'today' : resolveProjectTab(tabParam); if (wanted) setActiveTab(wanted); } // même rendu : pas d'instant où l'ancienne entrée reste affichée
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    // Anciens liens (?tab=overview, lots, tracking, dao…) et nouveaux slugs ouvrent la même entrée.
    const wanted = resolveProjectTab(params.get('tab'));
    if (wanted) setActiveTab(wanted);
    if (wanted === 'team') {
      const lotId = params.get('request_id');
      if (lotId && /^[0-9a-f-]{36}$/i.test(lotId)) setInvitationLotId(lotId);
    }
    if (wanted === 'today' && params.get('edit') === 'project') {
      setProjectEdit(true);
    }
  }, []);
  const [project, setProject] = useState<any>(); const [projectVersions, setProjectVersions] = useState<any[]>([]); const [projectVersion, setProjectVersion] = useState<any>(); const [requests, setRequests] = useState<RequestView[]>([]); const [trades, setTrades] = useState<Trade[]>([]); const [reviews, setReviews] = useState<any[]>([]); const [documents, setDocuments] = useState<any[]>([]); const [aiProposals, setAiProposals] = useState<any[]>([]); const [location, setLocation] = useState(''); const [privateForm, setPrivateForm] = useState<any>({}); const [projectForm, setProjectForm] = useState<any>({});
  const [showLotForm, setShowLotForm] = useState(false); const [trade, setTrade] = useState(''); const [title, setTitle] = useState(''); const [scope, setScope] = useState(''); const [budget, setBudget] = useState(''); const [editingRequestId, setEditingRequestId] = useState<string | null>(null); const [historyRequestId, setHistoryRequestId] = useState<string | null>(null); const [deletingRequestId, setDeletingRequestId] = useState<string | null>(null); const [projectEdit, setProjectEdit] = useState(false); const [loading, setLoading] = useState(true); const [saving, setSaving] = useState(false); const [error, setError] = useState(''); const [success, setSuccess] = useState('');
  // #577 — liste commune des ouvrages (Client propriétaire, gestionnaire affecté, Admin ; refusée aux autres).
  const trackedDecisions = useTrackedDecisions(id, !loading && Boolean(project) && Boolean(userId), activeTab === 'decisions');
  // Entreprise invitée : la base réserve les ouvrages au Client et au personnel, la lecture n'est donc pas demandée.
  const viewerIsContractor = team.members.some(member => member.user_id === userId && member.participation_role === 'contractor' && member.status === 'accepted');
  const closedTabs = closedProjectTabs({ isClient: team.is_client, canPrepare: team.can_prepare, isContractor: viewerIsContractor, followupRefused: synth.refused });
  const worksReadable = team.is_client || team.can_prepare || !viewerIsContractor;
  const workItems = useProjectWorkItems(id, !loading && worksReadable);
  const workLots = useMemo(() => new Map((workItems.snapshot?.lots ?? []).map(lot => [lot.requestId, lot])), [workItems.snapshot]);
  const reloadWorkItems = workItems.reload;
  useEffect(() => { if (requests.length) void reloadWorkItems(); }, [requests, reloadWorkItems]);
  const [mainLotForm, setMainLotForm] = useState({ trade: '', title: '', scope: '', budget: '' });
  const [mainLotTouched, setMainLotTouched] = useState(false);
  // #523 — « Annuler » juste après le retrait d'un lot, et rappel avant de perdre un lot en cours de saisie.
  const [removedLot, setRemovedLot] = useState<{ id: string; title: string } | null>(null);
  const [ask, confirmDialog] = useConfirm();
  const editedLot = requests.find(request => request.id === editingRequestId);
  const lotFormDirty = editedLot
    ? trade !== (editedLot.trade_id ?? '') || title !== (editedLot.title ?? '') || scope !== (editedLot.scope ?? '') || budget !== (editedLot.budget_millimes == null ? '' : String(Number(editedLot.budget_millimes) / 1000))
    : showLotForm && Boolean(trade || title || scope || budget);
  useUnsavedChanges(lotFormDirty || mainLotTouched, ask);
  const mainLotPrefillVersion = useRef<string | null>(null);
  const tabNav = useRef<HTMLElement>(null); const projectEditRef = useRef<HTMLDivElement>(null);
  // Keep the active section visible in the horizontally scrollable tab bar (mobile).
  useEffect(() => { const nav = tabNav.current; const active = nav?.querySelector<HTMLElement>('[aria-current="true"]'); if (nav && active) nav.scrollLeft = Math.max(0, active.offsetLeft - 16); }, [activeTab, loading]);
  // When the project form opens (button or ?edit=project), bring it into view on small screens.
  useEffect(() => { if (projectEdit && dossierRef.current) dossierRef.current.open = true; }, [projectEdit, loading]);
  useEffect(() => { if (projectEdit && !loading) projectEditRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [projectEdit, loading]);
  // Touch screens: a horizontal swipe on the section content moves to the next / previous tab.
  // Ignored for screen-edge gestures (browser back), form fields, horizontally scrollable areas,
  // mostly-vertical moves and text selection, so scrolling and editing keep working as before.
  const tabPanel = useRef<HTMLDivElement>(null); const swipeStart = useRef<{ x: number; y: number; t: number } | null>(null); const swipeDirection = useRef(0);
  function onSwipeStart(event: ReactTouchEvent<HTMLDivElement>) {
    swipeStart.current = null;
    if (event.touches.length !== 1) return;
    const touch = event.touches[0]; const target = event.target as HTMLElement;
    if (touch.clientX < 24 || touch.clientX > window.innerWidth - 24) return;
    if (target.closest('input, textarea, select, [contenteditable="true"], [data-no-swipe]')) return;
    for (let node: HTMLElement | null = target; node && node !== event.currentTarget; node = node.parentElement) { const overflowX = getComputedStyle(node).overflowX; if ((overflowX === 'auto' || overflowX === 'scroll') && node.scrollWidth > node.clientWidth) return; }
    swipeStart.current = { x: touch.clientX, y: touch.clientY, t: Date.now() };
  }
  function onSwipeEnd(event: ReactTouchEvent<HTMLDivElement>) {
    const start = swipeStart.current; swipeStart.current = null;
    if (!start || event.changedTouches.length !== 1) return;
    const touch = event.changedTouches[0]; const dx = touch.clientX - start.x; const dy = touch.clientY - start.y;
    if (Date.now() - start.t > 700 || Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
    if (window.getSelection()?.toString()) return;
    const towardsNext = document.documentElement.dir === 'rtl' ? dx > 0 : dx < 0; // en arabe, l'onglet suivant est à gauche
    const next = adjacentPrimaryTab(activeTab, towardsNext ? 1 : -1, closedTabs);
    if (!next) return;
    swipeDirection.current = dx < 0 ? 1 : -1; selectTab(next);
  }
  useEffect(() => {
    const direction = swipeDirection.current; swipeDirection.current = 0;
    if (!direction) return;
    const navTop = tabNav.current?.getBoundingClientRect().top;
    if (navTop !== undefined && navTop < 64) window.scrollBy({ top: navTop - 72, behavior: 'smooth' });
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) tabPanel.current?.animate([{ transform: `translateX(${direction * 28}px)`, opacity: 0.4 }, { transform: 'translateX(0)', opacity: 1 }], { duration: 200, easing: 'cubic-bezier(.2,.7,.2,1)' });
  }, [activeTab]);

  async function openConversation(memberId:string){
    setError('');
    try { const conversationId=await projectApi<string>('/api/messages/conversations',{project_id:id,member_id:memberId}); router.push(`/app/messages/${conversationId}`); }
    catch(exception:any){ setError(exception.message); }
  }

  function prefillMainLot(version: any, projectBudgetMillimes: number | string | null | undefined) {
    const currentDescription = typeof version?.description === 'string' ? version.description.trim() : '';
    setMainLotForm({
      trade: '',
      title: version?.title ?? '',
      scope: currentDescription && currentDescription !== 'Brouillon' ? currentDescription : '',
      budget: projectBudgetMillimes == null ? '' : String(Number(projectBudgetMillimes) / 1000),
    });
    setMainLotTouched(false);
    mainLotPrefillVersion.current = version?.id ?? null;
  }

  async function load(silent = false) {
    const generation = ++loadGeneration.current;
    const isCurrentLoad = () => generation === loadGeneration.current;
    if (!silent) setLoading(true);
    setError('');
    const supabase = supabaseBrowser();
    const [projectResult, versionsResult, requestsResult, requestVersionsResult, tradesResult, reviewsResult, privateResult, documentResult, runsResult, teamResult, sessionResult, subLotsResult] = await Promise.all([
      supabase.from('projects').select('*').eq('id', id).single(),
      supabase.from('project_versions').select('*').eq('project_id', id).order('version_no', { ascending: false }),
      supabase.from('project_requests').select('id,status,created_at,contractor_member_id').eq('project_id', id).order('created_at', { ascending: true }),
      supabase.from('project_request_versions').select('id,request_id,version_no,trade_id,title,scope,budget_millimes,created_at').eq('project_id', id).order('version_no', { ascending: false }),
      supabase.from('trades').select('id,name_fr').eq('active', true).order('name_fr'),
      supabase.from('project_reviews').select('id,project_version_id,actor_role,decision,reason,created_at,project_versions!inner(project_id)').eq('project_versions.project_id', id).order('created_at', { ascending: false }),
      supabase.from('project_private_details').select('exact_address,access_instructions,contact_phone,contact_email').eq('project_id', id).maybeSingle(),
      supabase.from('documents').select('id,owner_id,share_scope,original_name,mime_type,size_bytes,status,created_at').eq('project_id', id).order('created_at', { ascending: false }),
      supabase.from('ai_runs').select('id').eq('project_id', id),
      projectApi<Team>(`/api/projects/team?project_id=${id}`).catch(() => null),
      supabase.auth.getSession(),
      // Official Client sub-lots of every lot version, in one RLS-filtered read (no per-lot request).
      supabase.from('request_sub_lot_versions').select('sub_lot_id,request_version_id,ordinal,title,scope,budget_millimes').eq('project_id', id).order('ordinal', { ascending: true }),
    ]);
    if (!isCurrentLoad()) return;
    if (!teamResult || projectResult.error || versionsResult.error || requestsResult.error || requestVersionsResult.error) {
      // Refus ou absence (PGRST116, 42501, 22P02) : sinon le serveur n'a pas répondu, et le lien n'est pas en cause.
      const refused = ['PGRST116', '42501', '22P02'].includes(projectResult.error?.code ?? '');
      setUnreachable(!refused);
      setError(refused ? 'Projet inaccessible ou incomplet.' : 'Le chantier n’a pas pu être chargé.');
      setLoading(false);
      return;
    }

    const versions = versionsResult.data ?? [];
    const latestProjectVersion = versions[0];
    const latestByRequest = new Map<string, any>();
    const historyByRequest = new Map<string, any[]>();
    for (const version of requestVersionsResult.data ?? []) {
      if (!latestByRequest.has(version.request_id)) latestByRequest.set(version.request_id, version);
      historyByRequest.set(version.request_id, [...(historyByRequest.get(version.request_id) ?? []), version]);
    }
    const tradeMap = new Map((tradesResult.data ?? []).map(item => [item.id, item.name_fr]));
    const subLotsByVersion = new Map<string, OfficialSubLot[]>();
    for (const row of subLotsResult.data ?? []) subLotsByVersion.set(row.request_version_id, [...(subLotsByVersion.get(row.request_version_id) ?? []), { id: row.sub_lot_id, title: row.title, scope: row.scope, budgetMillimes: row.budget_millimes == null ? null : String(row.budget_millimes) }]);
    const nextRequests = (requestsResult.data ?? []).map(request => {
      const latest = latestByRequest.get(request.id);
      return {
        ...request,
        trade_id: latest?.trade_id,
        trade_name: latest?.trade_id ? tradeMap.get(latest.trade_id) : undefined,
        title: latest?.title,
        scope: latest?.scope,
        budget_millimes: latest?.budget_millimes,
        version_no: latest?.version_no,
        version_id: latest?.id,
        sub_lots: latest?.id ? subLotsByVersion.get(latest.id) ?? [] : [],
        history: historyByRequest.get(request.id) ?? [],
      };
    });
    if (!nextRequests.some(request => request.status !== 'withdrawn')) {
      const currentVersionKey = latestProjectVersion?.id ?? id;
      if (mainLotPrefillVersion.current !== currentVersionKey) {
        prefillMainLot(latestProjectVersion, projectResult.data?.indicative_budget_millimes);
        mainLotPrefillVersion.current = currentVersionKey;
      }
    }

    const names: string[] = [];
    if (latestProjectVersion?.governorate_id) {
      const result = await supabase.from('governorates').select('name_fr').eq('id', latestProjectVersion.governorate_id).maybeSingle();
      if (!isCurrentLoad()) return;
      if (result.data?.name_fr) names.push(result.data.name_fr);
    }
    if (latestProjectVersion?.delegation_id) {
      const result = await supabase.from('delegations').select('name_fr').eq('id', latestProjectVersion.delegation_id).maybeSingle();
      if (!isCurrentLoad()) return;
      if (result.data?.name_fr) names.push(result.data.name_fr);
    }
    if (latestProjectVersion?.locality_id) {
      const result = await supabase.from('localities').select('name_fr').eq('id', latestProjectVersion.locality_id).maybeSingle();
      if (!isCurrentLoad()) return;
      if (result.data?.name_fr) names.push(result.data.name_fr);
    }

    const runIds = (runsResult.data ?? []).map(run => run.id);
    let nextAiProposals: any[] = [];
    if (runIds.length) {
      const proposals = await supabase.from('ai_proposals').select('id,run_id,request_id,trade_id,proposed_scope,status,base_request_version_id,created_at').in('run_id', runIds).order('created_at', { ascending: false });
      if (!isCurrentLoad()) return;
      nextAiProposals = proposals.data ?? [];
    }
    if (!isCurrentLoad()) return;

    // Même autorité de lecture que le panneau de revue. Ne déduire aucun droit de la présence d'un dossier.
    const actorId = sessionResult.data.session?.user.id;
    let staffState: typeof staffReview = 'unknown';
    if (actorId) {
      const roleRead = await supabase.from('user_roles').select('role').eq('user_id', actorId);
      if (!roleRead.error) {
        const staff = roleRead.data?.some(row => row.role === 'dao_admin' || row.role === 'dao_reviewer');
        if (!staff) staffState = 'not_staff';
        else {
          const review = await readBackoffice('project', { project_id: id }).catch(() => null);
          if (review && review.rows?.version?.id === latestProjectVersion?.id && review.actor_id === actorId) {
            const assigned = review.rows.assignment?.reviewer_id;
            staffState = !assigned ? 'unassigned' : review.rows.can_manage ? (assigned === actorId ? 'mine' : 'admin') : 'other';
          }
        }
      }
    }
    if (!isCurrentLoad()) return;
    setStaffReview(staffState);
    setTeam(teamResult);
    setUserId(actorId ?? '');
    setProject(projectResult.data);
    setProjectVersions(versions);
    setProjectVersion(latestProjectVersion);
    setTrades(tradesResult.data ?? []);
    setReviews((reviewsResult.data ?? []).filter(review => versions.some(version => version.id === review.project_version_id)));
    const privateStatus = !teamResult.can_view_private_details || privateResult.error?.code === '42501'
      ? 'forbidden' : privateResult.error ? 'error' : 'ready';
    setPrivateState(privateStatus);
    setPrivateForm(privateStatus === 'ready' ? privateResult.data ?? {} : {});
    setDocuments(documentResult.data ?? []);
    setRequests(nextRequests);
    setAiProposals(nextAiProposals);
    setLocation(names.join(' · '));
    setProjectForm({
      title: latestProjectVersion?.title === 'Nouveau projet' ? '' : latestProjectVersion?.title ?? '',
      description: latestProjectVersion?.description === 'Brouillon' ? '' : latestProjectVersion?.description ?? '',
      project_type: latestProjectVersion?.project_type ?? projectResult.data?.project_type ?? 'other',
      surface_m2: latestProjectVersion?.surface_m2 ?? projectResult.data?.surface_m2 ?? '',
      desired_start_date: latestProjectVersion?.desired_start_date ?? projectResult.data?.desired_start_date ?? '',
      desired_end_date: latestProjectVersion?.desired_end_date ?? projectResult.data?.desired_end_date ?? '',
      indicative_budget_tnd: latestProjectVersion?.indicative_budget_millimes == null ? '' : String(Number(latestProjectVersion.indicative_budget_millimes) / 1000),
    });
    setLoading(false);
  }
  async function refreshDocuments() { const { data } = await supabaseBrowser().from('documents').select('id,owner_id,share_scope,original_name,mime_type,size_bytes,status,created_at').eq('project_id', id).order('created_at', { ascending: false }); setDocuments(data ?? []); }
  useEffect(() => { void load(); return () => { loadGeneration.current += 1; }; }, [id]);

  // #346: commercial progress (chosen Artisan per lot) for the Client owner of a published chantier.
  const publishedLike = Boolean(project && ['open', 'published', 'closed'].includes(project.status));
  const commercial = useCommercialProgress(id, requests.filter(request => request.status !== 'withdrawn').map(request => request.id), publishedLike && team.is_client);
  async function call(path: string, method: string, body: Record<string, unknown>) { const { data } = await supabaseBrowser().auth.getSession(); if (!data.session) throw new Error('Session expirée.'); const response = await fetch(path, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + data.session.access_token }, body: JSON.stringify(body) }); const payload = await response.json().catch(() => ({})); if (!response.ok) throw new Error(payload.error ?? 'Opération refusée.'); return payload.data; }
  async function saveProject(event: FormEvent) { event.preventDefault(); setSaving(true); setError(''); setSuccess(''); if (projectForm.desired_start_date && projectForm.desired_end_date && projectForm.desired_end_date < projectForm.desired_start_date) { setError('La date de fin doit être postérieure ou égale à la date de début.'); setSaving(false); return; } try { const updatedVersion = await call('/api/projects', 'PATCH', { project_id: id, title: projectForm.title, description: projectForm.description, project_type: projectForm.project_type, surface_m2: projectForm.surface_m2 ? Number(projectForm.surface_m2) : null, desired_start_date: projectForm.desired_start_date || null, desired_end_date: projectForm.desired_end_date || null, indicative_budget_millimes: projectForm.indicative_budget_tnd == null || projectForm.indicative_budget_tnd === '' ? null : moneyToMillimes(String(projectForm.indicative_budget_tnd)) });
      // The command returns the authoritative version. Apply it immediately
      // so a slightly delayed RLS read cannot overwrite the screen with an
      // older replica result just after a successful save.
      if (updatedVersion?.id) { setProjectVersion(updatedVersion); setProjectVersions(previous => previous.some(version => version.id === updatedVersion.id) ? previous.map(version => version.id === updatedVersion.id ? updatedVersion : version) : [updatedVersion, ...previous]); }
      setProject((previous: any) => previous ? { ...previous, project_type: updatedVersion?.project_type ?? projectForm.project_type, surface_m2: updatedVersion?.surface_m2 ?? (projectForm.surface_m2 ? Number(projectForm.surface_m2) : null), desired_start_date: updatedVersion?.desired_start_date ?? (projectForm.desired_start_date || null), desired_end_date: updatedVersion?.desired_end_date ?? (projectForm.desired_end_date || null), indicative_budget_millimes: updatedVersion?.indicative_budget_millimes ?? (projectForm.indicative_budget_tnd === '' ? null : moneyToMillimes(String(projectForm.indicative_budget_tnd))) } : previous);
      setProjectForm((previous: any) => ({ ...previous, title: updatedVersion?.title ?? previous.title, description: updatedVersion?.description ?? previous.description, project_type: updatedVersion?.project_type ?? previous.project_type, surface_m2: updatedVersion?.surface_m2 ?? previous.surface_m2, desired_start_date: updatedVersion?.desired_start_date ?? previous.desired_start_date, desired_end_date: updatedVersion?.desired_end_date ?? previous.desired_end_date, indicative_budget_tnd: updatedVersion?.indicative_budget_millimes == null ? '' : String(Number(updatedVersion.indicative_budget_millimes) / 1000) }));
      if (!requests.some(request => request.status !== 'withdrawn')) {
        if (!mainLotTouched) prefillMainLot(updatedVersion, updatedVersion?.indicative_budget_millimes);
        else mainLotPrefillVersion.current = updatedVersion?.id ?? null;
      }
      setProjectEdit(false); setSuccess('Projet mis à jour.');
    } catch (exception: any) { setError(exception.message); } finally { setSaving(false); } }
  async function savePrivateDetails(event: FormEvent) { event.preventDefault(); setSaving(true); setError(''); setSuccess(''); try { await call('/api/projects/private-details', 'POST', { project_id: id, ...privateForm }); setSuccess('Coordonnées privées enregistrées.'); await load(); } catch (exception: any) { setError(exception.message); } finally { setSaving(false); } }
  async function submitRequest(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setSaving(true); setError(''); setSuccess(''); try { const editing = Boolean(editingRequestId); await call('/api/projects/requests', editing ? 'PATCH' : 'POST', editing ? { request_id: editingRequestId, trade_id: trade, title, scope, budget_millimes: moneyToMillimes(budget) } : { project_id: id, trade_id: trade, title, scope, budget_millimes: moneyToMillimes(budget) }); setTrade(''); setTitle(''); setScope(''); setBudget(''); setEditingRequestId(null); setSuccess(editing ? 'Lot modifié : une nouvelle version est conservée.' : 'Lot ajouté.'); await load(); } catch (exception: any) { setError(exception.message); } finally { setSaving(false); } }
  async function submitMainLot(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setSaving(true); setError(''); setSuccess(''); try { await call('/api/projects/requests', 'POST', { project_id: id, trade_id: mainLotForm.trade, title: mainLotForm.title, scope: mainLotForm.scope, budget_millimes: moneyToMillimes(mainLotForm.budget) }); setMainLotTouched(false); setSuccess('Lot principal créé.'); await load(); } catch (exception: any) { setError(exception.message); } finally { setSaving(false); } }
  function editRequest(request: RequestView) { setActiveTab('works'); setShowLotForm(true); setEditingRequestId(request.id); setTrade(request.trade_id ?? ''); setTitle(request.title ?? ''); setScope(request.scope ?? ''); setBudget(request.budget_millimes == null ? '' : String(Number(request.budget_millimes) / 1000)); setSuccess(''); setError(''); formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  async function cancelEdit() { if (lotFormDirty && !await ask({ ...LEAVE, title: 'Annuler vos modifications ?', confirm: 'Annuler les modifications' })) return; setEditingRequestId(null); setShowLotForm(false); setTrade(''); setTitle(''); setScope(''); setBudget(''); }
  function duplicateRequest(request: RequestView) { setActiveTab('works'); setEditingRequestId(null); setShowLotForm(true); setTrade(request.trade_id ?? ''); setTitle(request.title ? request.title + ' - copie' : ''); setScope(request.scope ?? ''); setBudget(request.budget_millimes == null ? '' : String(Number(request.budget_millimes) / 1000)); formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  async function withdrawRequest(request: RequestView) { setSuccess(''); setError(''); setDeletingRequestId(request.id); try { await call('/api/projects/requests', 'DELETE', { request_id: request.id }); if (activeRequests.length === 1) { mainLotPrefillVersion.current = null; setMainLotTouched(false); } setRemovedLot({ id: request.id, title: request.title || 'Lot' }); await load(); } catch (exception: any) { setError(exception.message); } finally { setDeletingRequestId(null); } }
  async function restoreRequest(requestId: string) { try { await call('/api/projects/requests/restore', 'POST', { request_id: requestId }); setRemovedLot(null); await load(); } catch (exception: any) { setRemovedLot(null); setError(exception.message); } }
  async function archive() { if (!await ask({ title: 'Abandonner ce projet ?', text: 'Il sera archivé et restera consultable, mais vous ne pourrez plus le modifier.', confirm: 'Abandonner le projet' })) return; try { await call('/api/projects/archive', 'POST', { project_id: id }); setSuccess('Projet archivé.'); await load(); } catch (exception: any) { setError(exception.message); } }
  async function correctProject() { try { await call('/api/projects/correction', 'POST', { project_id: id }); setSuccess('Une nouvelle version brouillon est prête.'); setActiveTab('consultation'); await load(); } catch (exception: any) { setError(exception.message); } }
  async function generateAi(request: RequestView) { try { await call('/api/projects/ai', 'POST', { project_id: id, request_id: request.id, source_description: request.scope }); setSuccess('Proposition assistée générée.'); await load(); } catch (exception: any) { setError(exception.message); } }
  async function acceptAi(proposalId: string) { try { await call('/api/projects/ai/accept', 'POST', { proposal_id: proposalId }); setSuccess('La proposition a créé une nouvelle version du lot.'); await load(); } catch (exception: any) { setError(exception.message); } }
  async function rejectAi(proposalId: string) { try { await call('/api/projects/ai/reject', 'POST', { proposal_id: proposalId }); await load(); } catch (exception: any) { setError(exception.message); } }

  const backLink = <Link href="/app/projects" className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-teal transition hover:bg-teal/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal"><ChevronLeft size={16} aria-hidden="true" />Mes chantiers</Link>;
  if (loading) return <div aria-busy="true" className="space-y-6"><span className="sr-only">Chargement du chantier…</span><div className="h-5 w-28 animate-pulse rounded bg-ink/[0.07]" /><div className="rounded-2xl border border-black/[0.06] bg-white p-5 sm:p-7"><div className="h-6 w-28 animate-pulse rounded-full bg-ink/[0.06]" /><div className="mt-4 h-8 w-2/3 animate-pulse rounded bg-ink/[0.08]" /><div className="mt-3 h-4 w-1/2 animate-pulse rounded bg-ink/[0.05]" /><div className="mt-7 grid grid-cols-4 gap-2">{[0, 1, 2, 3].map(item => <div key={item} className="h-1.5 animate-pulse rounded-full bg-ink/[0.08]" />)}</div></div><div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map(item => <div key={item} className="h-24 animate-pulse rounded-2xl border border-black/[0.04] bg-white" />)}</div></div>;
  if (!project) return <div className="space-y-4">{backLink}<ErrorPanel title="Chantier indisponible" message={unreachable ? 'Le serveur met trop de temps à répondre. Réessayez dans un instant.' : 'Projet inaccessible ou introuvable. Vérifiez le lien reçu ou votre accès à ce chantier.'} onRetry={() => void load()} backHref="/app/projects" /></div>;
  const effectiveStatus = effectiveProjectStatus(project.status, projectVersion?.status); const canEdit = team.can_prepare && project.status !== 'archived'; const isClient = team.is_client; const canUpload = project.status !== 'archived' && team.members.some(member => member.user_id === userId && member.status === 'accepted'); const contractors = team.members.filter(member => member.participation_role === 'contractor' && member.status === 'accepted'); const myContractorMember = contractors.find(member => member.user_id === userId); const activeRequests = requests.filter(request => request.status !== 'withdrawn'); const canEditLots = canEdit && project.status === 'draft' && projectVersion?.status === 'draft'; const totalLotBudget = activeRequests.reduce((sum, request) => sum + Number(request.budget_millimes ?? 0), 0); const lotBudget = summarizeLotBudgets(activeRequests); const lotBudgetText = describeLotBudgets(lotBudget, formatTnd); const projectBudget = Number(project?.indicative_budget_millimes ?? 0); const budgetWarning = projectBudget > 0 && lotBudget.comparable && totalLotBudget > 0 && Math.abs(totalLotBudget - projectBudget) / projectBudget > 0.1; const currentReviews = reviews.filter(review => review.project_version_id === projectVersion?.id); const rejectedReason = [...currentReviews].find(review => review.decision === 'rejected')?.reason; const projectTitle = projectVersion?.title && projectVersion.title !== 'Nouveau projet' ? projectVersion.title : typeLabels[project?.project_type] ?? 'Nouveau projet'; const description = projectVersion?.description && projectVersion.description !== 'Brouillon' ? projectVersion.description : 'Décrivez votre chantier pour préparer les lots.'; const completionItems = [Boolean(projectForm.title), Boolean(location), activeRequests.length > 0]; const completion = Math.round(completionItems.filter(Boolean).length / completionItems.length * 100); const requestCountLabel = `${activeRequests.length} lot${activeRequests.length > 1 ? 's' : ''}`;
  const privateDraft = project.project_origin === 'client_existing_team' && project.status === 'draft' && projectVersion?.status === 'draft' && (isClient || Boolean(myContractorMember));

  const professionalName = (memberId?: string | null) => contractors.find(member => member.id === memberId)?.name;
  const commercialReady = isReady(commercial);
  // Lot label: commercial state once published (from real awards/offers), otherwise the lot's own status.
  const lotStatus = (request: RequestView): { label: string; tone: 'teal' | 'clay' | 'neutral' } => {
    if (commercialReady && commercial.publications.length) {
      if (commercial.byLot[request.id]) return { label: 'Attribué', tone: 'teal' };
      if (commercial.offerLots?.includes(request.id)) return { label: 'Offres à comparer', tone: 'clay' };
      if (commercial.offerLots) return { label: 'En attente d’offres', tone: 'neutral' };
    }
    return { label: lotLabels[request.status] ?? readableStatus(request.status), tone: request.status === 'open' ? 'teal' : 'neutral' };
  };

  const datesLabel = project.project_stage === 'not_started' || project.desired_start_date || project.desired_end_date ? desiredDatesLabel(project.desired_start_date, project.desired_end_date) : 'Calendrier à préciser';
  // #568 : prochaine étape issue de la projection partagée du parcours (jamais « préparer la publication » pour le Client, qui ne publie pas).
  const journeyProgress = isReady(commercial) && commercial.publications.length ? commercial : null;
  const nextStepText = nextStep(isClient ? 'client' : 'participant', { projectStatus: project.status, versionStatus: projectVersion?.status ?? null, stage: project.project_stage, lots: journeyProgress ? journeyProgress.lots : null, awardedLots: journeyProgress ? journeyProgress.awarded : null, offersToCompare: (journeyProgress?.lotsWithOffers ?? 0) > 0 }).text;
  // Offres et attributions encore inconnues (chargement ou erreur) : ne rien affirmer, renvoyer à l'encadré dédié.
  const awaitingReview = project.status !== 'archived' && ['client_review', 'dao_review'].includes(projectVersion?.status);
  const knownStaff = staffReview !== 'not_staff' && staffReview !== 'unknown';
  const reviewText = !knownStaff ? (staffReview === 'unknown' && !isClient ? 'Les droits de revue n’ont pas pu être vérifiés. Actualisez le chantier.' : null)
    : project.status === 'archived' ? 'Chantier archivé : consultation uniquement.'
    : awaitingReview ? staffReview === 'unassigned' ? 'Ce dossier attend une prise en charge.'
      : staffReview === 'other' ? 'Dossier suivi par un autre gestionnaire. Consultation uniquement.'
      : 'Examinez cette version du dossier, puis approuvez-la ou demandez des corrections.'
    : projectVersion?.status === 'rejected' ? 'Corrections demandées : en attente du Client.'
    : projectVersion?.status === 'approved' ? 'Dossier approuvé. Consultez le dossier pour la suite.'
    : null;
  const nextStepShown = reviewText ?? (publishedLike && isClient && !journeyProgress ? 'Offres et attribution : voir l’encadré « Après publication ».' : nextStepText);
  // Completeness counts only what the D.A.O. review requires; budget and documents are shown apart as optional.
  const preparationItems: [string, boolean][] = [['Informations générales', Boolean(projectForm.title)], ['Localisation', Boolean(location)], ['Au moins un lot', activeRequests.length > 0]];
  const optionalItems: [string, boolean][] = [['Budget indicatif', Boolean(project.indicative_budget_millimes) || totalLotBudget > 0], ['Documents et plans', documents.length > 0]];
  const optionalList = <div className="mt-5 border-t border-black/[0.06] pt-4"><p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink/60">Facultatif — utile pour des offres précises</p><ul className="mt-3 space-y-2">{optionalItems.map(([label, done]) => <li key={label} className="flex items-center gap-3 text-sm"><span aria-hidden="true" className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${done ? 'bg-teal/15 text-teal' : 'border border-dotted border-ink/25'}`}>{done && <Check size={11} />}</span><span className="text-ink/70">{label}</span><span className="text-xs text-ink/50">{done ? 'ajouté' : 'facultatif'}</span></li>)}</ul></div>;
  const messageableContractors = isClient ? contractors.filter(member => member.user_id !== userId) : [];
  const canContactClient = !isClient && Boolean(project.client_id && project.confirmed_at && myContractorMember && project.client_id !== userId);
  // One header action, never one per professional: with several, the team tab offers a message icon on each row.
  const messagingActions = isClient ? (messageableContractors.length === 1 ? <button type="button" className={secondaryAction} onClick={() => void openConversation(messageableContractors[0].id)}><MessageCircle size={16} aria-hidden="true" />Écrire à {messageableContractors[0].name}</button> : messageableContractors.length > 1 ? <button type="button" className={secondaryAction} onClick={() => selectTab('team')}><MessageCircle size={16} aria-hidden="true" />Contacter l’équipe ({messageableContractors.length})</button> : null) : (canContactClient ? <button type="button" className={secondaryAction} onClick={() => void openConversation(myContractorMember!.id)}><MessageCircle size={16} aria-hidden="true" />Contacter le client</button> : null);
  const messageTarget = (member: { id: string; user_id: string | null; participation_role: string }) => member.user_id === userId ? null : isClient ? (member.participation_role === 'contractor' && messageableContractors.some(row => row.id === member.id) ? member.id : null) : (canContactClient && member.participation_role === 'client' ? myContractorMember!.id : null);
  const dossierAction = <>{isClient && !privateDraft && effectiveStatus === 'draft' && activeRequests.length > 0 && <Link href={`/app/projects/${id}/review`} className={primaryAction}>Vérifier mon dossier<ArrowRight size={16} aria-hidden="true" /></Link>}{isClient && effectiveStatus === 'rejected' && <button type="button" className={primaryAction} onClick={() => void correctProject()}>Corriger mon dossier</button>}</>;
  const bigAction = cn(primaryAction, 'min-h-14 w-full shrink-0 px-6 text-base sm:w-auto');
  const offersToCompare = isClient && commercialReady && activeRequests.some(request => commercial.offerLots?.includes(request.id) && !commercial.byLot[request.id]);
  // Réutilise les décisions et la prise en charge du panneau de revue existant.
  const nextStepAction = knownStaff ? awaitingReview
    ? <Link href={`/app/dao/projects/${id}`} className={staffReview === 'other' ? secondaryAction : bigAction}>{staffReview === 'other' ? 'Consulter le dossier' : 'Examiner le dossier'}<ArrowRight size={18} aria-hidden="true" /></Link>
    : null
    : !isClient ? null
    : effectiveStatus === 'rejected' ? <button type="button" className={bigAction} disabled={saving} onClick={() => void correctProject()}>Corriger mon dossier<ArrowRight size={18} aria-hidden="true" /></button>
    : effectiveStatus === 'draft' && activeRequests.length === 0 ? <button type="button" className={bigAction} onClick={() => selectTab('works')}>Décrire les travaux<ArrowRight size={18} aria-hidden="true" /></button>
    : effectiveStatus === 'draft' ? <Link href={`/app/projects/${id}/review`} className={bigAction}>Vérifier et envoyer mon dossier<ArrowRight size={18} aria-hidden="true" /></Link>
    : offersToCompare && commercial.publications[0] ? <Link href={`/app/publications/${commercial.publications[0].id}#offres`} className={bigAction}>Comparer les offres<ArrowRight size={18} aria-hidden="true" /></Link> : null;
  const nextStepCard = <div className="flex flex-col gap-4 rounded-panel border border-deck-line border-l-4 border-l-vif bg-deck-card p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
    <div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-[0.12em] text-teal">Prochaine étape</p><p data-testid="journey-next-step" className="mt-1.5 text-base font-bold leading-snug text-ink sm:text-lg">{!knownStaff && nextStepAction && effectiveStatus === 'draft' ? activeRequests.length === 0 ? 'Dites quels travaux vous voulez faire.' : 'Votre dossier est prêt : vérifiez-le, puis envoyez-le.' : nextStepShown}</p></div>{nextStepAction}</div>;
  const secondaryActive = isPrimaryProjectTab(activeTab) ? null : SECONDARY_PROJECT_TABS.find(tab => tab.id === activeTab) ?? null;
  const lotName = (request: RequestView, index: number) => request.title || `Lot ${index + 1}`;
  const currentPublicationId = commercialReady ? commercial.publications[0]?.id : undefined;
  const decisionRows: DecisionRow[] = [
    ...(isClient && !privateDraft && effectiveStatus === 'draft' && activeRequests.length > 0 ? [{ key: 'dossier', kind: 'Dossier', subject: 'Vérifier et envoyer votre dossier', detail: 'D.A.O. relit votre dossier avant de le publier.', action: <Link href={`/app/projects/${id}/review`} className={secondaryAction}>Vérifier mon dossier</Link> }] : []),
    ...(isClient && effectiveStatus === 'rejected' ? [{ key: 'rejected', kind: 'Dossier', subject: 'Corrections demandées par D.A.O.', detail: rejectedReason || 'Voir le motif dans Consultation.', action: <button type="button" className={secondaryAction} onClick={() => selectTab('consultation')}>Voir la consultation</button> }] : []),
    ...(isClient && commercialReady ? activeRequests.map((request, index) => ({ request, index })).filter(({ request }) => commercial.offerLots?.includes(request.id) && !commercial.byLot[request.id]).map(({ request, index }) => ({ key: `offers-${request.id}`, kind: 'Offres', subject: `Comparer les offres — ${lotName(request, index)}`, detail: 'Des offres attendent votre choix ; l’attribution se fait lot par lot.', action: currentPublicationId ? <Link href={`/app/publications/${currentPublicationId}#offres`} className={secondaryAction}>Comparer</Link> : null })) : []),
    ...activeRequests.flatMap((request, index) => aiProposals.filter(item => item.request_id === request.id && item.status === 'proposed').map(item => ({ key: `ai-${item.id}`, kind: 'Lot', subject: `Reformulation proposée de la description — ${lotName(request, index)}`, detail: 'Proposition en mode historique : l’accepter crée une nouvelle version du lot.', action: <button type="button" className={secondaryAction} onClick={() => selectTab('works')}>Examiner</button> }))),
  ];
  const awardedTotal = commercialReady ? Object.values(commercial.byLot).reduce((sum, award) => sum + award.agreedMillimes, 0) : 0;
  const toneOf = { teal: 'action', clay: 'waiting', neutral: 'neutral' } as const;
  const decisionCount = trackedDecisions.status === 'ready' ? decisionRows.length + (trackedDecisions.view?.mineCount ?? 0) : null;
  const ctx: ProjectDetailContext = { worksReadable, lotProgress: synth.ready && !synth.error && synth.data ? Object.fromEntries(synth.data.lots.map(l => [l.request_id, { percent: l.percent, agreedMillimes: l.agreed_millimes }])) : undefined, globalPercent: synth.ready && !synth.error && synth.data && synth.data.lots_total > 0 ? synth.data.global_percent : null, trackedDecisions, acceptAi, activeRequests, aiProposals, awardedTotal, budget, budgetWarning, canEdit, canEditLots, cancelEdit, commercial, commercialReady, contractors, decisionRows, deletingRequestId, documents, duplicateRequest, editRequest, editingRequestId, formRef, id, isClient, load, location, lotName, lotStatus, mainLotForm, nextStepShown, optionalList, preparationItems, privateForm, privateState, professionalName, project, projectEdit, projectEditRef, projectForm, projectVersion, publishedLike, rejectAi, requestCountLabel, requests, savePrivateDetails, saveProject, saving, scope, selectTab, setActiveTab, setBudget, setEditingRequestId, setError, setMainLotForm, setMainLotTouched, setPrivateForm, setProject, setProjectEdit, setProjectForm, setScope, setShowLotForm, setSuccess, setTitle, setTrade, showLotForm, submitMainLot, submitRequest, team, title, toneOf, lotBudgetText, totalLotBudget, trade, trades, userId, withdrawRequest, workItems, workLots };
  const awarded = synth.ready && !synth.error && synth.data !== null && synth.data.lots_total > 0;
  const declaredLots = synth.data?.lots.filter(lot => lot.declared_percent != null) ?? [];
  const agreementCopy: Record<string, string> = { pending: 'en attente du Client', contested: 'contesté par le Client', evidence_requested: 'justificatifs demandés', confirmed: 'confirmé par le Client' };
  const progressHint = !awarded ? null : declaredLots.length === 0 ? 'Aucune déclaration' : declaredLots.length === 1
    ? `Dernière déclaration : ${declaredLots[0].declared_percent} % · ${agreementCopy[declaredLots[0].agreement_status ?? 'pending'] ?? 'état à préciser'}`
    : 'Plusieurs déclarations récentes';

  const finished = project.project_stage === 'completed';
  const maxDelay = Math.max(0, ...(synth.delays?.items ?? []).map(item => item.daysLate));
  // Menu simple tant que rien n'est engagé ; le personnel D.A.O. garde toutes les entrées.
  const folded = !isClient && !viewerIsContractor ? [] : foldedProjectTabs({
    started: awarded || Boolean(synth.error) || project.project_stage !== 'not_started' || ['closed', 'archived'].includes(project.status),
    pendingDecisions: trackedDecisions.status === 'error' || (trackedDecisions.view?.mineCount ?? 0) > 0 || decisionRows.some(row => row.kind !== 'Dossier'),
    submitted: effectiveStatus !== 'draft',
  });
  if (activeTab === 'decisions' && choiceParam) {
    const home = { href: `/app/projects/${id}?tab=decisions`, label: 'Décisions' };
    return <><DecisionNavigationPublisher projectId={id} count={decisionCount} closed={closedTabs} folded={folded} />{choiceParam === 'nouveau' ? <NewChoice projectId={id} home={home} from={search.get('de')} onChanged={trackedDecisions.reload} /> : <ChoicePage key={choiceParam} projectId={id} choiceId={choiceParam} home={home} onChanged={trackedDecisions.reload} />}</>;
  }
  return <section className="space-y-6" aria-labelledby="project-title">
    <DecisionNavigationPublisher projectId={id} count={decisionCount} closed={closedTabs} folded={folded} />
    {activeTab === 'today'
      ? awarded && synth.data
        ? <ProjectHero mobileHelp={privateDraft} photo={defaultProjectPhoto(project.project_type)} title={projectTitle} titleId="project-title" as="h1" row large aside={finished ? <StatusBadge vivid tone="success">Terminé</StatusBadge> : <ProgressRing percent={synth.data.global_percent} />}>{finished ? 'Chantier clôturé. Les paiements et les garanties restent accessibles.' : synthesisHeadline({ ...synth.data, decisions_pending: decisionCount ?? 0 }, maxDelay)}</ProjectHero>
        : <ProjectHero slim mobileHelp={privateDraft} back={{ href: '/app/projects', label: 'Mes chantiers', mobileOnly: true }} photo={defaultProjectPhoto(project.project_type)} title={projectTitle} titleId="project-title" as="h1">
          {synth.ready && <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-white/85" aria-label="Informations du chantier">
            <li className="flex min-w-0 items-center gap-1.5"><MapPin size={15} aria-hidden="true" className="shrink-0 text-white/60" /><span data-testid="project-location" className="min-w-0 break-words">{location || 'Localisation à préciser'}</span></li>
            <li className="flex items-center gap-1.5"><Building2 size={15} aria-hidden="true" className="shrink-0 text-white/60" />{typeLabels[project.project_type] ?? 'Projet'}{project.surface_m2 ? ` · ${project.surface_m2} m²` : ''}</li>
            <li className="flex items-center gap-1.5"><CalendarDays size={15} aria-hidden="true" className="shrink-0 text-white/60" />{datesLabel}</li>
          </ul>}
        </ProjectHero>
      : <><ProjectHero slim mobileHelp={['works', 'budget'].includes(activeTab)} back={['decisions', 'works', 'planning', 'budget', 'proofs'].includes(activeTab) ? undefined : { href: '/app/projects', label: 'Mes chantiers', mobileOnly: true }} photo={defaultProjectPhoto(project.project_type)} title={PROJECT_HERO[activeTab].title ?? projectTitle} row={activeTab === 'works' && awarded} aside={activeTab === 'works' && awarded ? <Link href={`/app/native-execution/${id}?section=perimetre`} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-white underline-offset-2 hover:underline min-[701px]:rounded-lg min-[701px]:bg-vif min-[701px]:px-4 min-[701px]:py-2.5 min-[701px]:text-sm min-[701px]:font-bold min-[701px]:hover:bg-[#d95f18] min-[701px]:hover:no-underline lg:whitespace-nowrap"><Pencil size={14} aria-hidden="true" />Proposer une modification des travaux</Link> : undefined}>{PROJECT_HERO[activeTab].subtitle}</ProjectHero><h1 id="project-title" className="sr-only">{projectTitle}</h1></>}
    {activeTab === 'today' && !awarded && <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-wrap items-center gap-2">{commercialLabel(commercial) ? <><Pill tone={commercialLabel(commercial)!.tone}>{commercialLabel(commercial)!.text}</Pill><Pill tone="neutral">{project.status === 'closed' ? 'Publication clôturée' : 'Publication en ligne'}</Pill></> : <StatusPill status={displayProjectStatus(effectiveStatus)} />}{['open', 'published', 'closed'].includes(project.status) && approvedVersionLabel(projectVersion?.status, projectVersion?.version_no) && <Pill tone="neutral">{approvedVersionLabel(projectVersion?.status, projectVersion?.version_no)}</Pill>}{!project.client_id && <Pill tone="clay">Client à confirmer</Pill>}</div>
      <div className="flex w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row sm:flex-wrap lg:max-w-md lg:justify-end">{messagingActions}</div>
    </div>}
    {activeTab === 'today' && (privateDraft ? <PrivateJourneyGuide id={id} role={isClient ? 'client' : 'contractor'} completed={project.project_stage === 'completed'} lots={activeRequests} team={team} userId={userId} open={selectTab} /> : ((!awarded && synth.ready) || (knownStaff && awaitingReview)) && nextStepCard)}
    {activeTab === 'today' && awarded && !privateDraft && (isClient || myContractorMember) && <AwardNextSteps projectId={id} role={isClient ? 'client' : 'contractor'} />}
    {(activeTab !== 'today' || awarded) && !project.client_id && <div className="flex flex-wrap items-center gap-2"><Pill tone="clay">Client à confirmer</Pill></div>}
    {error && <p className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert"><AlertCircle size={16} aria-hidden="true" className="mt-0.5 shrink-0" />{error}</p>}
    {success && <p className="flex items-start gap-2 rounded-xl border border-teal/20 bg-teal/[0.07] px-4 py-3 text-sm text-teal" role="status"><Check size={16} aria-hidden="true" className="mt-0.5 shrink-0" />{success}</p>}
    {confirmDialog}
    {removedLot && <UndoToast key={removedLot.id} message="Lot retiré." onUndo={() => restoreRequest(removedLot.id)} onClose={() => setRemovedLot(null)} />}
    {rejectedReason && <div className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-5"><AlertCircle size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-red-600" /><div className="min-w-0"><p className="text-xs font-bold uppercase tracking-wide text-red-700">Corrections demandées</p><p className="mt-1.5 text-sm text-red-800">{rejectedReason}</p></div></div>}
    {activeTab !== 'decisions' && activeTab !== 'works' && activeTab !== 'planning' && activeTab !== 'proofs' && activeTab !== 'budget' && (activeTab !== 'today' || (synth.ready && !awarded)) && <div className={summaryGrid} data-testid="project-overview-tiles">
      <SummaryTile icon={<Wallet size={19} aria-hidden="true" />} value={formatTnd(project.indicative_budget_millimes)} label="Budget projet" mobileLabel="Budget" />
      <SummaryTile icon={<Hammer size={19} aria-hidden="true" />} value={requestCountLabel} label="Lots" hint={`Total : ${lotBudgetText}`} />
      <SummaryTile icon={<ClipboardCheck size={19} aria-hidden="true" />} testId="project-progress-tile" label={awarded ? 'Avancement officiel' : 'Avancement des travaux'} hint={progressHint} value={awarded && synth.data ? `${synth.data.global_percent} %` : isClient && !synth.ready ? 'Chargement…' : isClient && synth.error ? 'Statut indisponible' : stageLabels[project.project_stage] ?? 'À préciser'} />
      <SummaryTile icon={<FileText size={19} aria-hidden="true" />} value={`${completion}%`} label="Complétude du dossier" mobileLabel="Dossier" />
    </div>}
    <div className="hidden">
      {/* #619 C1 : six entrées principales qui défilent sur mobile, menu secondaire « Plus » toujours visible à droite. */}
      <div className="flex items-stretch border-b border-black/10">
        <nav ref={tabNav} aria-label="Sections du projet" className="min-w-0 flex-1 overflow-x-auto px-4 [scrollbar-width:none] sm:px-0 [&::-webkit-scrollbar]:hidden"><div className="flex min-w-max gap-1">{PRIMARY_PROJECT_TABS.map(tab => { const Icon = tabIcons[tab.id]; const active = activeTab === tab.id; return <button key={tab.id} type="button" title={tab.question} aria-current={active ? 'true' : undefined} onClick={() => selectTab(tab.id)} className={`relative inline-flex min-h-12 items-center gap-2 rounded-t-lg px-3.5 text-sm font-semibold transition after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-teal ${active ? 'text-ink after:bg-teal' : 'text-ink/65 after:bg-transparent hover:text-ink'}`}><Icon size={16} aria-hidden="true" className={active ? 'text-teal' : ''} />{tab.label}{tab.id === 'works' && <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums leading-none ${active ? 'bg-teal/10 text-teal' : 'bg-ink/[0.06] text-ink/70'}`}>{activeRequests.length}</span>}{tab.id === 'decisions' && (decisionCount === null || decisionCount > 0) && <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums leading-none ${active ? 'bg-teal/10 text-teal' : 'bg-vif/15 text-ink'}`}><span data-testid="decision-navigation-count">{decisionCount === null ? <span title="Nombre de décisions non confirmé" aria-label="Nombre de décisions non confirmé">—</span> : decisionCount}</span></span>}</button>; })}</div></nav>
        <div ref={moreRef} className="relative shrink-0 pr-4 sm:pr-0">
          <button type="button" aria-haspopup="menu" aria-expanded={moreOpen} aria-controls="project-more-menu" aria-current={secondaryActive ? 'true' : undefined} onClick={() => setMoreOpen(value => !value)} className={`relative inline-flex min-h-12 items-center gap-1.5 rounded-t-lg px-3 text-sm font-semibold transition after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-teal ${secondaryActive ? 'text-ink after:bg-teal' : 'text-ink/65 after:bg-transparent hover:text-ink'}`}><MoreHorizontal size={16} aria-hidden="true" />Plus{secondaryActive && <span className="hidden sm:inline"> · {secondaryActive.label}</span>}<ChevronDown size={14} aria-hidden="true" className={`transition ${moreOpen ? 'rotate-180' : ''}`} /></button>
          {moreOpen && <div id="project-more-menu" role="menu" aria-label="Autres sections du chantier" className="absolute right-4 top-full z-30 mt-1 w-72 max-w-[calc(100vw-2rem)] rounded-panel border border-black/10 bg-white p-1.5 shadow-[0_12px_32px_rgba(23,32,42,0.14)] sm:right-0">{SECONDARY_PROJECT_TABS.map((tab, index) => { const Icon = tabIcons[tab.id]; const active = activeTab === tab.id; return <button key={tab.id} type="button" role="menuitem" autoFocus={index === 0} aria-current={active ? 'true' : undefined} onClick={() => selectTab(tab.id)} className={`flex w-full items-start gap-3 rounded-control px-3 py-2.5 text-left text-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal ${active ? 'bg-teal/[0.08] text-ink' : 'text-ink hover:bg-sand'}`}><Icon size={16} aria-hidden="true" className={`mt-0.5 shrink-0 ${active ? 'text-teal' : 'text-ink/55'}`} /><span className="min-w-0"><span className="block font-semibold">{tab.label}</span><span className="block text-xs text-ink/60">{tab.question}</span></span></button>; })}</div>}
        </div>
      </div>
      <span aria-hidden="true" className="pointer-events-none absolute right-[4.5rem] top-0 h-12 w-8 bg-gradient-to-l from-sand to-transparent sm:hidden" />
      <div aria-hidden="true" className="mt-2.5 flex items-center justify-center gap-1.5 md:hidden">{PRIMARY_PROJECT_TABS.map(tab => <span key={tab.id} className={`h-1.5 rounded-full transition-all ${activeTab === tab.id ? 'w-5 bg-teal' : 'w-1.5 bg-ink/20'}`} />)}</div>
    </div>
    <div ref={tabPanel} className="space-y-6" onTouchStart={onSwipeStart} onTouchEnd={onSwipeEnd} onTouchCancel={() => { swipeStart.current = null; }}>
    {activeTab === 'today' && awarded && synth.data && <TodaySynthesis finished={finished} data={synth.data} delays={synth.delays} decisions={decisionCount} onOpenDecisions={() => selectTab('decisions')} onOpenProofs={() => selectTab('proofs')} money={cardClass => <PaymentsSummary projectId={id} className={cardClass} />} />}
    {activeTab === 'today' && !awarded && <TodayTab ctx={ctx} privateDraft={privateDraft} />}
    {activeTab === 'today' && <details ref={dossierRef} data-testid="project-dossier" className="group rounded-panel border border-black/[0.06] bg-white p-5 sm:p-6">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-base font-bold text-ink [&::-webkit-details-marker]:hidden"><span>Dossier<span className="ml-2 text-sm font-medium text-ink/60">{privateDraft ? 'Description et informations du chantier' : 'Description, préparation et publication, offres et attribution'}</span></span><ChevronDown size={18} aria-hidden="true" className="shrink-0 text-ink/50 transition group-open:rotate-180" /></summary>
      <p className="mt-3 max-w-3xl text-sm leading-relaxed text-ink/70">{description}</p>
      {awarded && <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-wrap items-center gap-2">{commercialLabel(commercial) ? <><Pill tone={commercialLabel(commercial)!.tone}>{commercialLabel(commercial)!.text}</Pill><Pill tone="neutral">{project.status === 'closed' ? 'Publication clôturée' : 'Publication en ligne'}</Pill></> : <StatusPill status={displayProjectStatus(effectiveStatus)} />}{['open', 'published', 'closed'].includes(project.status) && approvedVersionLabel(projectVersion?.status, projectVersion?.version_no) && <Pill tone="neutral">{approvedVersionLabel(projectVersion?.status, projectVersion?.version_no)}</Pill>}{!project.client_id && <Pill tone="clay">Client à confirmer</Pill>}</div>
      <div className="flex w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row sm:flex-wrap lg:max-w-md lg:justify-end">{messagingActions}{dossierAction}</div>
    </div>}
      {awarded && <div className="mt-5 border-t border-black/[0.06] pt-5"><TodayTab ctx={ctx} withNextStep={!privateDraft} privateDraft={privateDraft} /></div>}
      {!privateDraft && <div className="mt-5 border-t border-black/[0.06] pt-5">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink/65">Préparation et publication</p>
        <div className="mt-3"><DossierSteps status={effectiveStatus} /></div>
        {isClient && commercial && <CommercialPanel progress={commercial} stage={project.project_stage} stageLabel={stageLabels[project.project_stage] ?? 'Travaux non commencés'} />}
      </div>}
          {awarded && isClient && project.status !== 'archived' && <div className="flex flex-col gap-3 mt-5 border-t border-black/[0.08] pt-5 sm:flex-row sm:items-center sm:justify-between"><p className="text-sm text-ink/65">Abandonner archive le projet ; il reste consultable dans votre historique.</p><button type="button" onClick={() => void archive()} className="inline-flex min-h-11 items-center gap-2 self-start rounded-xl bg-white px-4 text-sm font-semibold text-red-700 ring-1 ring-inset ring-red-200 transition hover:bg-red-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 sm:self-auto"><Archive size={16} aria-hidden="true" />Abandonner le projet</button></div>}
</details>}
    {activeTab === 'works' && <WorksTab ctx={ctx} />}
    {activeTab === 'decisions' && <DecisionsTab ctx={ctx} />}
    {activeTab === 'budget' && <BudgetTab ctx={ctx} />}
    {closedTabs.includes(activeTab) && <Card className="p-5 sm:p-6"><p className="text-sm text-ink/75">Le planning et les preuves s’ouvrent aux entreprises une fois un lot attribué.</p></Card>}
    {activeTab === 'proofs' && !closedTabs.includes('proofs') && <ProofsTab ctx={ctx} />}
    {activeTab === 'team' && team.is_client && project.status !== 'archived' && <WorksControl projectId={id} />}
    {activeTab === 'team' && <ProjectTeam projectId={id} team={team} needsClient={!project.client_id} archived={project.status === 'archived'} lots={activeRequests.filter(request => !request.contractor_member_id).map(request => ({ id: request.id, title: request.title || 'Lot sans titre' }))} initialLotId={invitationLotId || undefined} messageTarget={messageTarget} onMessage={memberId => void openConversation(memberId)} onChange={setTeam} />}
    {activeTab === 'team' && <EngineeringTeam projectId={id} canManage={team.is_client} lots={activeRequests.map(request => ({ id: request.id, title: request.title || 'Lot' }))} />}
    {activeTab === 'planning' && !closedTabs.includes('planning') && <PlanningTab ctx={ctx} />}
    {isClient && project.status !== 'archived' && isEngineeringTab(activeTab) && <EngineeringFollowupPanel projectId={id} tab={activeTab} lots={activeRequests.map(request => ({ id: request.id, title: request.title || 'Lot' }))} />}
    {activeTab === 'documents' && <ProjectDocumentsTab projectId={id} userId={userId} canUpload={canUpload} documents={documents} onRefresh={refreshDocuments} />}
    {activeTab === 'consultation' && <Card className="p-5 sm:p-6">{!isClient && <p className="mb-5 rounded-xl bg-sand p-3.5 text-sm text-ink/70">Le client décide de la recherche de professionnels et de l’envoi du dossier. Rejoindre le chantier ne donne pas accès aux offres concurrentes.</p>}<SectionHeading eyebrow="Préparation du DAO" title="Votre dossier est-il prêt ?" description="Vérifiez les éléments essentiels avant d’envoyer votre dossier." /><ul className="mt-6 grid gap-3 sm:grid-cols-2">{[['Projet renseigné', Boolean(projectForm.title)], ['Localisation', Boolean(location)], [`${activeRequests.length} lot${activeRequests.length > 1 ? 's' : ''}`, activeRequests.length > 0]].map(([label, done]) => <li key={String(label)} className="flex items-center gap-3 rounded-xl bg-sand p-3.5 text-sm"><span aria-hidden="true" className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${done ? 'bg-teal text-white' : 'border border-dashed border-ink/30 bg-white'}`}>{done && <Check size={13} />}</span><span className={done ? 'text-ink/80' : 'font-semibold text-ink'}>{label}</span><span className="sr-only">{done ? ' — prêt' : ' — à compléter'}</span></li>)}</ul>{optionalList}{rejectedReason && <div className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4"><p className="font-bold text-red-700">Corrections demandées</p><p className="mt-2 text-sm text-red-800">{rejectedReason}</p>{isClient && effectiveStatus === 'rejected' && <button type="button" className={cn(primaryAction, 'mt-3')} onClick={() => void correctProject()}>Corriger mon dossier</button>}</div>}{isClient && effectiveStatus === 'draft' && activeRequests.length > 0 && <Link href={`/app/projects/${id}/review`} className={cn(primaryAction, 'mt-6')}>Vérifier mon dossier</Link>}{effectiveStatus !== 'draft' && <p className="mt-6 text-sm text-ink/70">Statut actuel : <strong>{statusLabel[effectiveStatus] ?? effectiveStatus}</strong></p>}</Card>}
    {activeTab === 'history' && <Card className="p-5 sm:p-6"><ReviewHistory projectId={id} /><SectionHeading title="Historique du projet" description="Les versions et retours réellement enregistrés restent consultables." action={<Badge>{projectVersions.length} version{projectVersions.length > 1 ? 's' : ''}</Badge>} /><ul className="mt-5 space-y-2">{team.events.map(event => <li key={event.id} className="flex flex-wrap gap-x-2 rounded-xl bg-sand px-3.5 py-3 text-sm"><span className="tabular-nums text-ink/65">{formatDate(event.created_at)}</span><span className="text-ink">{({ project_created: 'Chantier créé', client_confirmed: 'Chantier confirmé par le client', member_joined: 'Participant ajouté', member_revoked: 'Participant retiré', invitation_created: 'Invitation créée', invitation_declined: 'Invitation refusée', invitation_revoked: 'Invitation révoquée', tracking_updated: 'Suivi mis à jour', lot_participant_updated: 'Professionnel du lot mis à jour', private_permission_updated: 'Permission privée mise à jour' } as Record<string, string>)[event.action] || 'Équipe ou suivi mis à jour'}</span></li>)}</ul><div className="relative mt-6 space-y-5 border-l border-black/10 pl-6">{projectVersions.map(version => <div key={version.id} className="relative"><span className="absolute -left-[31px] top-1.5 h-2.5 w-2.5 rounded-full bg-teal ring-4 ring-white" /><p className="text-xs text-ink/65">{formatDate(version.created_at)}</p><p className="mt-1 font-bold text-ink">Version {version.version_no} · {statusLabel[version.status] ?? version.status}</p>{version.title && <p className="mt-1 text-sm text-ink/70">{version.title}</p>}{reviews.filter(review => review.project_version_id === version.id).map(review => <div key={review.id} className="mt-2 rounded-xl bg-sand p-3 text-sm"><p className="font-semibold">{review.decision === 'rejected' ? 'Corrections demandées' : 'Revue DAO'}</p>{review.reason && <p className="mt-1 text-ink/70">{review.reason}</p>}</div>)}</div>)}</div><div className="mt-8 space-y-3">{requests.map(request => <div key={request.id} className="rounded-xl bg-sand p-1"><button type="button" aria-expanded={historyRequestId === request.id} onClick={() => setHistoryRequestId(historyRequestId === request.id ? null : request.id)} className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-2.5 text-left text-sm font-semibold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal"><span className="min-w-0 break-words">{request.title || 'Lot sans titre'}</span><span className="shrink-0 text-teal">{request.history.length} version{request.history.length > 1 ? 's' : ''}</span></button>{historyRequestId === request.id && <div className="mx-2.5 mb-2.5 mt-1 space-y-2 border-t border-black/5 pt-3">{request.history.map(version => <p key={version.id} className="text-xs text-ink/70"><strong>v{version.version_no}</strong> · {version.title} · {formatDate(version.created_at)}</p>)}</div>}</div>)}</div></Card>}
    </div>
    {!(activeTab === 'today' && awarded) && isClient && project.status !== 'archived' && <div className="flex flex-col gap-3 border-t border-black/[0.08] pt-6 sm:flex-row sm:items-center sm:justify-between"><p className="text-sm text-ink/65">Abandonner archive le projet ; il reste consultable dans votre historique.</p><button type="button" onClick={() => void archive()} className="inline-flex min-h-11 items-center gap-2 self-start rounded-xl bg-white px-4 text-sm font-semibold text-red-700 ring-1 ring-inset ring-red-200 transition hover:bg-red-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 sm:self-auto"><Archive size={16} aria-hidden="true" />Abandonner le projet</button></div>}
  </section>;
}
