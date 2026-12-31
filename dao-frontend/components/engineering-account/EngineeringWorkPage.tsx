'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { mandateLive, plannedVisit, readEngineeringWork, siteName, type EngineeringWork, type ExpertMission, type Mandate, type Study } from '../../lib/engineering-work';
import ProjectHero from '../project-tabs/ProjectHero';
import { Card, Input, SectionHeading, StatusBadge, ToolButton, type StatusTone } from '../ui';
import EngineeringInspections from '../EngineeringInspections';
import EngineeringLocalObservation from '../EngineeringLocalObservation';
import EngineeringSchedule from '../EngineeringSchedule';
import EngineeringStudyFiles from '../EngineeringStudyFiles';
import EngineeringStudyQuestions from '../EngineeringStudyQuestions';
import AdvisedLots from './AdvisedLots';
import ControlledLots from './ControlledLots';
import MandateProposal from './MandateProposal';

type View = 'sites' | 'controls' | 'studies';
type Scope = { project_id: string; title: string | null; lots: { id: string; title: string; scope: string }[] };
type State = [label: string, tone: StatusTone];

const heroes: Record<View, { title: string; photo: string; text: string }> = {
  sites: { title: 'Mes chantiers', photo: '/simulateur/construire.webp', text: 'Les chantiers où un Client vous a confié une mission.' },
  controls: { title: 'Contrôles et visites', photo: '/simulateur/analyse.webp', text: 'Les travaux à contrôler et vos visites.' },
  studies: { title: 'Plans et études', photo: '/simulateur/plans.webp', text: 'Les plans et les études que vous préparez.' },
};
const mandateStates: Record<string, State> = { proposed: ['À accepter', 'action'], active: ['Active', 'success'], declined: ['Refusée', 'neutral'], revoked: ['Arrêtée', 'neutral'], completed: ['Terminée', 'neutral'] };
const studyStates: Record<string, State> = { to_prepare: ['À faire', 'action'], in_progress: ['En cours', 'waiting'], submitted: ['Transmise', 'neutral'], changes_requested: ['À corriger', 'problem'], technically_received: ['Reçue par le Client', 'success'], completed: ['Terminée', 'success'] };
const missionStates: Record<string, State> = { to_prepare: ['À contrôler', 'action'], in_progress: ['En cours', 'waiting'], submitted: ['Transmis', 'neutral'], completed: ['Terminé', 'success'], conflicted: ['Conflit déclaré', 'problem'], recused: ['Récusé', 'neutral'] };
const capabilities: Record<string, string> = { view_technical_scope: 'Voir le périmètre', view_shared_plans: 'Voir les plans partagés', submit_study: 'Déposer une étude', propose_technical_change: 'Proposer une modification', answer_technical_question: 'Répondre aux questions', propose_schedule: 'Proposer le planning', inspect: 'Contrôler', submit_observation: 'Déposer un constat', view_shared_evidence: 'Voir les preuves partagées', prepare_report: 'Préparer un rapport', prepare_client_decision: 'Préparer une décision' };
const kinds: Record<string, string> = { local_representative: 'Représentation locale', coordinator: 'Coordination externe' };
const soft = 'text-[13px] leading-snug text-[#5E584F]';
const date = (value: string) => new Date(value).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

function Item({ id, title, hint, state, children }: { id: string; title: string; hint: ReactNode; state: State; children?: ReactNode }) {
  return <li id={id} className="scroll-mt-24 space-y-3 rounded-tile border border-deck-line p-4">
    <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h3 className="break-words font-bold text-ink">{title}</h3><p className={`break-words ${soft}`}>{hint}</p></div><StatusBadge vivid tone={state[1]}>{state[0]}</StatusBadge></div>
    {children}
  </li>;
}

export default function EngineeringWorkPage({ view }: { view: View }) {
  const [work, setWork] = useState<EngineeringWork | null>(null);
  const [scope, setScope] = useState<Record<string, Scope>>({});
  const [conflict, setConflict] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setWork(await readEngineeringWork()); setScope({}); setError(''); } catch (problem) { setError(problem instanceof Error ? problem.message : 'Chargement impossible.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  // Un lien de notification vise une mission précise, affichée après la lecture.
  const ready = Boolean(work);
  useEffect(() => { if (ready && window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: 'start' }); }, [ready]);

  async function command(name: string, input: Record<string, unknown>, failure: string) {
    setBusy(true); setError('');
    const { error: problem } = await supabaseBrowser().rpc(name, input);
    if (problem) setError(failure); else await load();
    setBusy(false);
    return !problem;
  }
  const study = (id: string, action: string) => command('engineering_study_command', { p_action: action, p_input: { study_id: id }, p_idempotency_key: crypto.randomUUID() }, 'Impossible de modifier l’étude. Vérifiez que la mission est encore active.');
  const expert = (id: string, action: string, note: string | null = null) => command('engineering_expert_command', { p_action: action, p_input: { mission_id: id, note }, p_idempotency_key: crypto.randomUUID() }, 'Action refusée : vérifiez la mission et les liens d’intérêts.');
  async function showScope(id: string) {
    setBusy(true); setError('');
    const { data, error: problem } = await supabaseBrowser().rpc('engineering_mandate_scope', { p_mandate_id: id });
    if (problem) setError('Le périmètre technique n’est plus accessible.'); else setScope(now => ({ ...now, [id]: data as Scope }));
    setBusy(false);
  }

  const hero = heroes[view];
  const mandateOf = (id: string) => work?.mandates.find(mandate => mandate.id === id);
  // Un compte sans l'espace architecte (Artisan mandaté) garde tout sur une page : son menu n'a pas les deux autres.
  const everything = view === 'sites' && !work?.engineer;
  const proposals = work?.mandates.filter(mandate => mandate.status === 'proposed') ?? [];
  const mandates = work?.mandates.filter(mandate => mandate.status !== 'proposed') ?? [];
  const planning = mandates.filter(mandate => mandateLive(mandate) && mandate.capabilities.includes('propose_schedule'));
  const local = mandates.filter(mandate => mandateLive(mandate) && mandate.mandate_kind === 'local_representative' && mandate.capabilities.includes('submit_observation'));

  const mandateItem = (mandate: Mandate) => <Item key={mandate.id} id={`engineering-mandate-${mandate.id}`} title={siteName(work!, mandate.project_id)} state={mandate.status === 'active' && !mandateLive(mandate) ? ['Expirée', 'neutral'] : mandateStates[mandate.status] ?? [mandate.status, 'neutral']}
    hint={<>{mandate.responsibility} · {kinds[mandate.mandate_kind] ?? 'Mission technique'} · {mandate.request_id ? 'Un lot' : 'Tout le chantier'}<span className="block">{mandate.capabilities.map(item => capabilities[item] ?? item).join(' · ')}</span></>}>
    {mandateLive(mandate) && mandate.capabilities.includes('view_technical_scope') && !scope[mandate.id] && <ToolButton disabled={busy} onClick={() => void showScope(mandate.id)}>Voir les travaux</ToolButton>}
    {scope[mandate.id] && <ul className="space-y-2 rounded-field bg-sand p-3">{scope[mandate.id].lots.map(lot => <li key={lot.id} className="text-sm"><strong>{lot.title}</strong> · {lot.scope}</li>)}</ul>}
  </Item>;

  const studyItem = (item: Study) => {
    const live = mandateLive(mandateOf(item.mandate_id));
    const next = ({ to_prepare: ['start', 'Démarrer'], changes_requested: ['restart', 'Reprendre'], in_progress: ['submit', 'Transmettre au Client'] } as Record<string, [string, string]>)[item.status];
    return <Item key={item.id} id={`engineering-study-${item.id}`} title={item.title} state={studyStates[item.status] ?? [item.status, 'neutral']}
      hint={<>{siteName(work!, item.project_id)} · {item.description}<span className="block">À remettre : {item.expected_deliverables.join(', ')}{item.due_at && ` · Pour le ${date(item.due_at)}`}</span></>}>
      <EngineeringStudyFiles studyId={item.id} canUpload={Boolean(live && item.status === 'in_progress')} /><EngineeringStudyQuestions studyId={item.id} />
      {next && <ToolButton className="min-h-11" disabled={busy || !live} onClick={() => void study(item.id, next[0])}>{next[1]}</ToolButton>}
    </Item>;
  };

  const missionItem = (item: ExpertMission) => {
    const live = mandateLive(mandateOf(item.mandate_id));
    const next = ({ to_prepare: ['start', 'Démarrer'], in_progress: ['submit', 'Transmettre au Client'], conflicted: ['recuse', 'Se récuser'] } as Record<string, [string, string]>)[item.status];
    const note = conflict[item.id]?.trim() ?? '';
    const planned = ['to_prepare', 'in_progress'].includes(item.status) && plannedVisit(work!, item.id);
    return <Item key={item.id} id={`engineering-mission-${item.id}`} title={item.title} state={planned ? ['Visite prévue', 'neutral'] : missionStates[item.status] ?? [item.status, 'neutral']}
      hint={<>{siteName(work!, item.project_id)} · {item.scope}<span className="block">À examiner : {item.points_to_examine.join(', ')}{item.due_at && ` · Pour le ${date(item.due_at)}`}</span></>}>
      {['in_progress', 'submitted', 'completed'].includes(item.status) && <EngineeringInspections missionId={item.id} projectId={item.project_id} canEdit={Boolean(live && item.status === 'in_progress')} />}
      {next && <ToolButton className="min-h-11" disabled={busy || !live} onClick={() => void expert(item.id, next[0])}>{next[1]}</ToolButton>}
      {['to_prepare', 'in_progress'].includes(item.status) && <details><summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-teal">Déclarer un lien d’intérêts</summary>
        <div className="flex flex-wrap gap-2"><Input aria-label="Lien d’intérêts à déclarer" className="min-w-0 flex-[1_1_240px]" value={conflict[item.id] ?? ''} onChange={event => setConflict(now => ({ ...now, [item.id]: event.target.value }))} /><ToolButton className="min-h-11" disabled={busy || !live || !note} onClick={() => void expert(item.id, 'declare_conflict', note)}>Déclarer</ToolButton></div></details>}
    </Item>;
  };

  const list = (title: string, empty: string, items: ReactNode[]) => <Card role="region" aria-label={title} className="space-y-3 p-4 lg:p-5">{title !== hero.title && <h2 className="text-lg font-bold tracking-tight text-ink">{title}</h2>}{items.length ? <ul className="space-y-3">{items}</ul> : <p className="text-sm text-black/60">{empty}</p>}</Card>;
  return <section className="space-y-3.5">
    <ProjectHero slim back={work && !work.engineer ? { href: '/app/profile', label: 'Mon profil' } : undefined} photo={hero.photo} title={hero.title} titleId="engineering-title" as="h1">{hero.text}</ProjectHero>
    {error && <Card className="flex flex-wrap items-center justify-between gap-3 p-4"><p role="alert" className="text-sm font-semibold text-red-700">{error}</p>{!work && <ToolButton onClick={() => void load()}>Réessayer</ToolButton>}</Card>}
    {!work ? !error && <div aria-busy="true"><p role="status" className="sr-only">Chargement de vos missions…</p><div className="h-40 animate-pulse rounded-panel bg-black/[0.06]" /></div> : <>
      {view === 'sites' && <>
        {proposals.map(mandate => <MandateProposal key={mandate.id} mandate={mandate} work={work} onAnswered={load} onError={setError} />)}
        {list('Mes missions', proposals.length ? 'Répondez à la proposition ci-dessus pour commencer.' : 'Aucune mission reçue. Un Client vous ajoute à son chantier, puis vous acceptez.', mandates.map(mandateItem))}
        {planning.length > 0 && <Card className="space-y-3 p-4 lg:p-5"><SectionHeading title="Planning" description="Proposez des dates. Le Client et l’entreprise gardent la validation." />{planning.map(mandate => <div key={mandate.id}><p className="font-semibold">{siteName(work, mandate.project_id)}</p><EngineeringSchedule mandateId={mandate.id} /></div>)}</Card>}
        {local.length > 0 && <Card className="space-y-3 p-4 lg:p-5"><SectionHeading title="Visites du représentant local" description="Les constats sont datés et transmis au Client. Ils ne valident ni travaux, ni contrat, ni paiement." />{local.map(mandate => <div key={mandate.id}><p className="font-semibold">{siteName(work, mandate.project_id)}</p><EngineeringLocalObservation mandateId={mandate.id} /></div>)}</Card>}
      </>}
      {everything && work.offers.length > 0 && <AdvisedLots lots={work.offers} />}
      {(view === 'studies' || everything) && list('Plans et études', 'Aucune étude confiée.', work.studies.map(studyItem))}
      {(view === 'controls' || everything) && (work.controlled.length > 0 ? <ControlledLots work={work} /> : null)}
      {(view === 'controls' || everything) && (work.missions.length > 0 || !work.controlled.length) && list(work.controlled.length ? 'Autres missions de contrôle' : view === 'controls' ? hero.title : 'Contrôles', 'Aucun contrôle confié.', work.missions.map(missionItem))}
    </>}
  </section>;
}
