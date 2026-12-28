'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { EyeOff, Plus, X } from 'lucide-react';
import ProjectHero from '../project-tabs/ProjectHero';
import { StaffButton } from '../backoffice/PageChrome';
import { Card, Input, StatusBadge, ToolButton } from '../ui';
import { cn } from '../../lib/utils';
import { answerReserve, controlTitle, isOpen, reservesOf, sendControl, type Control, type ControlledLot, type ControlReserve, type DraftPhoto } from '../../lib/technical-controls';
import { longDay, PhotoPicker, Photos, soft, Title } from './parts';

type Point = { key: string; label: string; ok: boolean; note: string; photos: DraftPhoto[] };
const usual = ['Dimensions conformes au plan', 'Matériaux conformes', 'Exécution propre et solide'];
const point = (label = ''): Point => ({ key: crypto.randomUUID(), label, ok: true, note: '', photos: [] });
const choice = 'min-h-11 rounded-field border px-3 text-[13px] font-semibold';

function ControlForm({ lot, control, onSent }: { lot: ControlledLot; control: Control | null; onSent: (toCorrect: number) => void | Promise<void> }) {
  const [title, setTitle] = useState(control ? controlTitle(control, lot).slice(0, 160) : lot.lot);
  const [points, setPoints] = useState(() => usual.map(label => point(label)));
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const key = useRef(crypto.randomUUID());
  const edit = (id: string, change: (now: Point) => Partial<Point>) => setPoints(now => now.map(item => item.key === id ? { ...item, ...change(item) } : item));
  const bad = points.filter(item => !item.ok).length;
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim() || points.some(item => !item.label.trim())) { setError('Donnez un nom au travail et à chaque point.'); return; }
    if (points.some(item => !item.ok && item.note.trim().length < 3)) { setError('Écrivez ce qu’il faut corriger pour chaque point à corriger.'); return; }
    setBusy(true); setError('');
    try { await sendControl({ awardItemId: lot.awardItemId, inspectionId: control?.id ?? null, title, points, key: key.current }); await onSent(bad); }
    catch (problem) { setError((problem as Error).message); setBusy(false); }
  }
  return <Card className="p-0"><form onSubmit={submit}>
    <div className="space-y-3 p-4 pb-3"><Title>Votre contrôle</Title><label className="block text-sm font-semibold">Travail contrôlé<Input className="mt-1.5 bg-white font-normal" value={title} maxLength={160} onChange={event => setTitle(event.target.value)} /></label></div>
    <ol>{points.map((item, i) => <li key={item.key} className={cn('border-t border-deck-line px-4 py-2.5', !item.ok && 'bg-deck-open/50')}>
      <div className="flex flex-wrap items-center gap-2"><span className="flex min-w-0 flex-1 items-center gap-1 max-sm:basis-full">
        <input aria-label={`Point ${i + 1}`} value={item.label} maxLength={180} placeholder="Exemple : cales sous les aciers" onChange={event => edit(item.key, () => ({ label: event.target.value }))} className="min-h-10 w-full min-w-0 rounded-field border border-transparent bg-transparent px-2 text-sm font-semibold text-ink outline-none hover:border-deck-line focus:border-teal focus:bg-white" />
        {points.length > 1 && <button type="button" aria-label={`Retirer le point ${i + 1}`} onClick={() => setPoints(now => now.filter(other => other.key !== item.key))} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-field text-ink/45 hover:bg-sand hover:text-ink"><X size={16} aria-hidden="true" /></button>}</span>
        <span className="flex gap-1.5 max-sm:w-full max-sm:[&>button]:flex-1" role="group" aria-label={`Résultat du point ${i + 1}`}>
          <button type="button" aria-pressed={item.ok} onClick={() => edit(item.key, () => ({ ok: true }))} className={cn(choice, item.ok ? 'border-[#1f7a4d] bg-[#1f7a4d] text-white' : 'border-deck-line text-ink/75 hover:bg-sand')}>Conforme</button>
          <button type="button" aria-pressed={!item.ok} onClick={() => edit(item.key, () => ({ ok: false }))} className={cn(choice, item.ok ? 'border-deck-line text-ink/75 hover:bg-sand' : 'border-red-700 bg-red-700 text-white')}>À corriger</button></span></div>
      {!item.ok && <div className="mt-2 flex flex-wrap gap-2"><Input aria-label={`Ce qu’il faut corriger, point ${i + 1}`} placeholder="Ce qu’il faut corriger" className="min-w-0 flex-[1_1_240px] bg-white" maxLength={2000} value={item.note} onChange={event => edit(item.key, () => ({ note: event.target.value }))} />
        <PhotoPicker label="Photo" photos={item.photos} onError={setError} onChange={update => edit(item.key, now => ({ photos: update(now.photos) }))} /></div>}
    </li>)}</ol>
    {points.length < 30 && <div className="border-t border-deck-line px-4 py-1.5"><button type="button" onClick={() => setPoints(now => [...now, point()])} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-teal hover:underline"><Plus size={16} aria-hidden="true" />Ajouter un point</button></div>}
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-deck-line p-4"><p className="text-sm"><b className="block">{bad ? <><span>{points.length - bad > 1 ? `${points.length - bad} conformes` : `${points.length - bad} conforme`}</span>, <span>{bad} à corriger</span></> : 'Tout est conforme.'}</b><span className={soft}>{bad ? 'Une réserve est créée par point. L’Artisan et le Client sont prévenus.' : 'L’Artisan et le Client sont prévenus.'}</span></p>
      <StaffButton disabled={busy} className="min-h-11 max-sm:w-full">{busy ? 'Envoi…' : bad ? 'Envoyer à l’Artisan' : 'Valider le contrôle'}</StaffButton></div>
    {error && <p role="alert" className="border-t border-deck-line bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{error}</p>}
  </form></Card>;
}

function Recheck({ lot, reserve, onDone }: { lot: ControlledLot; reserve: ControlReserve; onDone: (message: string) => void | Promise<void> }) {
  const [again, setAgain] = useState(false); const [note, setNote] = useState(''); const [photos, setPhotos] = useState<DraftPhoto[]>([]);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const key = useRef(crypto.randomUUID());
  async function send(step: 'confirm_resolved' | 'request_recheck') {
    if (step === 'request_recheck' && note.trim().length < 3) { setError('Écrivez ce qu’il reste à corriger.'); return; }
    setBusy(true); setError('');
    try { await answerReserve({ awardItemId: lot.awardItemId, reserve, step, note, photos: step === 'request_recheck' ? photos : [], key: `${step}:${key.current}` }); await onDone(step === 'confirm_resolved' ? 'Point conforme : la réserve est levée.' : 'Renvoyé à l’Artisan.'); }
    catch (problem) { setError((problem as Error).message); setBusy(false); }
  }
  return <Card id={`controle-${reserve.id}`} className="scroll-mt-24 space-y-4 border-l-4 border-l-vif p-4"><div className="flex flex-wrap items-start justify-between gap-2"><Title hint={reserve.description}>{reserve.title}</Title><StatusBadge vivid tone="waiting">À revérifier</StatusBadge></div>
    {(reserve.photos.length > 0 || reserve.correctionPhotos.length > 0) && <div className="grid grid-cols-2 gap-2.5"><Photos photos={reserve.photos} caption={`Votre photo, ${longDay(reserve.createdAt)}`} alt="Avant la correction" /><Photos photos={reserve.correctionPhotos} caption={`Après correction, ${longDay(reserve.updatedAt)}`} alt="Après la correction" /></div>}
    {reserve.note && <p className="rounded-field bg-sand p-3 text-sm">« <span translate="no">{reserve.note}</span> »</p>}
    {again && <div className="flex flex-wrap gap-2"><Input autoFocus aria-label="Ce qu’il reste à corriger" placeholder="Ce qu’il reste à corriger" className="min-w-0 flex-[1_1_240px] bg-white" maxLength={2000} value={note} onChange={event => setNote(event.target.value)} /><PhotoPicker label="Photo" photos={photos} onChange={setPhotos} onError={setError} /></div>}
    {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
    <div className="flex flex-wrap justify-end gap-2 border-t border-deck-line pt-3">{again
      ? <><ToolButton className="min-h-11" disabled={busy} onClick={() => setAgain(false)}>Annuler</ToolButton><StaffButton type="button" className="min-h-11 max-sm:flex-1" disabled={busy} onClick={() => void send('request_recheck')}>Renvoyer à l’Artisan</StaffButton></>
      : <><ToolButton className="min-h-11 max-sm:flex-1 max-sm:justify-center" disabled={busy} onClick={() => setAgain(true)}>Encore à corriger</ToolButton><StaffButton type="button" className="min-h-11 max-sm:flex-1" disabled={busy} onClick={() => void send('confirm_resolved')}>Conforme</StaffButton></>}</div>
  </Card>;
}

/** Un lot vu par son architecte : corrections à revérifier, puis le contrôle, avec les envois de l'Artisan à côté. */
export default function ControlDesk({ lot, target, onChanged }: { lot: ControlledLot; target: string | null; onChanged: () => Promise<void> }) {
  const router = useRouter();
  const [again, setAgain] = useState(false); const [done, setDone] = useState('');
  const rechecks = lot.reserves.filter(reserve => reserve.canRecheck && reserve.status === 'correction_declared');
  const asked = lot.controls.filter(control => control.status === 'requested' && !control.controlledAt);
  const control = asked.find(item => item.id === target) ?? asked[0] ?? null;
  const finished = Boolean(lot.finishedAt && !lot.controls.some(item => item.controlledAt && item.controlledAt > lot.finishedAt!));
  const subject = rechecks.length ? lot.controls.find(item => item.id === rechecks[0].controlId) : control;
  const past = lot.controls.filter(item => item.controlledAt);
  const form = again || Boolean(control) || finished || (!past.length && !rechecks.length);
  const finish = async (message: string) => { setAgain(false); setDone(message); await onChanged(); window.scrollTo({ top: 0 }); };
  return <section className="space-y-3.5" aria-labelledby="control-title">
    <ProjectHero slim as="h1" titleId="control-title" back={{ onClick: () => router.push('/app/engineering/controls'), label: 'Contrôles et visites' }} photo="/simulateur/analyse.webp" title={subject ? controlTitle(subject, lot) : lot.lot}><><span translate="no">{lot.site}</span>, <span>lot</span> <span translate="no">{lot.lot}</span></></ProjectHero>
    {done && <p role="status" className="rounded-panel border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900">{done}</p>}
    <div className="grid items-start gap-3.5 lg:grid-cols-[1.6fr_1fr]">
      <div className="min-w-0 space-y-3.5">
        {rechecks.map(reserve => <Recheck key={`${reserve.id}:${reserve.revision}`} lot={lot} reserve={reserve} onDone={finish} />)}
        {form ? <ControlForm key={control?.id ?? `nouveau:${past.length}`} lot={lot} control={control} onSent={bad => finish(bad ? 'Envoyé à l’Artisan. Vous serez prévenu dès sa correction.' : 'Contrôle validé.')} />
          : <Card className="flex flex-wrap items-center justify-between gap-3 p-4"><p className="font-bold">Un autre travail à contrôler ?</p><ToolButton className="min-h-11" onClick={() => { setDone(''); setAgain(true); }}><Plus size={17} aria-hidden="true" />Nouveau contrôle</ToolButton></Card>}
        {past.length > 0 && <Card className="p-0"><div className="p-4 pb-2"><Title>Contrôles envoyés</Title></div><ul>{past.map(item => { const waiting = reservesOf(lot, item.id).filter(isOpen); return <li key={item.id} className="flex min-h-[55px] flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-deck-line px-4 py-2 text-sm"><span className="min-w-0"><b className="block break-words font-semibold">{controlTitle(item, lot)}</b><span className={soft}>{longDay(item.controlledAt!)}</span></span><StatusBadge vivid tone={waiting.length ? 'problem' : 'success'}>{waiting.length ? 'À corriger' : 'Conforme'}</StatusBadge></li>; })}</ul></Card>}
      </div>
      <Card className="space-y-4 p-4"><Title hint={lot.finishedAt ? `Déclaré terminé le ${longDay(lot.finishedAt)}` : <span translate="no">{lot.contractorName}</span>}>Envoyé par l’Artisan</Title>
        {lot.news.length ? lot.news.map(entry => <div key={entry.id} className="space-y-2.5"><Photos photos={entry.photos} caption={longDay(entry.at)} alt="Photo envoyée par l’Artisan" /><p className="break-words rounded-field bg-sand p-3 text-sm">« <span translate="no">{entry.note}</span> »</p></div>) : <p className="text-sm text-ink/70">Rien pour le moment.</p>}
        <p className={cn(soft, 'flex items-center gap-2')}><EyeOff size={16} aria-hidden="true" />Les prix ne sont pas visibles.</p></Card>
    </div>
  </section>;
}
