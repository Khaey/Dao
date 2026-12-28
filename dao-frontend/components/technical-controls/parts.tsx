'use client';
// #1014 — Éléments partagés du contrôle des travaux (maquettes validées le 28/12/2026).
import { useState, type ReactNode } from 'react';
import { Camera, X } from 'lucide-react';
import { SitePhoto, BlobPhoto } from '../site-photos/parts';
import { cn } from '../../lib/utils';
import { preparePhoto } from '../../lib/site-photos';
import type { ControlPhoto, DraftPhoto } from '../../lib/technical-controls';

export const soft = 'text-[13px] leading-snug text-[#5E584F]';
export const longDay = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
export const Title = ({ children, hint }: { children: ReactNode; hint?: ReactNode }) => <div className="min-w-0"><h2 className="break-words text-lg font-bold tracking-tight text-ink">{children}</h2>{hint && <p className={soft}>{hint}</p>}</div>;
export const RoundIcon = ({ children }: { children: ReactNode }) => <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FFE3CF] text-vif">{children}</span>;

/** Terminé, contrôlé, à corriger, conforme : l'étape en cours est orange, les étapes passées sont vertes. */
export function Steps({ at, corrected }: { at: number; corrected: boolean }) {
  const steps = corrected ? ['Terminé', 'Contrôlé', 'À corriger', 'Conforme'] : ['Terminé', 'Contrôlé', 'Conforme'];
  return <ol className="grid auto-cols-fr grid-flow-col gap-1.5">{steps.map((step, i) => <li key={step} aria-current={i === at ? 'step' : undefined} className="text-center text-[12.5px] font-semibold lg:text-sm">
    <span className={cn('mb-1.5 block h-1.5 rounded-full', i < at ? 'bg-deck-green' : i === at ? 'bg-vif' : 'bg-[#EADFD2]')} /><span className={i > at ? 'text-[#6f675d]' : 'text-ink'}>{step}</span></li>)}</ol>;
}

export function Photos({ photos, caption, alt }: { photos: ControlPhoto[]; caption: string; alt: string }) {
  if (!photos.length) return null;
  return <figure className="min-w-0"><div className={cn('grid gap-2', photos.length > 1 && 'grid-cols-2')}>{photos.map(photo => <a key={photo.documentId} href={photo.url ?? undefined} target="_blank" rel="noreferrer" className={cn('block overflow-hidden rounded-field', photos.length > 1 ? 'h-[92px]' : 'h-[150px]')}><SitePhoto photo={{ ...photo, name: '' }} alt={alt} /></a>)}</div>
    <figcaption className={cn(soft, 'mt-1')}>{caption}</figcaption></figure>;
}

/** Bouton « Photo » et vignettes à envoyer. Cinq photos au plus. */
export function PhotoPicker({ label, photos, onChange, onError }: { label: string; photos: DraftPhoto[]; onChange: (update: (now: DraftPhoto[]) => DraftPhoto[]) => void; onError: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  async function add(files: File[]) {
    setBusy(true); onError('');
    for (const file of files) try { const blob = await preparePhoto(file); onChange(now => now.length < 5 ? [...now, { id: crypto.randomUUID(), blob }] : now); } catch (problem) { onError((problem as Error).message); }
    setBusy(false);
  }
  return <>
    {photos.length < 5 && <label className={cn('inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-field border border-deck-line px-3 text-sm font-semibold text-ink transition focus-within:ring-4 focus-within:ring-teal/15 hover:bg-sand', busy && 'pointer-events-none opacity-50')}>
      <Camera size={17} aria-hidden="true" />{label}<input type="file" accept="image/*" multiple className="sr-only" disabled={busy} onChange={event => { void add([...event.target.files ?? []].slice(0, 5)); event.target.value = ''; }} /></label>}
    {photos.length > 0 && <ul className="flex basis-full flex-wrap gap-2">{photos.map((photo, i) => <li key={photo.id} className="relative h-20 w-20 overflow-hidden rounded-field"><BlobPhoto blob={photo.blob} alt={`Photo ${i + 1}`} />
      <button type="button" aria-label={`Retirer la photo ${i + 1}`} onClick={() => onChange(now => now.filter(item => item.id !== photo.id))} className="absolute right-0 top-0 flex h-11 w-11 items-start justify-end p-1"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-ink/80 text-white"><X size={14} aria-hidden="true" /></span></button></li>)}</ul>}
  </>;
}
