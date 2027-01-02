'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { Bell, Camera, Minus, Plus, Send, X } from 'lucide-react';
import { Input } from '../ui';
import ProjectHero from '../project-tabs/ProjectHero';
import { defaultProjectPhoto } from '../../../dao-backend/src/project-journey/hero';
import { fieldClass } from '../../app/app/projects/_components/ProjectUi';
import { cn } from '../../lib/utils';
import { preparePhoto, type JournalEntry, type JournalLot } from '../../lib/site-photos';
import { BlobPhoto, MainButton, panel } from './parts';

export type NewPhotos = { awardItemId: string; eventId?: string; note: string; place: string | null; percent: number | null; photos: Blob[] };
const MAX = 10;

/** Écran 3 de la maquette : une photo suffit pour envoyer ; la phrase, l'endroit et l'avancement restent facultatifs. */
export default function AddPhotos({ files, lots, entries, lotId, projectTitle, onBack, onSend }: { files: File[]; lots: JournalLot[]; entries: JournalEntry[]; lotId: string; projectTitle: string; onBack: () => void; onSend: (entry: NewPhotos) => Promise<void> }) {
  const [photos, setPhotos] = useState<{ id: string; blob: Blob }[]>([]);
  const [preparing, setPreparing] = useState(0);
  const [lot, setLot] = useState(lotId);
  const current = lots.find(item => item.awardItemId === lot) ?? lots[0];
  const [note, setNote] = useState(''); const [place, setPlace] = useState(''); const [otherPlace, setOtherPlace] = useState(false);
  const [percent, setPercent] = useState(current.declaredPercent ?? current.percent); const [eventId, setEventId] = useState('');
  const existing = entries.filter(entry => entry.awardItemId === current.awardItemId);
  const selectedEvent = existing.find(entry => entry.id === eventId);
  const [error, setError] = useState(''); const [saving, setSaving] = useState(false); const [arabic, setArabic] = useState(false);
  useEffect(() => { setArabic(window.localStorage.getItem('dao:langue') === 'ar'); }, []);
  const id = useId(); const started = useRef(false); const camera = useRef<HTMLInputElement>(null);

  async function add(list: File[]) {
    setError(''); setPreparing(value => value + list.length);
    for (const file of list) {
      try { const blob = await preparePhoto(file); setPhotos(value => value.length < MAX ? [...value, { id: crypto.randomUUID(), blob }] : value); } catch (exception) { setError((exception as Error).message); }
      setPreparing(value => value - 1);
    }
  }
  useEffect(() => { if (!started.current) { started.current = true; void add(files.slice(0, MAX)); } }, [files]);
  useEffect(() => { window.scrollTo(0, 0); }, []);
  function chooseLot(next: string) { const selected = lots.find(item => item.awardItemId === next)!; setLot(next); setPlace(''); setOtherPlace(false); setEventId(''); setPercent(selected.declaredPercent ?? selected.percent); }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!photos.length) { setError('Ajoutez au moins une photo.'); return; }
    setSaving(true); setError('');
    try { await onSend({ awardItemId: current.awardItemId, ...(selectedEvent ? { eventId: selectedEvent.id } : {}), note: selectedEvent ? selectedEvent.note : note.trim().length < 3 ? `${note.trim()} Photo du chantier`.trim() : note.trim(), place: selectedEvent ? selectedEvent.place : place.trim() || null, percent: selectedEvent ? null : percent === (current.declaredPercent ?? current.percent) ? null : percent, photos: photos.map(photo => photo.blob) }); }
    catch { setError('Ce téléphone n’a plus assez de place pour garder l’envoi. Libérez de l’espace puis réessayez.'); setSaving(false); }
  }
  const label = 'mb-1.5 block text-[14.5px] font-bold text-ink';
  const chip = (on: boolean) => cn('min-h-11 rounded-chip border px-3.5 text-[14.5px] font-semibold', on ? 'border-vif bg-deck-open text-tealdark' : 'border-deck-line bg-white text-ink');
  const step = 'flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-field border border-deck-line bg-white text-ink disabled:opacity-40';
  return <form onSubmit={submit} className="mx-auto max-w-2xl space-y-3">
    <ProjectHero slim back={{ onClick: onBack, label: 'Retour au carnet' }} photo={defaultProjectPhoto('renovation')} title="Ajouter au carnet" titleId="carnet-title" as="h1"><span translate="no">{current.title} · {projectTitle}</span></ProjectHero>
    <div className={cn(panel, 'space-y-4 p-3.5 lg:p-5')}>
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5" aria-label="Photos à envoyer">
        {photos.map((photo, index) => <li key={photo.id} className="relative aspect-square overflow-hidden rounded-field"><BlobPhoto blob={photo.blob} alt={`Photo ${index + 1}`} />
          <button type="button" aria-label={`Retirer la photo ${index + 1}`} onClick={() => setPhotos(value => value.filter(item => item.id !== photo.id))} className="absolute right-0 top-0 flex h-11 w-11 items-start justify-end p-1.5"><span className="flex h-6 w-6 items-center justify-center rounded-md bg-ink/80 text-white"><X size={15} aria-hidden="true" /></span></button></li>)}
        {preparing > 0 && <li className="aspect-square animate-pulse rounded-field bg-sand"><span role="status" className="sr-only">Préparation des photos…</span></li>}
        {photos.length + preparing < MAX && <li><button type="button" onClick={() => camera.current?.click()} className="flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-field border-[1.5px] border-dashed border-[#c9b9a4] text-[13.5px] font-semibold text-teal"><Camera size={24} aria-hidden="true" />Ajouter</button></li>}
      </ul>
      <input ref={camera} type="file" accept="image/*" multiple hidden data-testid="carnet-more" onChange={event => { void add([...event.target.files ?? []].slice(0, MAX - photos.length)); event.target.value = ''; }} />
      {lots.length > 1 && <label className="block"><span className={label}>Lot</span><select className={cn(fieldClass, 'text-base')} value={current.awardItemId} onChange={event => chooseLot(event.target.value)} translate="no">{lots.map(item => <option key={item.awardItemId} value={item.awardItemId}>{item.title}</option>)}</select></label>}
      <label className="block"><span className={label}>{arabic ? 'إرفاق الصور' : 'Rattacher les photos'}</span><select aria-label={arabic ? 'إرفاق الصور' : 'Rattacher les photos'} className={cn(fieldClass, 'text-base')} value={eventId} onChange={event => setEventId(event.target.value)}><option value="">Nouvelle déclaration ou intervention</option>{existing.map(entry => <option key={entry.id} value={entry.id}>{entry.percent === null ? 'Intervention' : 'Déclaration'} · {entry.note.slice(0, 100)}</option>)}</select></label>
      {selectedEvent ? <p role="status" className="rounded-field bg-sand px-3 py-2 text-sm text-ink/75">Les photos seront ajoutées à cette entrée. L’avancement déclaré restera inchangé.</p> : <>
      <div><label htmlFor={`${id}-note`} className={label}>Ce qui est fait <span className="font-normal text-ink/60">(facultatif)</span></label><textarea id={`${id}-note`} rows={2} maxLength={1000} value={note} onChange={event => setNote(event.target.value)} placeholder="Ex. Salle de bain terminée" className={cn(fieldClass, 'min-h-[68px] resize-none text-base')} /></div>
      <div role="group" aria-label="Où"><span className={label}>Où <span className="font-normal text-ink/60">(facultatif)</span></span><div className="flex flex-wrap gap-2">
        {current.places.slice(0, 6).map(name => <button key={name} type="button" translate="no" aria-pressed={!otherPlace && place === name} onClick={() => { setOtherPlace(false); setPlace(value => value === name && !otherPlace ? '' : name); }} className={chip(!otherPlace && place === name)}>{name}</button>)}
        {!otherPlace && <button type="button" onClick={() => { setOtherPlace(true); setPlace(''); }} aria-label={current.places.length ? 'Autre endroit' : undefined} className={cn(chip(false), 'inline-flex min-w-11 items-center justify-center gap-1.5 border-dashed bg-transparent', current.places.length > 0 && 'px-2.5')}><Plus size={18} aria-hidden="true" />{current.places.length ? null : 'Ajouter un endroit'}</button>}
        {otherPlace && <Input autoFocus aria-label="Endroit" maxLength={80} value={place} onChange={event => setPlace(event.target.value)} placeholder="Ex. Salle de bain" className="min-w-0 flex-[1_1_180px] bg-white text-base" />}
      </div></div>
      <div role="group" aria-label="Avancement du lot"><span className={label}>Avancement du lot <span className="font-normal text-ink/60">(facultatif)</span></span><div className="flex items-center gap-3 sm:max-w-sm">
        <button type="button" aria-label="Moins 5 %" disabled={percent <= 0} onClick={() => setPercent(value => Math.max(0, value - 5))} className={step}><Minus size={20} aria-hidden="true" /></button>
        <p className="flex-1 text-center" aria-live="polite"><span className="block text-[26px] font-extrabold leading-tight tabular-nums">{percent} %</span><span className="block text-[13.5px] text-ink/70">{percent === (current.declaredPercent ?? current.percent) ? 'Inchangé' : `${current.declaredPercent ?? current.percent} % avant cet envoi`}</span></p>
        <button type="button" aria-label="Plus 5 %" disabled={percent >= 100} onClick={() => setPercent(value => Math.min(100, value + 5))} className={step}><Plus size={20} aria-hidden="true" /></button>
      </div></div>
      </>}
    </div>
    {error && <p role="alert" className="rounded-panel border border-red-200 bg-red-50 px-3.5 py-3 text-sm font-semibold text-red-800">{error}</p>}
    <div className="flex items-center justify-between gap-3 px-0.5"><p className="flex items-center gap-1.5 text-sm text-ink/75"><Bell size={18} aria-hidden="true" className="shrink-0" />Le Client sera prévenu</p><MainButton type="submit" disabled={saving || preparing > 0}><Send size={18} aria-hidden="true" />{saving ? 'Envoi…' : 'Envoyer'}</MainButton></div>
  </form>;
}
