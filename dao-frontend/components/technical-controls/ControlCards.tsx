'use client';

import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DraftingCompass, HardHat, TriangleAlert } from 'lucide-react';
import { StaffButton } from '../backoffice/PageChrome';
import { ActionDialog, Card, dialogAction, Input, StatusBadge, ToolButton } from '../ui';
import { qualityApi } from '../execution-native/NativeTechnicalQuality';
import { answerReserve, controlTitle, isOpen, readControls, reservesOf, type Control, type ControlledLot, type ControlReserve, type DraftPhoto } from '../../lib/technical-controls';
import { longDay, PhotoPicker, Photos, RoundIcon, soft, Steps, Title } from './parts';

/** Réponse de l'Artisan : une phrase, une photo, « J'ai corrigé ». */
function Correction({ lot, reserve, onDone }: { lot: ControlledLot; reserve: ControlReserve; onDone: () => Promise<void> }) {
  const [note, setNote] = useState(''); const [photos, setPhotos] = useState<DraftPhoto[]>([]);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const key = useRef(crypto.randomUUID());
  async function send(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try { await answerReserve({ awardItemId: lot.awardItemId, reserve, step: 'declare_correction', note: note.trim() || 'Correction faite.', photos, key: key.current }); await onDone(); }
    catch (problem) { setError((problem as Error).message); setBusy(false); }
  }
  return <form onSubmit={send} className="space-y-3"><label className="block text-sm font-semibold">Votre réponse<Input className="mt-1.5 bg-white font-normal" maxLength={2000} placeholder="Exemple : cales ajoutées ce matin" value={note} onChange={event => setNote(event.target.value)} /></label>
    {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
    <div className="flex flex-wrap gap-2"><PhotoPicker label="Ajouter une photo" photos={photos} onChange={setPhotos} onError={setError} /><StaffButton disabled={busy} className="min-h-11 max-sm:flex-1">{busy ? 'Envoi…' : 'J’ai corrigé'}</StaffButton></div></form>;
}

/** Décision du Client : attendre son architecte, ou lever la réserve après un avertissement. */
function Decision({ lot, reserve, onDone }: { lot: ControlledLot; reserve: ControlReserve; onDone: () => Promise<void> }) {
  const [open, setOpen] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const key = useRef(crypto.randomUUID());
  const waiting = Boolean(lot.controllerName);
  async function lift() {
    setBusy(true); setError('');
    try { await answerReserve({ awardItemId: lot.awardItemId, reserve, step: 'confirm_resolved', note: waiting ? 'Levée par le Client sans attendre l’avis de son architecte.' : undefined, key: key.current }); setOpen(false); await onDone(); }
    catch (problem) { setError((problem as Error).message); setBusy(false); }
  }
  return <><div className="flex items-start gap-3"><RoundIcon><HardHat size={18} /></RoundIcon><p className="text-sm"><b className="block">{reserve.status === 'correction_declared' ? 'Correction envoyée par l’Artisan' : 'Réserve envoyée à l’Artisan'}</b>
      <span>{!waiting ? 'Vous contrôlez vous-même : levez la réserve quand la correction vous convient.' : reserve.status === 'correction_declared' ? 'Votre architecte va la revérifier. Vous n’avez rien à faire.' : 'Correction en attente. Vous n’avez rien à faire.'}</span></p></div>
    {reserve.canLift ? <div className="flex justify-end border-t border-deck-line pt-3"><ToolButton className="min-h-11" onClick={() => setOpen(true)}>{waiting ? 'Lever la réserve sans attendre' : 'Lever la réserve'}</ToolButton></div>
      : lot.accordRequired && <p className={soft}>Vous avez rendu l’accord de votre architecte obligatoire : lui seul lève cette réserve.</p>}
    {open && <ActionDialog title={waiting ? 'Votre architecte demande une correction' : 'Lever cette réserve ?'} busy={busy} onClose={() => setOpen(false)} actions={waiting
      ? <><button type="button" className={dialogAction.main} disabled={busy} onClick={() => setOpen(false)}>Attendre la correction</button><button type="button" className={dialogAction.back} disabled={busy} onClick={() => void lift()}>Lever la réserve quand même</button></>
      : <><button type="button" className={dialogAction.main} disabled={busy} onClick={() => void lift()}>Lever la réserve</button><button type="button" className={dialogAction.back} disabled={busy} onClick={() => setOpen(false)}>Retour</button></>}>
      <p className="flex gap-2.5"><TriangleAlert size={20} aria-hidden="true" className="shrink-0 text-red-700" /><span><span>Un point n’est pas conforme :</span> « <span translate="no">{reserve.title}</span> ». <span>Votre choix sera noté dans l’historique avec l’avis de l’architecte.</span></span></p>
      {error && <p role="alert" className="font-semibold text-red-700">{error}</p>}</ActionDialog>}</>;
}

function ControlCard({ lot, control, onDone }: { lot: ControlledLot; control: Control; onDone: () => Promise<void> }) {
  const reserves = reservesOf(lot, control.id), open = reserves.filter(isOpen), client = lot.role === 'client';
  const toFix = open.filter(reserve => reserve.status !== 'correction_declared');
  const good = control.points?.filter(point => point.ok).length ?? 0, bad = (control.points?.length ?? 0) - good;
  const state = !control.controlledAt ? ['À contrôler', 'waiting'] as const : !open.length ? ['Conforme', 'success'] as const
    : !toFix.length ? ['À revérifier', 'waiting'] as const : client ? ['À corriger', 'problem'] as const : [toFix.length > 1 ? `${toFix.length} points à corriger` : '1 point à corriger', 'problem'] as const;
  return <Card id={`controle-${control.id}`} className="scroll-mt-24 space-y-4 p-4 lg:p-5">
    <div className="flex flex-wrap items-start justify-between gap-2"><Title hint={client || !lot.controllerName ? <><span>Lot</span> <span translate="no">{lot.lot}</span></> : <><span>Contrôlé par</span> <span translate="no">{lot.controllerName}</span></>}>{controlTitle(control, lot)}</Title><StatusBadge vivid tone={state[1]}>{state[0]}</StatusBadge></div>
    <Steps corrected={bad > 0} at={!control.controlledAt ? 1 : open.length ? 2 : 4} />
    {open.map(reserve => <div key={`${reserve.id}:${reserve.revision}`} id={`controle-${reserve.id}`} className={`scroll-mt-24 border-t border-deck-line pt-4 ${reserve.photos.length ? 'grid gap-4 lg:grid-cols-[260px_1fr] lg:gap-6' : ''}`}>
      <Photos photos={reserve.photos} caption={`Photo de l’architecte, ${longDay(reserve.createdAt)}`} alt={reserve.title} />
      <div className="min-w-0 space-y-3">{client
        ? <div className="flex items-start gap-3"><RoundIcon><DraftingCompass size={18} /></RoundIcon><p className="min-w-0 break-words text-sm"><b className="block"><span>Avis de votre architecte :</span> <span>{good > 1 ? `${good} conformes` : `${good} conforme`}</span>, <span>{bad} à corriger</span></b><span className="block font-semibold" translate="no">{reserve.title}</span><span translate="no">{reserve.description}</span></p></div>
        : <div className="break-words"><p className="font-bold" translate="no">{reserve.title}</p><p className="text-sm text-ink/80" translate="no">{reserve.description}</p>{['recheck_requested', 'reopened'].includes(reserve.status) && reserve.note && <p className="mt-2 rounded-field bg-sand p-3 text-sm"><b>Encore à corriger :</b> <span translate="no">{reserve.note}</span></p>}</div>}
        {client ? <Decision lot={lot} reserve={reserve} onDone={onDone} /> : reserve.canCorrect ? <Correction lot={lot} reserve={reserve} onDone={onDone} /> : <p className="rounded-field bg-sand p-3 text-sm">Correction envoyée. L’architecte va la revérifier.</p>}
      </div></div>)}
  </Card>;
}

/** L'Artisan fait contrôler un travail avant de continuer (ferraillage, canalisations…). */
function AskControl({ lots, onDone }: { lots: ControlledLot[]; onDone: () => Promise<void> }) {
  const [open, setOpen] = useState(false); const [work, setWork] = useState(''); const [lotId, setLotId] = useState(lots[0].awardItemId);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  async function send(event: React.FormEvent) {
    event.preventDefault(); if (work.trim().length < 3) { setError('Écrivez le travail terminé.'); return; }
    setBusy(true); setError('');
    try { await qualityApi('inspections', 'POST', { award_item_id: lotId, note: work.trim() }); setWork(''); setOpen(false); await onDone(); } catch (problem) { setError((problem as Error).message); }
    setBusy(false);
  }
  return <Card className="space-y-3 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div className="min-w-0 flex-[1_1_240px]"><p className="font-bold">Un travail est terminé ?</p><p className={soft}><span translate="no">{lots[0].controllerName}</span> <span>contrôle ce chantier pour le Client.</span></p></div>
    {!open && <ToolButton className="min-h-11 max-sm:w-full max-sm:justify-center" onClick={() => setOpen(true)}>Faire contrôler un travail</ToolButton>}</div>
    {open && <form onSubmit={send} className="flex flex-wrap items-end gap-2 border-t border-deck-line pt-3">{lots.length > 1 && <label className="min-w-0 flex-[1_1_180px] text-sm font-semibold">Lot<select value={lotId} onChange={event => setLotId(event.target.value)} className="mt-1.5 min-h-[46px] w-full rounded-field border border-deck-line bg-white px-3 text-sm font-normal">{lots.map(lot => <option key={lot.awardItemId} value={lot.awardItemId}>{lot.lot}</option>)}</select></label>}
      <label className="min-w-0 flex-[2_1_240px] text-sm font-semibold">Travail terminé<Input autoFocus className="mt-1.5 bg-white font-normal" maxLength={160} placeholder="Exemple : ferraillage de la dalle" value={work} onChange={event => setWork(event.target.value)} /></label>
      <StaffButton disabled={busy} className="min-h-[46px] max-sm:w-full">{busy ? 'Envoi…' : 'Prévenir l’architecte'}</StaffButton></form>}
    {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}</Card>;
}

/** Contrôle des travaux vu par l'Artisan et par le Client. Rien ne s'affiche sur un chantier sans architecte. */
export default function ControlCards({ projectId }: { projectId: string }) {
  const target = useSearchParams().get('controle');
  const [lots, setLots] = useState<ControlledLot[]>([]); const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setLots(await readControls(projectId)); setError(''); } catch (problem) { setError((problem as Error).message); }
  }, [projectId]);
  useEffect(() => { setLots([]); void load(); }, [load]);
  const mine = lots.filter(lot => (lot.role === 'client' || lot.role === 'contractor') && (lot.controllerName || lot.reserves.some(reserve => reserve.byController)));
  useEffect(() => { if (target && lots.length) document.getElementById(`controle-${target}`)?.scrollIntoView({ block: 'start' }); }, [target, lots.length]);
  // Sans lien vers un contrôle, une lecture en panne ne gêne pas la page : cette partie est facultative.
  if (error && target) return <Card className="flex flex-wrap items-center justify-between gap-3 p-4"><p role="alert" className="text-sm font-semibold text-red-700">{error}</p><ToolButton onClick={() => void load()}>Réessayer</ToolButton></Card>;
  if (!mine.length) return null;
  const all = mine.flatMap(lot => lot.controls.filter(control => lot.controllerName || control.controlledAt).map(control => ({ lot, control, open: !control.controlledAt || reservesOf(lot, control.id).some(isOpen) })));
  const active = all.filter(item => item.open || item.control.id === target), past = all.filter(item => !active.includes(item));
  const asking = mine.filter(lot => lot.role === 'contractor' && lot.controllerName);
  if (!all.length && !asking.length) return null;
  return <section aria-label="Contrôle des travaux" className="space-y-3.5">
    {active.map(item => <ControlCard key={item.control.id} lot={item.lot} control={item.control} onDone={load} />)}
    {asking.length > 0 && <AskControl lots={asking} onDone={load} />}
    {past.length > 0 && <Card className="p-0"><div className="p-4 pb-2"><Title>Travaux contrôlés</Title></div><ul>{past.map(({ lot, control }) => <li key={control.id} className="flex min-h-[55px] items-center justify-between gap-3 border-t border-deck-line px-4 py-2 text-sm"><span className="min-w-0"><b className="block break-words font-semibold">{controlTitle(control, lot)}</b><span className={soft}>{longDay(control.controlledAt!)}</span></span><StatusBadge vivid tone="success">Conforme</StatusBadge></li>)}</ul></Card>}
  </section>;
}
