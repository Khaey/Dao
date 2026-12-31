'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { DraftingCompass, ShieldCheck, UserRound } from 'lucide-react';
import { StaffButton } from '../backoffice/PageChrome';
import { Card, Input, StatusBadge, ToolButton, useConfirm } from '../ui';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { cn } from '../../lib/utils';
import { askDaoPrice, CONTROL_LABEL, DAO_OFFICE, inviteArchitect, MISSIONS, forgetWish, missionLabel, PRICES_LABEL, readTeam, type EngineeringTeamView } from '../../lib/technical-controls';
import { readFees, type EngineeringFee } from '../../lib/engineering-fees';
import { useOpenServices } from '../../lib/open-services';
import FeeCard from '../engineering-account/FeeCard';
import { RoundIcon, soft, Title } from './parts';

type Person = { user_id: string; name: string };
const states = { proposed: ['Prix attendu', 'waiting'], active: ['Mission en cours', 'success'], declined: ['Mission refusée', 'neutral'], waiting: ['Invitation envoyée', 'waiting'] } as const;
const choices = [
  { id: 'me', icon: UserRound, title: 'Moi-même', text: 'Je vérifie les travaux et je signale ce qui est à corriger.', price: 'Gratuit' },
  { id: 'architect', icon: DraftingCompass, title: 'Mon architecte ou bureau d’études', text: 'Je l’ajoute au chantier. Il contrôle à ma place.', price: 'Prix convenu avec lui' },
  { id: 'dao', icon: ShieldCheck, title: DAO_OFFICE, text: 'D.A.O. vient sur place et contrôle à ma place.', price: 'Payant, prix annoncé avant' },
] as const;
type Choice = typeof choices[number]['id'];

function Tick({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: () => void }) {
  return <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1.5 text-sm"><input type="checkbox" checked={on} onChange={onChange} className="mt-0.5 h-5 w-5 shrink-0 accent-vif" /><span><b className="font-semibold text-ink">{label}</b>{hint && <span className={cn(soft, 'block')}>{hint}</span>}</span></label>;
}

/** `onControl` : la case « Contrôle des travaux » et la question « Qui contrôle ? » sont le même choix. Absent si quelqu'un contrôle déjà. */
function InviteForm({ projectId, control, onControl, onSent, onCancel }: { projectId: string; control: boolean; onControl?: () => void; onSent: (message: string) => Promise<void>; onCancel: () => void }) {
  const [email, setEmail] = useState(''); const [person, setPerson] = useState(''); const [people, setPeople] = useState<Person[] | null>(null);
  const [missions, setMissions] = useState<string[]>([]); const [accord, setAccord] = useState(false); const [prices, setPrices] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  async function openDirectory() {
    setError(''); const { data, error: problem } = await supabaseBrowser().rpc('engineering_professional_directory');
    if (problem) setError('L’annuaire est momentanément indisponible.'); else setPeople((data ?? []) as Person[]);
  }
  async function submit(event: FormEvent) {
    event.preventDefault(); setError('');
    const chosen = [...(control ? ['control'] : []), ...missions, ...(missions.includes('offers') && prices ? ['offer_prices'] : [])];
    if (!chosen.length) { setError('Cochez au moins une mission.'); return; }
    if (people ? !person : !email.trim()) { setError(people ? 'Choisissez un architecte.' : 'Écrivez son adresse e-mail.'); return; }
    setBusy(true);
    try {
      const result = await inviteArchitect({ projectId, email: people ? null : email.trim(), professionalId: people ? person : null, missions: chosen, accordRequired: control && accord });
      await onSent(result.state === 'proposed' ? 'Mission envoyée. Vous serez prévenu de sa réponse.' : result.sent ? 'Invitation envoyée par e-mail. Il crée son compte, puis accepte.'
        : 'Invitation enregistrée, mais l’e-mail n’est pas parti. Demandez-lui de créer son compte avec cette adresse.');
    } catch (problem) { setError((problem as Error).message); setBusy(false); }
  }
  return <Card className="p-4 lg:p-5"><form onSubmit={submit}><div className="grid gap-4 lg:grid-cols-[1fr_1.35fr] lg:gap-8">
    <div className="space-y-3"><Title>Architecte / Bureau d’études</Title>
      {people ? people.length ? <label className="block text-sm font-semibold">Architecte<select value={person} onChange={event => setPerson(event.target.value)} className="mt-1.5 min-h-[46px] w-full rounded-field border border-deck-line bg-white px-3 text-sm font-normal"><option value="">Choisir</option>{people.map(item => <option key={item.user_id} value={item.user_id} translate="no">{item.name}</option>)}</select></label> : <p className="text-sm text-ink/70">Aucun architecte dans l’annuaire pour le moment.</p>
        : <label className="block text-sm font-semibold">E-mail<Input type="email" autoComplete="off" maxLength={320} className="mt-1.5 font-normal" value={email} onChange={event => setEmail(event.target.value)} /></label>}
      <button type="button" className="inline-flex min-h-10 items-center text-sm font-semibold text-teal hover:underline" onClick={() => { if (people) { setPeople(null); setPerson(''); } else void openDirectory(); }}>{people ? 'Écrire son e-mail' : 'Choisir dans l’annuaire'}</button>
      {control && <div className="border-t border-deck-line pt-2"><Tick label="Son accord est obligatoire" hint="Vous ne pourrez pas lever une réserve sans lui." on={accord} onChange={() => setAccord(value => !value)} /></div>}</div>
    <div className="space-y-2"><Title hint="Cochez seulement ce que vous lui confiez.">Ses missions</Title>
      <div className="grid gap-x-6 sm:grid-cols-2">{onControl && <Tick label={CONTROL_LABEL} on={control} onChange={onControl} />}{MISSIONS.map(item => <Tick key={item.id} label={item.label} on={missions.includes(item.id)} onChange={() => setMissions(now => now.includes(item.id) ? now.filter(id => id !== item.id) : [...now, item.id])} />)}</div>
      {missions.includes('offers') && <div className="border-t border-deck-line pt-2"><Tick label={PRICES_LABEL} hint="Sinon, il voit le contenu et les délais des offres, sans les prix." on={prices} onChange={() => setPrices(value => !value)} /></div>}</div>
  </div>
    {error && <p role="alert" className="mt-3 text-sm font-semibold text-red-700">{error}</p>}
    <div className="mt-3 flex flex-wrap justify-end gap-2 border-t border-deck-line pt-3"><ToolButton className="min-h-11 max-sm:flex-1 max-sm:justify-center" onClick={onCancel}>Annuler</ToolButton><StaffButton disabled={busy} className="min-h-11 max-sm:flex-1">{busy ? 'Envoi…' : 'Envoyer l’invitation'}</StaffButton></div>
  </form></Card>;
}

type Known = { key: string; name: string; professionalId: string | null; email: string | null; missions: string[] };
/** Un architecte est déjà sur le chantier : le contrôle lui est proposé en un bouton, sans nouvelle invitation à remplir. */
function KnownArchitects({ projectId, people, onSent, onOther }: { projectId: string; people: Known[]; onSent: (message: string) => Promise<void>; onOther: () => void }) {
  const [accord, setAccord] = useState(false); const [busy, setBusy] = useState(''); const [error, setError] = useState('');
  async function give(person: Known) {
    setError(''); setBusy(person.key);
    try {
      // Une invitation encore sans réponse est remplacée : elle garde ses missions et reçoit le contrôle en plus.
      await inviteArchitect({ projectId, email: person.email, professionalId: person.professionalId, missions: person.email ? ['control', ...person.missions] : ['control'], accordRequired: accord });
      await onSent('Contrôle proposé. Vous serez prévenu de sa réponse.');
    } catch (problem) { setError((problem as Error).message); setBusy(''); }
  }
  return <Card className="space-y-3 p-4 lg:p-5"><Title hint="Il accepte ou refuse, et peut vous proposer un prix pour cette mission.">Lui confier aussi le contrôle ?</Title>
    {people.map(person => <div key={person.key} className="flex flex-wrap items-center justify-between gap-3 border-t border-deck-line pt-3"><div className="flex min-w-0 flex-[1_1_220px] items-center gap-3"><RoundIcon><DraftingCompass size={18} /></RoundIcon><div className="min-w-0"><p className="break-words font-bold" translate="no">{person.name}</p><p className={soft}>Déjà sur ce chantier</p></div></div>
      <StaffButton type="button" disabled={Boolean(busy)} className="min-h-11 max-sm:w-full" onClick={() => void give(person)}>{busy === person.key ? 'Envoi…' : 'Confier le contrôle'}</StaffButton></div>)}
    <div className="border-t border-deck-line pt-2"><Tick label="Son accord est obligatoire" hint="Vous ne pourrez pas lever une réserve sans lui." on={accord} onChange={() => setAccord(value => !value)} /></div>
    {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
    <button type="button" className="inline-flex min-h-10 items-center text-sm font-semibold text-teal hover:underline" onClick={onOther}>Inviter un autre architecte</button>
  </Card>;
}

/** Le Client demande un prix ; D.A.O. répond dans la même carte de prix qu'un architecte. */
function AskDao({ projectId, onSent }: { projectId: string; onSent: (message: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  async function send() {
    setBusy(true); setError('');
    try { await askDaoPrice(projectId); await onSent('Demande envoyée. Vous serez prévenu quand le prix arrive.'); } catch (problem) { setError((problem as Error).message); setBusy(false); }
  }
  return <Card className="flex flex-wrap items-center justify-between gap-3 p-4 lg:p-5"><div className="min-w-0 flex-[1_1_300px]"><Title>Demander un prix à D.A.O.</Title><p className={cn(soft, 'mt-1 max-w-2xl')}>D.A.O. regarde votre chantier et vous envoie son prix. Rien n’est à payer et le contrôle ne commence pas avant votre accord.</p><p className={cn(soft, 'mt-1')}>En attendant, vous contrôlez vous-même.</p>{error && <p role="alert" className="mt-2 text-sm font-semibold text-red-700">{error}</p>}</div>
    <StaffButton type="button" disabled={busy} className="min-h-11 max-sm:w-full" onClick={() => void send()}>{busy ? 'Envoi…' : 'Demander un prix'}</StaffButton></Card>;
}

/** Équipe, côté Client : qui contrôle les travaux, et ce qui est confié à un architecte ou à un bureau d'études. */
export default function WorksControl({ projectId }: { projectId: string }) {
  const [team, setTeam] = useState<EngineeringTeamView | null>(null); const [fees, setFees] = useState<EngineeringFee[]>([]);
  const [pick, setPick] = useState<Choice>('me'); const [extra, setExtra] = useState(false);
  const [message, setMessage] = useState(''); const [error, setError] = useState(''); const [ask, dialog] = useConfirm();
  const open = useOpenServices().engineering;
  const load = useCallback(async () => { try { const [now, prices] = await Promise.all([readTeam(projectId), readFees(projectId)]); setFees(prices); setTeam(now); setError(''); if (now.wish) setPick(now.wish); } catch (problem) { setError((problem as Error).message); } }, [projectId]);
  useEffect(() => { void load(); }, [load]);
  // Une notification vise une mission précise de cette liste.
  useEffect(() => { if (team && window.location.hash.startsWith('#engineering-mandate-')) document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: 'start' }); }, [team]);
  if (!team) return error ? <Card className="flex flex-wrap items-center justify-between gap-3 p-4"><p role="alert" className="text-sm font-semibold text-red-700">{error}</p><ToolButton onClick={() => void load()}>Réessayer</ToolButton></Card> : null;

  const rows = [...team.missions.map(item => ({ ...item, open: item.status !== 'declined' })), ...team.waiting.map(item => ({ ...item, name: item.email, daoOffice: false, status: 'waiting' as const, open: true }))];
  // Une mission terminée reste affichée tant qu'elle porte un prix accepté : ses paiements ne disparaissent pas.
  const ended = fees.filter(fee => fee.offer?.state === 'accepted' && !['proposed', 'active'].includes(fee.status));
  const controller = rows.find(row => row.open && row.missions.includes('control'));
  const chosen: Choice = controller ? controller.daoOffice ? 'dao' : 'architect' : pick, wanted = pick === 'architect';
  const offered = choices.filter(({ id }) => id === 'dao' ? team.daoOffice || chosen === 'dao' : id === 'me' || open || chosen === 'architect');
  const known: Known[] = [...team.missions.filter(item => item.status !== 'declined' && item.professionalId && !item.daoOffice).map(item => ({ key: item.professionalId!, name: item.name, professionalId: item.professionalId!, email: null, missions: item.missions })),
    ...team.waiting.map(item => ({ key: item.id, name: item.email, professionalId: null, email: item.email, missions: item.missions }))].filter((item, i, all) => all.findIndex(entry => entry.key === item.key) === i);
  async function stop(row: typeof rows[number], next: Choice = 'me') {
    const waiting = row.status === 'waiting';
    if (!await ask(row.daoOffice ? row.status === 'proposed' ? { title: 'Annuler votre demande à D.A.O. ?', text: 'Vous pourrez en refaire une plus tard.', confirm: 'Annuler la demande' }
      : { title: 'Arrêter le contrôle par D.A.O. ?', text: 'Vous contrôlerez les travaux vous-même. Ses contrôles restent dans l’historique.', confirm: 'Arrêter la mission' }
      : waiting || row.status === 'proposed' ? { title: 'Annuler cette invitation ?', text: 'Il ne pourra plus l’accepter.', confirm: 'Annuler l’invitation' }
      : { title: `Arrêter la mission de ${row.name} ?`, text: 'Il ne verra plus ce chantier. Ses contrôles restent dans l’historique.', confirm: 'Arrêter la mission' })) return;
    const db = supabaseBrowser();
    const { error: problem } = waiting ? await db.rpc('engineering_invitation_cancel_v1', { p_invitation_id: row.id }) : await db.rpc('engineering_mandate_command', { p_action: 'revoke', p_mandate_id: row.id });
    if (!problem && next === 'me' && team?.wish) await forgetWish(projectId);
    setMessage(''); setExtra(false); setPick(problem ? 'me' : next); await load();
    if (problem) setError('Action impossible. Actualisez la page puis réessayez.');
  }
  // Le souhait de ses Paramètres s'efface dès que le Client choisit de contrôler lui-même ce chantier.
  function forget() { if (!team?.wish) return; setTeam({ ...team, wish: null }); void forgetWish(projectId); }
  const sent = async (text: string) => { setMessage(text); setPick('me'); setExtra(false); await load(); };
  const choose = (id: Choice) => { setMessage(''); if (id === chosen) return; if (controller) { void stop(controller, id); return; } setPick(id); setExtra(false); if (id === 'me') forget(); };
  return <section aria-label="Contrôle des travaux" className="space-y-3.5">{dialog}
    <Card className="space-y-3 p-4 lg:p-5"><Title hint="Vous pouvez changer à tout moment.">Qui contrôle les travaux ?</Title>
      <div className={cn('grid gap-2 lg:gap-3', offered.length > 2 ? 'lg:grid-cols-3' : 'lg:grid-cols-2')}>{offered.map(({ id, icon: Icon, title, text, price }) => { const on = id === chosen; return <label key={id} className={cn('flex cursor-pointer items-start gap-3 rounded-tile border p-3 focus-within:ring-4 focus-within:ring-teal/15 lg:p-4', on ? 'border-vif bg-deck-open/60' : 'border-deck-line hover:bg-sand')}>
        <RoundIcon><Icon size={18} /></RoundIcon><span className="min-w-0 flex-1"><b className="block text-[15px] leading-snug">{title}</b><span className={cn(soft, 'mt-0.5 block')}>{text}</span><span className="mt-1.5 block text-[13px] font-semibold text-teal">{price}</span></span>
        <input type="radio" name="works-control" checked={on} onChange={() => choose(id)} className="mt-1 h-4 w-4 accent-vif" /></label>; })}</div>
    </Card>
    {message && <p role="status" className="rounded-panel border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900">{message}</p>}
    {error && <p role="alert" className="rounded-panel border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{error}</p>}
    {rows.map(row => { const fee = fees.find(item => item.mandateId === row.id);
      const stopping = row.open && <ToolButton className="min-h-11" onClick={() => void stop(row)}>{row.status === 'active' ? 'Arrêter la mission' : 'Annuler'}</ToolButton>;
      if (fee?.offer && row.open) return <FeeCard key={row.id} fee={fee} role="client" onChanged={load} action={stopping} hint={row.accordRequired && <p className={soft}>Son accord est obligatoire</p>}
        state={row.status === 'active' ? fee.offer.state === 'open' ? ['Prix à accepter', 'waiting'] : ['Mission en cours', 'success'] : fee.offer.state === 'open' ? ['Prix à accepter', 'waiting'] : ['Nouveau prix attendu', 'neutral']} />;
      return <Card key={row.id} id={`engineering-mandate-${row.id}`} className="flex scroll-mt-24 flex-wrap items-center justify-between gap-3 p-4"><div className="flex min-w-0 flex-[1_1_260px] items-center gap-3"><RoundIcon>{row.daoOffice ? <ShieldCheck size={18} /> : <DraftingCompass size={18} />}</RoundIcon><div className="min-w-0"><p className="break-words font-bold" translate={row.daoOffice ? undefined : 'no'}>{row.daoOffice ? DAO_OFFICE : row.name}</p><p className={soft}>{row.missions.map((mission, i) => <span key={mission}>{i > 0 && ', '}<span>{missionLabel(mission)}</span></span>)}</p>{row.accordRequired && <p className={soft}>Son accord est obligatoire</p>}{row.daoOffice && row.status === 'proposed' && <p className={soft}>En attendant, vous contrôlez vous-même.</p>}</div></div>
      <div className="flex items-center gap-3 max-sm:w-full max-sm:justify-between"><StatusBadge vivid tone={states[row.status][1]}>{states[row.status][0]}</StatusBadge>{stopping}</div></Card>; })}
    {ended.map(fee => <FeeCard key={fee.mandateId} fee={fee} role="client" onChanged={load} state={['Mission arrêtée', 'neutral']} />)}
    {extra || wanted && !controller && !known.length ? <InviteForm projectId={projectId} control={wanted} onControl={controller ? undefined : () => setPick(value => value === 'architect' ? 'me' : 'architect')} onSent={sent} onCancel={() => { setExtra(false); setPick('me'); }} />
      : wanted && !controller ? <KnownArchitects projectId={projectId} people={known} onSent={sent} onOther={() => setExtra(true)} />
      : <>{pick === 'dao' && !controller && <AskDao projectId={projectId} onSent={sent} />}
        {open && <Card className="flex flex-wrap items-center justify-between gap-3 p-4"><div><p className="font-bold">Besoin d’un architecte pour autre chose ?</p><p className={soft}>Facultatif : plans, métrés, avis sur les offres, permis de construire.</p></div><ToolButton className="min-h-11 max-sm:w-full max-sm:justify-center" onClick={() => { setMessage(''); if (pick === 'dao') setPick('me'); setExtra(true); }}>Ajouter un architecte</ToolButton></Card>}</>}
  </section>;
}
