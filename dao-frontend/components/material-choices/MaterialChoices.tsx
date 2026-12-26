'use client';

// #936 — Choix des matériaux. L'Artisan montre deux options ou plus, le Client touche celle qu'il préfère.
// Facultatif : rien ne s'affiche sur un chantier qui ne s'en sert pas. Le supplément est une information, sans effet financier.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Camera, Check, Plus, Undo2, X } from 'lucide-react';
import { Badge, Card, DataTable, Input, SectionHeading, StatusBadge, ToolButton, useConfirm, type DataColumn } from '../ui';
import ProjectHero from '../project-tabs/ProjectHero';
import { WorkItemsError, workItemKey } from '../work-items/workItemsApi';
import { chosenOption, deadlineDay, materialCommand, supplementLabel, supplementToMillimes, uploadMaterialPhoto, useMaterialChoices, type MaterialChoice, type MaterialChoices, type MaterialOption } from '../../lib/material-choices';

const main = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-field bg-vif px-4 text-sm font-bold text-white transition hover:bg-[#d95f18] disabled:opacity-50';
const PHOTO = '/simulateur/piece.webp';
const field = 'w-full rounded-field border border-deck-line bg-transparent px-3.5 py-2.5 text-base font-normal text-ink outline-none focus:border-teal';
/** Écran d'où l'on vient : Décisions du chantier, ou suivi de l'Artisan titulaire. Toujours une adresse avec paramètre. */
export type ChoiceHome = { href: string; label: string };
const choiceHref = (home: ChoiceHome, id: string) => `${home.href}&choix=${id}`;
const Gap = ({ value }: { value: string | bigint }) => <span className={`whitespace-nowrap font-bold tabular-nums ${BigInt(value) > BigInt(0) ? 'text-teal' : 'text-[#1f7a4d]'}`}>{supplementLabel(value)}</span>;
const Photo = ({ url, className, icon = 26 }: { url?: string | null; className: string; icon?: number }) => url
  ? <img src={url} alt="" loading="lazy" className={`${className} object-cover`} />
  : <span className={`${className} flex items-center justify-center bg-sand text-ink/35`}><Camera size={icon} aria-hidden="true" /></span>;

/** Récapitulatif des finitions retenues : absent tant qu'aucun choix n'a été fait sur le chantier. */
export function ChosenFinishes({ data, home }: { data: MaterialChoices | null; home: ChoiceHome }) {
  const rows = (data?.choices ?? []).filter(chosenOption);
  if (!rows.length) return null;
  const total = rows.reduce((sum, choice) => sum + BigInt(chosenOption(choice)!.supplementMillimes), BigInt(0));
  const columns: DataColumn<MaterialChoice>[] = [
    { id: 'what', header: 'Finition', cell: c => <Link href={choiceHref(home, c.id)} className="flex items-center gap-3"><Photo url={chosenOption(c)!.photoUrl} icon={16} className="h-10 w-10 shrink-0 rounded-chip" /><span className="min-w-0"><span className="block font-semibold text-ink">{c.title}</span><span className="block text-xs text-ink/60">{chosenOption(c)!.name}</span></span></Link> },
    { id: 'gap', header: 'Supplément', cell: c => <Gap value={chosenOption(c)!.supplementMillimes} />, width: '10rem' },
    { id: 'state', header: 'État', cell: c => <StatusBadge vivid tone={c.state === 'ordered' ? 'success' : 'waiting'}>{c.state === 'ordered' ? 'Commandé' : 'Choisi'}</StatusBadge>, width: '9rem' },
  ];
  return <Card className="p-3.5 min-[701px]:px-5 min-[701px]:py-[18px]" data-testid="chosen-finishes"><SectionHeading title="Finitions choisies" action={total !== BigInt(0) ? <p className="text-sm text-ink/70"><span>Total des suppléments</span> <Gap value={total} /></p> : undefined} />
    <div className="mt-2"><DataTable label="Finitions choisies" rows={rows} columns={columns} rowKey={c => c.id} deck /></div></Card>;
}

function Frame({ home, title, children }: { home: ChoiceHome; title: string; children: ReactNode }) {
  return <section className="space-y-3 lg:space-y-[14px]"><ProjectHero slim back={home} photo={PHOTO} title={title} as="h1" />{children}</section>;
}
function Unavailable({ home, state, message = 'Ce choix n’existe plus.' }: { home: ChoiceHome; state: ReturnType<typeof useMaterialChoices>; message?: string }) {
  if (state.status === 'loading') return <Frame home={home} title="Choix"><Card className="p-5"><p role="status" className="text-sm text-ink/60">Chargement…</p></Card></Frame>;
  return <Frame home={home} title="Choix"><Card className="space-y-3 p-5"><p role="alert" className="text-sm text-ink">{state.status === 'error' ? state.error : message}</p>
    {state.status === 'error' ? <ToolButton onClick={() => void state.reload()}>Réessayer</ToolButton> : <Link href={home.href} className={main}>Retour</Link>}</Card></Frame>;
}

export function ChoicePage({ projectId, choiceId, home, onChanged }: { projectId: string; choiceId: string; home: ChoiceHome; onChanged?: () => void }) {
  const router = useRouter();
  const state = useMaterialChoices(projectId);
  const [confirm, confirmDialog] = useConfirm();
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const choice = state.data?.choices.find(c => c.id === choiceId);
  if (!choice) return <Unavailable home={home} state={state} />;
  const open = choice.state === 'open', client = state.data!.lots.find(lot => lot.awardItemId === choice.awardItemId)?.viewerRole === 'client';
  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const next = await materialCommand({ action, choiceId, ...extra });
      onChanged?.(); setAsking(false); setText('');
      if (action === 'withdraw') router.push(home.href); else state.set(next);
    } catch (e: any) {
      if (e instanceof WorkItemsError && e.status === 409) { await state.reload(); onChanged?.(); }
      setError(e?.message ?? 'Opération refusée.');
    } finally { setBusy(false); }
  };
  const chosen = chosenOption(choice);
  return <section className="space-y-3 lg:space-y-[14px]" aria-labelledby="choice-title">
    <ProjectHero slim back={home} photo={PHOTO} title={choice.title} titleId="choice-title" as="h1">
      {open ? <>{client ? <span>Touchez celui que vous préférez.</span> : <span>Le Client n’a pas encore choisi.</span>}{choice.deadline && <> <span>{`Avant le ${deadlineDay(choice.deadline)}.`}</span></>}</> : <span>{choice.state === 'more' ? 'Le Client demande d’autres options.' : 'Choix enregistré.'}</span>}
    </ProjectHero>
    {error && <Card className="p-3.5 min-[701px]:px-5"><p role="alert" className="text-sm text-red-700">{error}</p></Card>}
    {chosen && <Card className="flex flex-wrap items-center justify-between gap-3 p-3.5 min-[701px]:px-5" role="status">
      <p className="flex items-center gap-2.5 text-[15px] font-bold text-ink"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1f7a4d] text-white"><Check size={18} aria-hidden="true" /></span>
        {choice.state === 'ordered' ? <span>C’est commandé.</span> : client ? <span>C’est noté. L’Artisan est prévenu.</span> : <span>Le Client a choisi.</span>}</p>
      {choice.canReopen && <ToolButton disabled={busy} onClick={() => void act('reopen')}><Undo2 size={15} aria-hidden="true" />Changer d’avis</ToolButton>}
      {choice.canOrder && <button type="button" className={main} disabled={busy} onClick={() => void act('order')}>C’est commandé</button>}
      {choice.canUndoOrder && <ToolButton disabled={busy} onClick={() => void act('undo_order')}><Undo2 size={15} aria-hidden="true" />Pas encore commandé</ToolButton>}
    </Card>}
    {choice.state === 'more' && <Card className="p-3.5 min-[701px]:px-5" role="status"><p className="text-sm font-bold text-ink">{client ? <span>Votre demande est envoyée à l’Artisan.</span> : <span>Demande du Client</span>}</p><p className="mt-1 text-sm text-ink/70" data-user>{choice.request}</p>
      {choice.canRepropose && <Link href={`${choiceHref(home, 'nouveau')}&de=${choice.id}`} className={`${main} mt-3`}>Proposer d’autres options</Link>}</Card>}
    <div className="grid gap-2.5 min-[701px]:grid-cols-3 min-[701px]:gap-[14px]">{choice.options.map(option => <OptionCard key={option.id} option={option} selected={chosen?.id === option.id} faded={Boolean(chosen) && chosen!.id !== option.id}
      busy={busy} onPick={choice.canChoose ? () => void act('choose', { optionId: option.id }) : undefined} />)}</div>
    {choice.canChoose && !asking && <button type="button" onClick={() => setAsking(true)} className="min-h-11 text-sm font-semibold text-teal hover:underline">Aucun ne me plaît</button>}
    {choice.canChoose && asking && <Card className="p-3.5 min-[701px]:px-5"><form className="space-y-3" onSubmit={(event: FormEvent) => { event.preventDefault(); void act('more', { request: text.trim() }); }}>
      <label className="block text-sm font-semibold text-ink"><span>Que cherchez-vous ?</span><Input className="mt-1.5 font-normal" value={text} maxLength={500} onChange={e => setText(e.target.value)} placeholder="Ex. un carrelage plus foncé" /></label>
      <div className="flex flex-wrap gap-2"><button type="submit" className={main} disabled={busy || text.trim().length < 3}>Demander d’autres options</button><ToolButton onClick={() => setAsking(false)}>Annuler</ToolButton></div></form></Card>}
    {choice.canWithdraw && <button type="button" disabled={busy} onClick={async () => { if (await confirm({ title: 'Retirer ce choix ?', text: 'Le Client ne le verra plus.', confirm: 'Retirer' })) void act('withdraw'); }} className="min-h-11 text-sm font-semibold text-teal hover:underline">Retirer ce choix</button>}
    {confirmDialog}
    {choice.options.some(o => o.supplementMillimes !== '0') && <p className="text-[12.5px] leading-snug text-ink/65">Le supplément est donné par l’Artisan. Le montant du lot et les versements ne changent pas automatiquement.</p>}
  </section>;
}

/** Une option : ligne avec photo sur téléphone, carte sur ordinateur. */
function OptionCard({ option, selected, faded, busy, onPick }: { option: MaterialOption; selected: boolean; faded: boolean; busy: boolean; onPick?: () => void }) {
  const Box = onPick ? 'button' : 'div';
  return <Box {...(onPick ? { type: 'button' as const, onClick: onPick, disabled: busy, 'aria-label': `Choisir ${option.name}` } : {})} data-option={option.id}
    className={`flex min-w-0 overflow-hidden rounded-tile border bg-deck-card text-left min-[701px]:flex-col ${selected ? 'border-[#1f7a4d] ring-2 ring-[#1f7a4d]' : 'border-deck-line'} ${faded ? 'opacity-55' : ''} ${onPick ? 'transition hover:border-vif' : ''}`}>
    <Photo url={option.photoUrl} className="min-h-[132px] w-[124px] shrink-0 self-stretch min-[701px]:h-[clamp(150px,27vh,240px)] min-[701px]:w-full" />
    <span className="flex min-w-0 flex-1 flex-col gap-1 px-3 py-2.5 min-[701px]:px-4 min-[701px]:py-3.5">
      <span className="break-words text-[16px] font-bold leading-tight text-ink">{option.name}</span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14.5px]"><Gap value={option.supplementMillimes} />{option.advised && <Badge vivid tone="clay">Conseillé</Badge>}</span>
      {(onPick || selected) && <span className={`mt-auto inline-flex min-h-9 items-center justify-center gap-1.5 self-start rounded-field px-4 text-sm font-bold min-[701px]:min-h-10 min-[701px]:self-stretch ${selected ? 'bg-[#1f7a4d] text-white' : 'bg-vif text-white'}`}>{selected && <Check size={16} aria-hidden="true" />}<span>{selected ? 'Choisi' : 'Choisir'}</span></span>}
    </span>
  </Box>;
}

type Draft = { key: number; name: string; tnd: string; file: File | null; preview: string | null; uploadKey: string; documentId: string | null };
const blank = (key: number): Draft => ({ key, name: '', tnd: '', file: null, preview: null, uploadKey: '', documentId: null });

export function NewChoice({ projectId, home, from, onChanged }: { projectId: string; home: ChoiceHome; from?: string | null; onChanged?: () => void }) {
  const router = useRouter();
  const state = useMaterialChoices(projectId);
  const previous = state.data?.choices.find(c => c.id === from && c.canRepropose);
  const lots = (state.data?.lots ?? []).filter(lot => lot.viewerRole === 'contractor');
  const [title, setTitle] = useState<string | null>(null);
  const [lot, setLot] = useState('');
  const [deadline, setDeadline] = useState('');
  const [advised, setAdvised] = useState('');
  const next = useRef(3);
  const [options, setOptions] = useState<Draft[]>([blank(1), blank(2)]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Même envoi rejoué après une coupure : une seule proposition, jamais de doublon.
  const sending = useRef({ body: '', key: '' });
  const previews = useRef<string[]>([]);
  useEffect(() => () => previews.current.forEach(url => URL.revokeObjectURL(url)), []);
  if (!state.data?.canPropose) return <Unavailable home={home} state={state} message="Vous ne pouvez pas proposer de choix sur ce chantier." />;
  if (from && !previous) return <Unavailable home={home} state={state} />;
  const set = (key: number, patch: Partial<Draft>) => setOptions(all => all.map(o => o.key === key ? { ...o, ...patch } : o));
  const heading = title ?? previous?.title ?? '', named = options.filter(o => o.name.trim());
  const awardItemId = previous?.awardItemId ?? (lot || (lots.length === 1 ? lots[0].awardItemId : ''));
  const unnamed = options.some(o => !o.name.trim() && (o.file || o.tnd.trim()));
  const ready = Boolean(awardItemId) && heading.trim().length >= 3 && named.length >= 2 && !unnamed && options.every(o => supplementToMillimes(o.tnd) !== null);
  const pickPhoto = (key: number, file?: File) => { if (!file) return; const preview = URL.createObjectURL(file); previews.current.push(preview); set(key, { file, preview, uploadKey: workItemKey('mat-photo'), documentId: null }); };
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !ready) return;
    setBusy(true); setError('');
    try {
      const documents = await Promise.all(named.map(async o => {
        if (!o.file || o.documentId) return o.documentId;
        const documentId = await uploadMaterialPhoto(awardItemId, o.file, o.uploadKey); set(o.key, { documentId }); return documentId;
      }));
      const command = { action: previous ? 'repropose' : 'propose', ...(previous ? { choiceId: previous.id } : { awardItemId }), title: heading.trim(), deadline: deadline || null,
        options: named.map((o, i) => ({ name: o.name.trim(), supplementMillimes: supplementToMillimes(o.tnd)!, documentId: documents[i], advised: advised === String(o.key) })) };
      const body = JSON.stringify(command);
      if (sending.current.body !== body) sending.current = { body, key: workItemKey('mat-envoi') };
      await materialCommand({ ...command, idempotencyKey: sending.current.key });
      onChanged?.(); router.push(home.href);
    } catch (e: any) { setError(e?.message ?? 'Opération refusée.'); setBusy(false); }
  };
  return <section className="space-y-3 lg:space-y-[14px]" aria-labelledby="new-choice-title">
    <ProjectHero slim back={home} photo={PHOTO} title="Faire choisir le Client" titleId="new-choice-title" as="h1">Montrez deux options ou plus. Le Client touche celle qu’il préfère.</ProjectHero>
    <Card className="p-3.5 min-[701px]:p-5"><form className="space-y-4" onSubmit={send}>
      {!previous && lots.length > 1 && <label className="block text-sm font-semibold text-ink"><span>Pour quel lot ?</span><select className={`${field} mt-1.5`} value={lot} onChange={e => setLot(e.target.value)}><option value="">Choisir un lot</option>{lots.map(l => <option key={l.awardItemId} value={l.awardItemId}>{l.title}</option>)}</select></label>}
      <label className="block text-sm font-semibold text-ink"><span>Que doit-il choisir ?</span><Input className="mt-1.5 font-normal" value={heading} maxLength={120} onChange={e => setTitle(e.target.value)} placeholder="Ex. la peinture du salon" /></label>
      <div className="space-y-2.5">{options.map((o, i) => <div key={o.key} className="flex items-center gap-2.5 rounded-tile border border-deck-line p-2.5">
        <label className="flex h-[92px] w-[92px] shrink-0 cursor-pointer flex-col items-center justify-center gap-1 overflow-hidden rounded-field bg-[#FFE3CF] text-center text-xs font-semibold text-teal focus-within:ring-2 focus-within:ring-teal">
          {o.preview ? <img src={o.preview} alt="" className="h-full w-full object-cover" /> : <><Camera size={22} aria-hidden="true" /><span>Photo</span></>}
          <input type="file" accept="image/*" className="sr-only" aria-label={`Photo de l’option ${i + 1}`} onChange={e => pickPhoto(o.key, e.target.files?.[0])} /></label>
        <div className="grid min-w-0 flex-1 gap-2 min-[701px]:grid-cols-[1fr_15rem]">
          <Input className="py-2.5" value={o.name} maxLength={80} onChange={e => set(o.key, { name: e.target.value })} placeholder={`Option ${i + 1}`} aria-label={`Nom de l’option ${i + 1}`} />
          <Input className="py-2.5" inputMode="text" value={o.tnd} maxLength={16} aria-invalid={supplementToMillimes(o.tnd) === null || undefined} onChange={e => set(o.key, { tnd: e.target.value })} placeholder="Supplément en TND" aria-label={`Supplément de l’option ${i + 1}`} /></div>
        {options.length > 2 && <button type="button" aria-label={`Retirer l’option ${i + 1}`} onClick={() => setOptions(all => all.filter(x => x.key !== o.key))} className="flex h-10 w-8 shrink-0 items-center justify-center text-ink/55"><X size={17} aria-hidden="true" /></button>}
      </div>)}</div>
      <div className="flex flex-wrap items-center justify-between gap-2">{options.length < state.data.maxOptions ? <ToolButton onClick={() => setOptions(all => [...all, blank(next.current++)])}><Plus size={15} aria-hidden="true" />Ajouter une option</ToolButton> : <span />}
        <p className="text-[12.5px] text-ink/60">Sans supplément ? Laissez la case vide.</p></div>
      <div className="border-t border-deck-line pt-2">
        <details><summary className="min-h-11 cursor-pointer py-2.5 text-sm font-semibold text-teal">Ajouter une date limite</summary><Input type="date" className="max-w-[15rem]" value={deadline} onChange={e => setDeadline(e.target.value)} aria-label="Date limite" /></details>
        {named.length >= 2 && <details><summary className="min-h-11 cursor-pointer py-2.5 text-sm font-semibold text-teal">Conseiller une option</summary><select className={`${field} max-w-[24rem]`} aria-label="Option conseillée" value={advised} onChange={e => setAdvised(e.target.value)}><option value="">Aucune</option>{named.map(o => <option key={o.key} value={o.key}>{o.name}</option>)}</select></details>}
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button type="submit" className={`${main} w-full min-[701px]:w-auto`} disabled={!ready || busy}>{busy ? 'Envoi…' : 'Envoyer au Client'}</button>
    </form></Card>
  </section>;
}

/** Suivi de l'Artisan titulaire : les choix en cours, les finitions retenues et l'entrée pour en proposer un. */
export function ContractorChoices({ projectId, home }: { projectId: string; home: ChoiceHome }) {
  const state = useMaterialChoices(projectId);
  if (state.status === 'loading') return <Card className="p-5"><p role="status" className="text-sm text-ink/60">Chargement…</p></Card>;
  if (!state.data) return <Card className="space-y-3 p-5"><p role="alert" className="text-sm text-ink">{state.status === 'forbidden' ? 'Aucun lot attribué sur ce chantier.' : state.error}</p>{state.status === 'error' && <ToolButton onClick={() => void state.reload()}>Réessayer</ToolButton>}</Card>;
  const waiting = state.data.choices.filter(c => c.state === 'open' || c.state === 'more');
  const columns: DataColumn<MaterialChoice>[] = [
    { id: 'what', header: 'Choix', cell: c => <Link href={choiceHref(home, c.id)} className="flex items-center gap-3"><Photo url={c.options[0]?.photoUrl} icon={16} className="h-10 w-10 shrink-0 rounded-chip" /><span className="min-w-0"><span className="block font-semibold text-ink">{c.title}</span><span className="block text-xs text-ink/60">{c.lotTitle}</span></span></Link> },
    { id: 'state', header: 'État', cell: c => <StatusBadge vivid tone={c.state === 'more' ? 'action' : 'waiting'}>{c.state === 'more' ? 'Autres options demandées' : 'En attente du Client'}</StatusBadge>, width: '14rem' },
  ];
  return <div className="space-y-3 lg:space-y-[14px]">
    <Card className="p-3.5 min-[701px]:px-5 min-[701px]:py-[18px]"><SectionHeading title="Choix du Client" description="Carrelage, peinture, robinetterie : montrez des options, le Client touche celle qu’il préfère." action={state.data.canPropose ? <Link href={choiceHref(home, 'nouveau')} className={main}><Plus size={16} aria-hidden="true" />Faire choisir le Client</Link> : undefined} />
      {waiting.length > 0 && <div className="mt-2"><DataTable label="Choix du Client" rows={waiting} columns={columns} rowKey={c => c.id} deck /></div>}</Card>
    <ChosenFinishes data={state.data} home={home} />
  </div>;
}
