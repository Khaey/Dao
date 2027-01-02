'use client';

import { primaryAction } from '../../../../components/ui/primary-action';
import Link from 'next/link';
import { Camera, ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import NativeExecutionLiveTable from '../../../../components/execution-native/NativeExecutionLiveTable';
import SiteExecutionJournal from '../../../../components/SiteExecutionJournal';
import ControlCards from '../../../../components/technical-controls/ControlCards';
import LotDocumentsCard from '../../../../components/documents/LotDocumentsCard';
import AgreementLinks from '../../../../components/precontract/AgreementLinks';
import ProjectTakeoffs from '../../../../components/takeoffs/ProjectTakeoffs';
import LotPayments from '../../../../components/payments/LotPayments';
import ProjectReception from '../../../../components/reception/ProjectReception';
import { ChoicePage, ContractorChoices, NewChoice } from '../../../../components/material-choices/MaterialChoices';
import LotScopeChanges from '../../../../components/execution-native/LotScopeChanges';
import { Card, SectionHeading } from '../../../../components/ui';
import ProjectHero from '../../../../components/project-tabs/ProjectHero';
import { SupplyCard } from '../../../../components/supply/BuyerPages';
import { defaultProjectPhoto } from '../../../../../dao-backend/src/project-journey/hero';
import { useLiveJournals } from '../../../../components/artisan/AwardedWork';
import { supabaseBrowser } from '../../../../lib/supabase-browser';
import { isDaoStaff, type AppRole } from '../../../../lib/roles';

type Section = 'planning' | 'journal' | 'metres' | 'perimetre' | 'choix' | 'versements' | 'reception' | 'documents' | 'conditions';
type ProjectDocument = { id: string; owner_id: string; original_name: string; status: string; share_scope: string };
const sectionLabels: Record<Section, string> = { planning: 'Lots et planning', journal: 'Carnet de chantier', metres: 'Quantités réalisées', perimetre: 'Modifications des travaux', choix: 'Choix du Client', versements: 'Paiements', reception: 'Réception', documents: 'Documents', conditions: 'Conditions' };
const sectionFromQuery = (wanted: string | null): Section => wanted && Object.prototype.hasOwnProperty.call(sectionLabels, wanted) ? wanted as Section : 'planning';

/**
 * « Suivi du chantier » (#387 phase 2): the single entry for following works. Every existing module stays, grouped in
 * contextual sections: lots, dates, Gantt, dependencies, milestones, quality and situations (planning); progress and
 * interventions (journal); plans and documents; conditions. A section appears only when the viewer's real rights
 * make it answer (journal API, agreement API, document RLS); nothing here widens access.
 */
export default function ProjectFollowUpPage() {
  const { projectId } = useParams<{ projectId: string }>();
  // Staff arrive from « Suivi terrain » (?from=dao) and go back there, not to a client list.
  const [fromDao, setFromDao] = useState(false);
  const [viewer, setViewer] = useState<{ userId: string; owner: boolean; staff: boolean } | null>(null);
  const [documents, setDocuments] = useState<ProjectDocument[]>([]);
  const search = useSearchParams(), choiceParam = search.get('choix');
  const sectionParam = search.get('section'), requestedLot = search.get('lot');
  const [section, setSection] = useState<Section>(() => sectionFromQuery(sectionParam));
  useEffect(() => { setSection(sectionFromQuery(sectionParam)); }, [sectionParam]);
  const [settled, setSettled] = useState(false);
  const journals = useLiveJournals(projectId ? [projectId] : []);
  const journalLive = journals.includes(projectId);

  useEffect(() => {
    setFromDao(new URLSearchParams(window.location.search).get('from') === 'dao');
  }, []);
  useEffect(() => {
    let active = true;
    void (async () => {
      const supabase = supabaseBrowser();
      const { data } = await supabase.auth.getUser();
      if (!data.user) return;
      const [project, roles, docs] = await Promise.all([
        supabase.from('projects').select('client_id').eq('id', projectId).maybeSingle(),
        supabase.from('user_roles').select('role').eq('user_id', data.user.id),
        // Evidence remains governed by document RLS: only documents this user may already read are offered.
        supabase.from('documents').select('id,owner_id,share_scope,original_name,status').eq('project_id', projectId),
      ]);
      if (!active) return;
      setViewer({ userId: data.user.id, owner: project.data?.client_id === data.user.id, staff: isDaoStaff(((roles.data ?? []) as { role: AppRole }[]).map(row => row.role)) });
      setDocuments((docs.data ?? []) as ProjectDocument[]);
    })().catch(() => {}).finally(() => { if (active) setSettled(true); });
    return () => { active = false; };
  }, [projectId]);

  // #577 (07/11/2026) : métrés d'exécution du Client propriétaire, du gestionnaire affecté et de l'Admin (la base décide).
  // #587 : modifications des travaux des lots attribués (Client, Artisan titulaire ; staff en lecture — la base décide).
  const available: Section[] = ['planning', ...(journalLive ? ['journal' as const] : []), ...(viewer && (viewer.owner || viewer.staff) ? ['metres' as const] : []), ...(viewer ? ['perimetre' as const, 'versements' as const, 'reception' as const] : []), ...(viewer && !viewer.owner && !viewer.staff ? ['choix' as const] : []), ...(viewer && !viewer.staff ? ['documents' as const, 'conditions' as const] : [])];
  const current = available.includes(section) ? section : 'planning';
  // Section demandée par le lien, droits pas encore lus : attendre, sans lire tout le planning pour rien (#992).
  const waiting = section !== 'planning' && current === 'planning' && !settled;
  // Sur PC, les sections complémentaires restent sous « Plus ». Sur mobile, elles sont toutes accessibles dans la rangée défilante.
  const [showAll, setShowAll] = useState(false);
  const later = available.filter(item => ['metres', 'perimetre', 'conditions'].includes(item) && item !== current);
  const showTab = useCallback((tab: HTMLButtonElement | null) => {
    const row = tab?.closest('nav');
    if (!tab || !row || row.scrollWidth <= row.clientWidth) return;
    const bounds = row.getBoundingClientRect(), item = tab.getBoundingClientRect();
    if (item.left < bounds.left) row.scrollLeft -= bounds.left - item.left;
    else if (item.right > bounds.right) row.scrollLeft += item.right - bounds.right;
  }, []);
  const choose = (next: Section) => {
    setSection(next);
    try { const url = new URL(window.location.href); if (next === 'planning') url.searchParams.delete('section'); else url.searchParams.set('section', next); url.searchParams.delete('choix'); url.searchParams.delete('de'); url.searchParams.delete('lot'); window.history.replaceState(null, '', url.pathname + url.search); } catch { /* history indisponible */ }
  };

  const choicesHome = { href: `/app/native-execution/${projectId}?section=choix`, label: 'Choix du Client' };
  if (current === 'choix' && choiceParam) return <div className="mx-auto w-full max-w-7xl">{choiceParam === 'nouveau' ? <NewChoice projectId={projectId} home={choicesHome} from={search.get('de')} /> : <ChoicePage key={choiceParam} projectId={projectId} choiceId={choiceParam} home={choicesHome} />}</div>;

  return <section className="mx-auto w-full max-w-7xl space-y-4">
    <ProjectHero slim back={fromDao ? { href: '/app/dao/tracking', label: 'Suivi terrain' } : { href: '/app/projects', label: 'Mes chantiers' }} photo={defaultProjectPhoto('construction')} title="Suivi du chantier" titleId="follow-up-title" as="h1">Avancement, dates et documents de vos lots, au même endroit.</ProjectHero>
    {available.length > 1 && <div>
      <p id="followup-scroll-hint" className="mb-1 text-xs text-ink/70 min-[701px]:hidden">Faites défiler horizontalement pour voir toutes les sections.</p>
      <nav aria-label="Sections du suivi" aria-describedby="followup-scroll-hint" tabIndex={0} className="pt-2 -mx-1 overflow-x-auto px-1 py-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink">
        <div className="flex min-w-max gap-2">{available.map(item => <button key={item} type="button" ref={current === item ? showTab : undefined} onFocus={event => showTab(event.currentTarget)} aria-current={current === item ? 'true' : undefined} onClick={() => choose(item)}
          className={'min-h-11 whitespace-nowrap rounded-chip border px-2.5 py-1.5 text-sm font-semibold leading-tight focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ' + (!showAll && later.includes(item) ? 'min-[701px]:hidden ' : '') + (current === item ? 'border-vif bg-vif text-ink' : 'border-deck-line bg-deck-card text-ink hover:bg-sand')}>{sectionLabels[item]}</button>)}
          {later.length > 0 && <button type="button" aria-expanded={showAll} onClick={() => setShowAll(value => !value)} className="hidden min-[701px]:inline-flex min-h-11 items-center rounded-chip border border-deck-line bg-transparent px-2.5 py-1.5 text-sm font-semibold text-ink hover:bg-sand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">{showAll ? 'Moins' : 'Plus'}</button>}</div>
      </nav>
    </div>}
    {waiting && <Card className="p-5 text-sm text-ink/70"><p role="status">Chargement…</p></Card>}
    {current === 'planning' && !waiting && <>
      {viewer && !viewer.staff && <ControlCards projectId={projectId} />}
      {viewer && !viewer.staff && <SupplyCard projectId={projectId} />}
      <NativeExecutionLiveTable projectId={projectId} onOpenJournal={journalLive ? () => choose('journal') : undefined} />
      <Link href={`/app/native-execution/${projectId}/reception`} className="inline-flex min-h-10 items-center text-sm font-semibold text-teal hover:underline">Bilan technique de réception (PDF) →</Link>
    </>}
    {current === 'journal' && viewer && <>
      {!viewer.staff && <Link href={`/app/carnet/${projectId}`} className="flex min-h-14 items-center gap-3 rounded-panel border border-deck-line bg-deck-card px-4 py-3 hover:border-vif"><Camera size={22} aria-hidden="true" className="shrink-0 text-teal" /><span className="min-w-0 flex-1"><span className="block font-bold text-ink">Carnet photo</span><span className="block text-sm text-ink/70">Une photo suffit : l’autre partie est prévenue.</span></span><ChevronRight size={18} aria-hidden="true" className="shrink-0 text-ink/50" /></Link>}
      <p className="rounded-xl bg-sand px-4 py-3 text-sm text-black/65">Avancement, interventions, jalons et observations déclarés pour vos lots. Une intervention avec quantité ne crée pas de situation de travaux : la situation se prépare à part, dans « Lots et planning ».</p>
      <SiteExecutionJournal projectId={projectId} userId={viewer.userId} documents={documents} requestId={search.get('request_id')} eventId={search.get('event_id')} />
    </>}
    {current === 'metres' && <>
      <p className="rounded-xl bg-sand px-4 py-3 text-sm text-black/65">Métrés d’exécution des ouvrages attribués : dimensions relevées sur le chantier, avec leur provenance, leurs révisions et leur validation. Ils ne modifient ni la version attribuée, ni le budget prévisionnel, ni aucun paiement.</p>
      <ProjectTakeoffs projectId={projectId} mode="execution" />
    </>}
    {current === 'perimetre' && viewer && <LotScopeChanges projectId={projectId} requestedLot={requestedLot} canSeeTakeoffs={viewer.owner || viewer.staff} />}
    {current === 'choix' && <ContractorChoices projectId={projectId} home={choicesHome} />}
    {current === 'versements' && viewer && <LotPayments projectId={projectId} />}
    {current === 'reception' && viewer && <ProjectReception projectId={projectId} />}
    {current === 'documents' && viewer && (viewer.owner
      ? <Card className="p-5 sm:p-6"><SectionHeading title="Plans et documents du chantier" description="Versions, partage par lot et revue technique se gèrent dans l’onglet Documents du chantier." /><Link href={`/app/projects/${projectId}?tab=documents`} className={`mt-4 inline-flex min-h-11 items-center rounded-xl px-4 text-sm font-semibold ${primaryAction}`}>Ouvrir les documents du chantier</Link></Card>
      : <LotDocumentsCard projectId={projectId} userId={viewer.userId} />)}
    {current === 'conditions' && <Card className="space-y-4 p-5 sm:p-6">
      <SectionHeading title="Conditions et calendrier" description="Accord facultatif entre le Client et l’Artisan, lot par lot. Il ne signe aucun contrat et ne déclenche aucun paiement." />
      <AgreementLinks projectId={projectId} />
      <p className="text-xs text-black/55">Aucune entrée n’apparaît si vous n’êtes pas partie à une attribution active de ce chantier.</p>
    </Card>}
  </section>;
}
