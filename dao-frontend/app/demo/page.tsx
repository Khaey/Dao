'use client';

import { useEffect, useState } from 'react';
import { ArrowRight, LayoutDashboard, HardHat, House, RotateCcw } from 'lucide-react';
import { Badge, Button, Card, Input, PageHeader, SectionHeading, StatCard, SidePanel } from '../../components/ui';
import { formatMillimes } from '../../lib/money';

import { DashboardView } from '../../components/dashboard/DashboardOverview';
import { AwardedProjectsView } from '../../components/artisan/AwardedWork';
import ProjectHero, { ProgressRing } from '../../components/project-tabs/ProjectHero';
import TodaySynthesis from '../../components/project-tabs/TodaySynthesis';
import ProjectBudget from '../../components/execution-native/ProjectBudget';
import PlanningGantt from '../../components/project-tabs/PlanningGantt';
import { MobileNavigation, ProjectTreeView, projectTabIcons } from '../app/RoleNav';
import { synthesisHeadline } from '../../../dao-backend/src/project-journey/today';
import { PROJECT_TABS, type ProjectTab } from '../../../dao-backend/src/project-journey/navigation';
import { envelope, scenario, illustrations, title, today, type Quote } from './chantier';

type Screen = ProjectTab | 'dashboard';
const roles = [
  { name: 'Client', icon: House, photo: 'r1', action: 'Suivez le budget et choisissez la finition de la terrasse.' },
  { name: 'Artisan', icon: HardHat, photo: 'chantier', action: 'Ouvrez une demande et chiffrez la pose du carrelage.' },
] as const;
type Role = typeof roles[number]['name'];
const link = 'min-h-9 sm:min-h-11 font-semibold text-teal underline underline-offset-4';
const grid = 'grid gap-4 md:grid-cols-2';

// One in-memory session per document. Replacing the subtree clears every draft.
export default function Demo() {
  const [session, reset] = useState(0);
  useEffect(() => {
    const end = Date.now() + 15 * 60_000;
    const restart = () => reset(session + 1);
    const check = () => { if (Date.now() >= end) restart(); };
    const timer = window.setTimeout(restart, end - Date.now());
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pageshow', check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pageshow', check);
    };
  }, [session]);
  return <div className="min-h-screen bg-sand text-ink">
    <div className="sticky top-0 z-30 hidden bg-ink text-white sm:block">
      <div className="mx-auto flex max-w-screen-2xl items-center justify-between gap-2 px-4 py-1 text-xs font-semibold sm:text-sm">
        <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-vif" />Mode démonstration</span>
        <button className="flex min-h-9 items-center gap-2 sm:min-h-11" onClick={() => reset(session + 1)}><RotateCcw size={15}/>Recommencer</button>
      </div>
    </div>
    <Session key={session} restart={() => reset(session + 1)} />
  </div>;
}

function Session({ restart }: { restart: () => void }) {
  const [role, choose] = useState<Role>();
  const [screen, setScreen] = useState<Screen>('dashboard');
  const [menu, showMenu] = useState(false);
  const [progress, update] = useState(60);
  const [decision, decide] = useState('');
  const [quote, setQuote] = useState<Quote>();
  const [photo, enlarge] = useState('');
  const client = role === 'Client';
  const open = (next: Screen) => { setScreen(next); showMenu(false); };
  useEffect(() => { window.scrollTo(0, 0); }, [role, screen]);

  if (!role) return <main className="mx-auto max-w-5xl space-y-7 px-5 py-7">
    <p className="flex items-center gap-2 text-xs font-semibold text-ink/70 sm:hidden"><span aria-hidden="true" className="h-2 w-2 rounded-full bg-vif" />Mode démonstration</p>
    <a href="/" className="text-2xl font-bold">D.A.O<span className="text-vif">.</span></a>
    <PageHeader eyebrow="Villa Jasmin · Sousse · R+1 · 180 m²" title="Quel rôle voulez-vous essayer ?"
      description="Explorez le même chantier fictif des deux côtés. Les montants sont illustratifs. Tout s’efface après 15 minutes ou au rechargement." />
    {!role && <div className={grid}>{roles.map(({ name, icon: Icon, action, photo }) =>
      <button key={name} onClick={() => choose(name)} className="group overflow-hidden rounded-panel border border-deck-line bg-deck-card text-left transition hover:border-teal focus-visible:ring-2 focus-visible:ring-teal">
        <img alt="" src={'/simulateur/' + photo + '.webp'} className="h-28 w-full object-cover md:h-48" />
        <span className="block p-5">
          <span className="flex items-center gap-2 text-xl font-bold"><Icon className="text-teal" size={21}/>{name}<ArrowRight className="ml-auto text-teal" size={20}/></span>
          <span className="mt-2 block text-sm text-ink/75">{action}</span>
        </span>
      </button>)}</div>}
    <a className={"inline-flex items-center " + link} href="/auth/register">Créer mon vrai projet</a>
  </main>;

  const { data, delays, photos, gantt, rows, budget, total } = scenario(client, progress, decision, quote);
  const visible: ProjectTab[] = client ? PROJECT_TABS.map(t => t.id) : ['today','works','planning','proofs','documents','history'];
  const shortcuts: Screen[] = client ? ['today','decisions','works','planning'] : ['dashboard','works','planning','proofs'];
  const label = (id: Screen) => id === 'dashboard' ? 'Accueil' : PROJECT_TABS.find(t => t.id === id)!.label;
  const nav = <nav aria-label="Menu du chantier" className="space-y-3">
    <button className="flex items-center gap-3 p-3 font-semibold" onClick={() => open('dashboard')}><LayoutDashboard size={19}/>Tableau de bord</button>
    <ProjectTreeView title={title} current={screen} decisionCount={data.decisions_pending} visible={visible}
      href={id => '#' + id} onNavigate={(event, id) => { event.preventDefault(); open(id); }} />
    {!client && <button className={link} onClick={() => open('consultation')}>Mes devis</button>}
  </nav>;
  const amount = quote && formatMillimes(quote.amount);
  function switchTo(next: Role, destination: Screen) {
    choose(next);
    open(destination);
  }
  const note = quote && <p role="status" className="font-semibold">Terrasse · {amount} TTC · {quote.status === 'accepted' ? 'Devis retenu' : quote.status === 'declined' ? 'Devis refusé' : 'En attente du Client'}</p>;
  const list = (items: string[]) => <Card className="divide-y divide-deck-line">{items.map(text => <p key={text} className="py-3">{text}</p>)}</Card>;
  const log = [
    ...(quote ? ['22 déc. · Devis terrasse de ' + amount + ' TTC · ' + ({pending:'proposé',accepted:'retenu',declined:'refusé'})[quote.status]] : []),
    ...(decision ? ['22 déc. · Finition de la terrasse retenue · ' + decision] : []),
    '22 déc. · Carrelage intérieur · ' + progress + ' % déclarés',
    '21 déc. · Illustration de la terrasse ajoutée',
    ...(client ? ['19 déc. · Vitrages de la cuisine décalés du 24 au 28 décembre'] : []),
    '7 déc. · Début de pose du carrelage',
  ];
  return <div className="flex min-h-screen bg-sand bg-[linear-gradient(rgba(20,33,31,.035)_1px,transparent_1px),linear-gradient(90deg,rgba(20,33,31,.035)_1px,transparent_1px)] bg-[size:48px_48px]">
    <aside className="hidden w-64 shrink-0 border-r border-deck-line bg-deck-card/80 lg:block">
      <div className="sticky top-14 max-h-[calc(100dvh-4rem)] overflow-y-auto p-4">
        <a href="/" className="block p-3 text-[26px] font-bold">D.A.O<span className="text-vif">.</span></a>
        {nav}
      </div>
    </aside>
    <div className="min-w-0 flex-1">
      <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-deck-line bg-deck-card/95 px-4 py-1 text-[13px] backdrop-blur sm:static sm:flex-wrap sm:bg-deck-card sm:px-7 sm:py-2 sm:text-sm">
        <div><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-vif sm:hidden" aria-hidden="true" /><span className="sm:hidden">Démo · </span><b>{role}</b> · {client ? 'Inès' : 'Atelier Mosaïque'}<p className="hidden text-xs text-ink/70 sm:block">Projet fictif · 22 déc. 2026</p></div>
        <div className="flex shrink-0 items-center gap-3">
          <button type="button" aria-label="Recommencer" className="flex min-h-9 items-center text-ink/70 sm:hidden" onClick={restart}><RotateCcw size={15} aria-hidden="true" /></button>
          <button aria-label="Changer de rôle" className={link} onClick={() => { choose(undefined); open('dashboard'); }}><span className="sm:hidden">Rôle</span><span className="hidden sm:inline">Changer de rôle</span></button>
          <a href="/auth/register" aria-label="Créer mon vrai projet" className="font-semibold text-teal underline-offset-2 hover:underline sm:rounded-control sm:bg-teal sm:px-3 sm:py-3 sm:text-white sm:no-underline"><span className="sm:hidden">Créer mon projet</span><span className="hidden sm:inline">Créer mon vrai projet</span></a>
        </div>
      </header>
      <main className="mx-auto max-w-[1500px] space-y-5 px-4 pb-28 pt-5 sm:px-6 lg:px-10 [&_.grid>*]:min-w-0">
        {screen === 'dashboard' && (client ?
          <DashboardView loaded={[{ id:data.project_id,title,projectType:'construction',today:data,delays }]} illustrations={illustrations} open={open}
            aside={<Card className="space-y-3"><SectionHeading title="À faire" description={data.decisions_pending ? data.decisions_pending === 1 ? 'Terrasse · Une décision à traiter' : 'Terrasse · Deux décisions à traiter' : 'Toutes les décisions sont traitées.'}/>
              <Button onClick={() => open('decisions')}>Voir les décisions</Button></Card>} /> :
          <>
            <PageHeader eyebrow="Tableau de bord artisan" title="Bonjour Yassine" description="Atelier Mosaïque · Revêtements de sols et murs" />
            <AwardedProjectsView states={{}} onFollow={() => open('today')} projects={[{ projectId:data.project_id,title,awardIds:[],publicationId:null,
              lots:data.lots.map(l => ({ awardItemId:l.award_item_id, awardId:l.award_item_id,title:l.title,agreedMillimes:l.agreed_millimes,bidVersionId:l.request_id })) }]} />
            <Card className="space-y-4"><SectionHeading eyebrow="Mes demandes" title="Carrelage de la terrasse" description="Villa Jasmin · Sousse · 40 m² · Réponse souhaitée le 27 décembre" />
              {note}<Button onClick={() => open('consultation')}>Ouvrir la demande</Button></Card>
          </>)}
        {screen !== 'dashboard' && screen !== 'today' && <PageHeader eyebrow={title} title={screen === 'consultation' && !client ? 'Mes devis' : label(screen)} />}
        {screen === 'today' && <>
          <ProjectHero photo="/simulateur/r1.webp" title={title} as="h1" row aside={<ProgressRing percent={data.global_percent}/>}>
            <p>{synthesisHeadline(data, client ? 4 : 0)}</p>
          </ProjectHero>
          {client ? <TodaySynthesis data={data} delays={delays} decisions={data.decisions_pending} illustrations={illustrations}
            onOpenDecisions={() => open('decisions')} onOpenProofs={() => open('proofs')} /> :
            <Card className="space-y-4"><SectionHeading title="Mes travaux" description={'Carrelage intérieur · ' + progress + ' % déclarés'} />
              <Button onClick={() => open('works')}>Déclarer mon avancement</Button></Card>}
        </>}
        {screen === 'planning' && <Card className="space-y-4"><SectionHeading title="Planning des travaux" description={client ? 'Vitrages de la cuisine · Livraison décalée de 4 jours au 28 décembre.' : 'Vos lots attribués'}/><PlanningGantt rows={gantt} today={today}/></Card>}
        {client && screen === 'budget' && <>
          <div className={grid}><StatCard label="Budget initial" value={formatMillimes(envelope)}/><StatCard label="Budget non attribué" value={formatMillimes(envelope-total)}/></div>
          <ProjectBudget read={{state:'ready',data:budget}}/>
        </>}
        {screen === 'works' && <>
          {!client && <Progress value={progress} save={update}/>}
          <div className={grid}>{data.lots.map((lot,i) => <StatCard key={lot.request_id} label={lot.title} value={lot.percent + ' %'} progress={lot.percent} tone="action"
            hint={rows[i][8] + ' · ' + lot.contractor_name + ' · ' + formatMillimes(lot.agreed_millimes)} />)}</div>
        </>}
        {client && screen === 'decisions' && <>
          <Card className="space-y-4"><Badge tone={decision ? 'success':'waiting'}>{decision ? 'Décision prise' : 'Décision attendue'}</Badge>
            <SectionHeading title="Quelle finition pour la terrasse ?" description="Choisissez la couleur du carrelage antidérapant sans supplément."/>
            {decision ? <p role="status">Finition retenue · {decision}</p> : <div className="flex gap-2">{['Sable','Terre cuite'].map(c => <Button key={c} onClick={() => decide(c)}>{c}</Button>)}</div>}
          </Card>
          <Card className="space-y-3"><SectionHeading title="Pose sur terrasse · 40 m²" description="Atelier Mosaïque · Fourniture par le Client"/>
            {note ?? <button className={link} onClick={() => switchTo('Artisan','consultation')}>Préparer le devis en tant qu’Artisan →</button>}
            {quote?.status === 'accepted' && <Button onClick={() => open('budget')}>Voir le budget actualisé</Button>}
            {quote?.status === 'pending' && <div className="flex gap-3"><Button onClick={() => setQuote({...quote,status:'accepted'})}>Retenir le devis</Button><button className={link} onClick={() => setQuote({...quote,status:'declined'})}>Refuser</button></div>}
          </Card>
        </>}
        {screen === 'consultation' && (client ? <Card className="space-y-4"><SectionHeading title="Terrasse · Demande de devis" description="Pose seule · 40 m² · Réponse avant le 27 décembre" />{note}<Button onClick={() => open('decisions')}>Voir les décisions</Button></Card> :
          <>{decision && <p>Finition retenue · {decision}</p>}{note ?? <Estimate submit={setQuote}/>}
          {quote?.status === 'pending' && <Button onClick={() => switchTo('Client','decisions')}>Examiner le devis en tant que Client →</Button>}
          {quote?.status === 'accepted' && <Button onClick={() => open('planning')}>Voir le planning</Button>}</>)}
        {screen === 'team' && client && list([...new Set(rows.map(r => r[2]))].map(company => company + ' · ' + rows.filter(r => r[2] === company).map(r => r[1]).join(', ')))}
        {screen === 'history' && list(log)}
        {screen === 'proofs' && <div className={grid}>{photos.map(p => <button key={p.id} onClick={() => enlarge(p.id)} className="overflow-hidden rounded-panel border border-deck-line bg-deck-card text-left">
          <img alt={p.name} src={illustrations[p.id]} className="h-52 w-full object-cover"/><span className="block p-4">{p.name} · {p.date}</span></button>)}</div>}
        {screen === 'documents' && <Card className="space-y-4">
          <SectionHeading title="Dossier du chantier" description="Pièces fictives et illustrations" />
          <button className={link} onClick={() => enlarge('plans')}>Plan de pose · Indice B</button>
          <details><summary className="cursor-pointer font-semibold">Fiche technique · Revêtements</summary><p className="py-3">Intérieur · 150 m² de grès cérame mat 60 × 60. Terrasse · 40 m² antidérapants, teinte {decision || 'à confirmer'}.</p></details>
          <details><summary className="cursor-pointer font-semibold">Devis retenus · {formatMillimes(total)}</summary>{list(data.lots.map(l => l.title + ' · ' + formatMillimes(l.agreed_millimes)))}</details>
        </Card>}
      </main>
    </div>
    <MobileNavigation chantier more={!shortcuts.includes(screen)} unread={0} onMore={() => showMenu(true)}
      items={shortcuts.map(id => ({key:id,label:label(id),href:'#'+id,icon:id === 'dashboard' ? LayoutDashboard : projectTabIcons[id],on:screen === id,badge:id === 'decisions' ? data.decisions_pending : undefined}))}
      select={i => open(shortcuts[i])}/>
    <SidePanel open={menu} title="Menu" label="Menu de navigation" onClose={() => showMenu(false)}>{nav}</SidePanel>
    <SidePanel open={!!photo} title="Illustration" label="Illustration du chantier" onClose={() => enlarge('')}>
      {photo && <img alt="Illustration du chantier" src={illustrations[photo]} className="w-full rounded-xl"/>}
    </SidePanel>
  </div>;
}

function Progress({value,save}:{value:number;save:(n:number)=>void}) {
  const [draft, change] = useState(value);
  return <Card className="space-y-3">
    <SectionHeading title="Carrelage intérieur" description="150 m² au total · Indiquez la surface posée en pourcentage."/>
    <label className="block font-semibold">Avancement · {draft} % · {draft * 1.5} m²
      <input type="range" min="0" max="100" step="10" value={draft} className="block h-11 w-full accent-teal" onChange={e => change(Number(e.target.value))}/>
    </label>
    <Button disabled={draft <= value} onClick={() => save(draft)}>Déclarer mon avancement</Button>
    <p role="status">Avancement déclaré · {value} %</p>
  </Card>;
}

function Estimate({submit}:{submit:(quote:Quote)=>void}) {
  const [price, edit] = useState('38');
  const [units, fraction = ''] = price.split(/[.,]/);
  const total = /^\d{1,4}([.,]\d{1,3})?$/.test(price) ? (Number(units)*1000 + Number(fraction.padEnd(3,'0')))*40 : 0;
  return <Card className="max-w-2xl space-y-4">
    <SectionHeading title="Carrelage de la terrasse" description="40 m² · Pose seule du 13 au 19 janvier. Le Client fournit les carreaux."/>
    <label className="block font-bold">Prix par m² en TND TTC<Input inputMode="decimal" value={price} onChange={e => edit(e.target.value)}/></label>
    <p aria-live="polite">{total ? 'Total TTC · ' + formatMillimes(total) : 'Prix positif requis, jusqu’à 4 chiffres et 3 décimales.'}</p>
    <Button disabled={!total} onClick={() => submit({amount:total,status:'pending'})}>Proposer le devis fictif</Button>
    <p className="text-sm">Visible dans les décisions du Client de cette démo uniquement.</p>
  </Card>;
}
