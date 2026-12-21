'use client';

import { useEffect, useState } from 'react';
import { ArrowRight, CalendarDays, HardHat, House, RotateCcw } from 'lucide-react';
import { Badge, Button, Card, Input, PageHeader, SectionHeading, StatCard } from '../../components/ui';
import { formatMillimes } from '../../lib/money';

const roles = [
  { name: 'Client', icon: House, photo: 'r1', action: 'Suivez le budget et choisissez la finition de la terrasse.' },
  { name: 'Artisan', icon: HardHat, photo: 'chantier', action: 'Ouvrez une demande et chiffrez la pose du carrelage.' },
  { name: 'Gestionnaire', icon: CalendarDays, photo: 'analyse', action: 'Consultez le planning et actualisez le gros œuvre.' },
] as const;
type Role = typeof roles[number]['name'];
const photos = [['chantier', 'Travaux en cours'], ['analyse', 'Visite de chantier'], ['r1', 'Aperçu de la villa']];
const link = 'min-h-11 font-semibold text-teal underline underline-offset-4';
const grid = 'grid gap-4 md:grid-cols-3';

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
    <div className="sticky top-0 z-30 bg-ink text-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-1 text-xs font-semibold sm:text-sm">
        <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-vif" />Mode démonstration</span>
        <button className="flex min-h-11 items-center gap-2" onClick={() => reset(session + 1)}><RotateCcw size={15}/>Recommencer</button>
      </div>
    </div>
    <Session key={session} />
  </div>;
}

function Session() {
  const [role, choose] = useState<Role>();
  const [progress, update] = useState(60);
  const [decision, decide] = useState('');
  useEffect(() => { window.scrollTo(0, 0); }, [role]);
  return <main className="mx-auto max-w-6xl space-y-6 px-4 pb-14 sm:px-7">
    <div className="flex items-center justify-between gap-2 border-b border-deck-line py-4">
      <a href="/" className="text-xl font-extrabold tracking-tight">D.A.O<span className="text-teal">.</span></a>
      <a href="/auth/register" className="rounded-control bg-teal px-4 py-3 text-sm font-semibold text-white hover:bg-tealdark">Créer mon vrai projet</a>
    </div>
    <PageHeader eyebrow={role ? 'Espace ' + role : 'Villa à Sousse · 180 m²'}
      title={role ? 'Villa à Sousse' : 'Quel rôle voulez-vous essayer ?'}
      description="Projet fictif · Aucune donnée envoyée. La démo s’efface après 15 minutes ou au rechargement."
      actions={role && <button className={link} onClick={() => choose(undefined)}>Changer de rôle</button>} />
    {!role && <div className={grid}>{roles.map(({ name, icon: Icon, action, photo }) =>
      <button key={name} onClick={() => choose(name)} className="group overflow-hidden rounded-panel border border-deck-line bg-deck-card text-left transition hover:border-teal focus-visible:ring-2 focus-visible:ring-teal">
        <img alt="" src={'/simulateur/' + photo + '.webp'} className="h-28 w-full object-cover md:h-48" />
        <span className="block p-5">
          <span className="flex items-center gap-2 text-xl font-bold"><Icon className="text-teal" size={21}/>{name}<ArrowRight className="ml-auto text-teal" size={20}/></span>
          <span className="mt-2 block text-sm text-ink/75">{action}</span>
        </span>
      </button>)}</div>}
    {role === 'Client' && <>
      <div className={grid}>
        <StatCard label="Budget initial" value={formatMillimes(300000000)} hint="Montant illustratif" />
        <StatCard label="Montant attribué" value={formatMillimes(225000000)} hint="75 % du budget initial" tone="action" />
        <StatCard label="Gros œuvre" value={progress + ' %'} progress={progress} tone="success" />
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <Card className="space-y-4">
          <Badge tone={decision ? 'success' : 'waiting'}>{decision ? 'Décision prise' : 'Décision attendue'}</Badge>
          <SectionHeading title="Quelle finition pour la terrasse ?" description="Choisissez la couleur du carrelage antidérapant, sans changement de budget."/>
          <p role="status">{decision && 'Finition retenue · ' + decision}</p>
          {decision ? <button className={link} onClick={() => decide('')}>Modifier mon choix</button> :
            <div className="flex flex-wrap gap-3">{['Sable', 'Terre cuite'].map(color => <Button key={color} onClick={() => decide(color)}>{color}</Button>)}</div>}
        </Card>
        <Gallery />
      </div>
    </>}
    {role === 'Artisan' && <Quote />}
    {role === 'Gestionnaire' && <Planning progress={progress} update={update} />}
  </main>;
}

function Gallery() {
  const [index, select] = useState(0);
  const [photo, caption] = photos[index];
  return <Card className="space-y-3">
    <SectionHeading title="Photos du chantier" eyebrow="Illustrations" />
    <img className="h-48 w-full rounded-xl object-cover" src={'/simulateur/' + photo + '.webp'} alt={caption}/>
    <div className="flex items-center justify-between gap-2 text-sm"><span aria-live="polite">{index + 1}/3 · {caption}</span>
      <button className={link} onClick={() => select((index + 1) % photos.length)}>Photo suivante</button>
    </div>
  </Card>;
}

function Quote() {
  const [opened, open] = useState(false);
  const [price, edit] = useState('45');
  const [saved, save] = useState(false);
  const [units, fraction = ''] = price.split(/[.,]/);
  const total = /^\d{1,6}([.,]\d{1,3})?$/.test(price) ? (Number(units) * 1000 + Number(fraction.padEnd(3, '0'))) * 40 : 0;
  return <Card className="max-w-2xl space-y-5">
    <Badge tone="waiting">Demande de devis</Badge>
    <SectionHeading title="Carrelage de la terrasse" description="Sousse · 40 m² · Pose uniquement" />
    {!opened ? <Button onClick={() => open(true)}>Ouvrir la demande</Button> : <>
      <p>Le client fournit les carreaux. Indiquez votre prix de pose pour 40 m². Les montants sont fictifs.</p>
      <label className="block text-sm font-semibold">Prix par m² en TND
        <Input className="mt-2" inputMode="decimal" value={price} disabled={saved} onChange={e => edit(e.target.value)} />
      </label>
      <p className="text-xl font-bold" aria-live="polite">{total ? 'Total HT · ' + formatMillimes(total) : 'Prix positif requis, jusqu’à 6 chiffres et 3 décimales.'}</p>
      {saved ? <div role="status">Devis fictif préparé · Aucun envoi. <button className={link} onClick={() => save(false)}>Modifier</button></div>
        : <Button disabled={!total} onClick={() => save(true)}>Préparer le devis</Button>}
    </>}
  </Card>;
}

function Planning({ progress, update }: { progress: number; update: (value: number) => void }) {
  const [draft, setDraft] = useState(progress);
  const [saved, save] = useState(false);
  return <div className="grid gap-5 md:grid-cols-2">
    <Card>
      <SectionHeading title="Planning des travaux" eyebrow="Calendrier indicatif" />
      {['Fondations', 'Gros œuvre', 'Carrelage'].map((lot, i) =>
        <div className="mt-4 flex items-center justify-between gap-2 border-t border-deck-line pt-4" key={lot}>
          <div><p className="font-bold">{lot}</p><p className="text-sm">{['Semaines 1 à 3', 'Semaines 4 à 9', 'Semaines 10 à 11'][i]}</p></div>
          <Badge tone={i === 0 || (i === 1 && progress === 100) ? 'success' : 'neutral'}>{['Terminé', progress + ' %', 'À venir'][i]}</Badge>
        </div>)}
    </Card>
    <Card className="space-y-5">
      <SectionHeading title="Gros œuvre" description="Simulez l’avancement, puis retrouvez la mise à jour dans l’espace Client." />
      <label className="block font-semibold">Avancement · {draft} %
        <input className="block h-11 w-full accent-teal" type="range" min={0} max={100} value={draft} onChange={e => { setDraft(Math.max(progress, Number(e.target.value))); save(false); }}/>
      </label>
      <Button disabled={draft === progress} onClick={() => { update(draft); save(true); }}>Simuler la mise à jour</Button>
      <p role="status">{saved && 'Avancement mis à jour · ' + progress + ' %'}</p>
    </Card>
  </div>;
}
