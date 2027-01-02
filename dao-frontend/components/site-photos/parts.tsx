'use client';
// #926 — Éléments partagés du carnet de chantier sur téléphone (maquette validée le 25/12/2026).
import { useEffect, useState, type ReactNode } from 'react';
import { CheckCheck, Clock, ImageIcon } from 'lucide-react';
import { Badge, Button } from '../ui';
import { lotIcon } from '../ui/lot-icon';
import { cn } from '../../lib/utils';
import type { JournalEntry, JournalLot, JournalPhoto, PendingEntry, PhotoJournal } from '../../lib/site-photos';

export const panel = 'rounded-panel border border-deck-line bg-deck-card';
/** Action principale de la maquette, au doigt : 46 px de haut. */
export const MainButton = ({ className, ...props }: React.ComponentProps<typeof Button>) => <Button className={cn('min-h-[46px] gap-2 rounded-field bg-vif px-5 text-base font-bold hover:bg-teal', className)} {...props} />;
export const SideButton = ({ className, ...props }: React.ComponentProps<typeof Button>) => <Button className={cn('min-h-[46px] gap-1.5 rounded-field border border-deck-line bg-deck-card px-[15px] text-[15px] text-ink hover:bg-sand', className)} {...props} />;

const time = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
const dayName = (date: Date) => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' as const }) }).format(date);
const daysAgo = (date: Date) => { const day = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime(); return Math.round((day(new Date()) - day(date)) / 86_400_000); };
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const dayLabel = (iso: string) => { const date = new Date(iso), ago = daysAgo(date); return ago === 0 ? 'Aujourd’hui' : ago === 1 ? 'Hier' : capital(dayName(date)); };
export const clock = (iso: string) => time.format(new Date(iso));

export type Shown = { key: string; at: string; note: string; place: string | null; photo: ReactNode; more: number; badges: ReactNode; href?: string; actions?: ReactNode };

/** Photo du carnet ; un texte discret la remplace si elle ne peut pas être affichée. */
export function SitePhoto({ photo, alt, className }: { photo: JournalPhoto | undefined; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!photo?.url || failed) return <span className={cn('flex h-full w-full items-center justify-center bg-sand text-ink/45', className)}><ImageIcon size={24} aria-hidden="true" /><span className="sr-only">{alt}</span></span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={photo.url} alt={alt} crossOrigin={photo.url.startsWith('https:') ? 'anonymous' : undefined} loading="lazy" decoding="async" onError={() => setFailed(true)} className={cn('h-full w-full object-cover', className)} />;
}
export function BlobPhoto({ blob, alt }: { blob: Blob; alt: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => { const next = URL.createObjectURL(blob); setUrl(next); return () => URL.revokeObjectURL(next); }, [blob]);
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt={alt} className="h-full w-full object-cover" /> : <span className="block h-full w-full bg-sand" />;
}

export function LotCard({ lot, selected, onSelect }: { lot: JournalLot; selected?: boolean; onSelect?: () => void }) {
  const [Icon, color] = lotIcon(lot.title);
  const content = <><span className="flex items-center gap-2.5"><Icon size={20} color={color} aria-hidden="true" className="shrink-0" /><span className="min-w-0 flex-1 truncate text-base font-bold text-ink">{lot.title}</span><span className="text-base font-bold tabular-nums text-ink">{lot.percent} %</span></span>
    {lot.declaredPercent !== null && <span className="mt-1 block text-xs text-ink/65">Officiel · dernière déclaration {lot.declaredPercent} % · {lot.agreementStatus === 'confirmed' ? 'confirmée' : lot.agreementStatus === 'contested' ? 'contestée' : lot.agreementStatus === 'evidence_requested' ? 'justificatifs demandés' : 'en attente du Client'}</span>}
    <span className="mt-2 block h-2 overflow-hidden rounded-full bg-[#e6ded3]" role="progressbar" aria-label={`Avancement ${lot.title}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={lot.percent}><span className="block h-full rounded-full bg-vif" style={{ width: `${lot.percent}%` }} /></span></>;
  const look = cn(panel, 'block px-3.5 py-3 text-left', onSelect && 'w-[78%] shrink-0 snap-start lg:w-full', selected && 'border-vif bg-deck-open');
  return onSelect ? <button type="button" aria-pressed={selected} onClick={onSelect} className={look}>{content}</button> : <div className={look}>{content}</div>;
}

const seen = (entry: JournalEntry) => entry.observations.some(item => item.outcome === 'acknowledged' || item.outcome === 'technical_validated');
const openQuestion = (entry: JournalEntry) => entry.observations.some(item => item.outcome === 'question' && !item.reply);
export function EntryBadges({ entry, role }: { entry: JournalEntry; role: PhotoJournal['role'] }) {
  const client = role === 'client';
  return <>
    {entry.photos.length ? <Badge vivid tone="clay">Photographié</Badge> : <Badge vivid>Déclaré</Badge>}
    {entry.agreementStatus === 'confirmed' ? <Badge vivid tone="success">Avancement confirmé</Badge>
      : entry.agreementStatus === 'evidence_requested' ? <Badge vivid tone="waiting">Justificatifs demandés</Badge>
      : entry.agreementStatus === 'contested' || entry.observations.some(item => item.outcome === 'disputed') ? <Badge vivid tone="red">Point signalé</Badge>
      : openQuestion(entry) ? <Badge vivid tone="waiting">{client ? 'Question posée' : 'Question du Client'}</Badge>
      : seen(entry) ? <Badge vivid tone="success"><CheckCheck size={14} aria-hidden="true" className="mr-1" />{client ? 'Vu' : 'Vu par le Client'}</Badge>
      : client ? <Badge vivid tone="teal">Nouveau</Badge> : <Badge vivid>Client prévenu</Badge>}
  </>;
}
export function PendingBadge({ entry, offline }: { entry: PendingEntry; offline: boolean }) {
  return entry.error ? <Badge vivid tone="red">Envoi refusé</Badge> : <Badge vivid tone="waiting"><Clock size={14} aria-hidden="true" className="mr-1" />{offline ? 'En attente du réseau' : 'Envoi en cours'}</Badge>;
}

export function EntryList({ rows }: { rows: Shown[] }) {
  const days = rows.reduce<{ label: string; rows: Shown[] }[]>((list, row) => { const label = dayLabel(row.at); if (list.at(-1)?.label === label) list.at(-1)!.rows.push(row); else list.push({ label, rows: [row] }); return list; }, []);
  return <div className={cn(panel, 'px-3.5 pb-0.5 pt-3 lg:px-5')}>{days.map(day => <section key={day.label} className="pb-2 last:pb-0">
    <h2 className="pb-2 pt-1 text-sm font-bold text-teal">{day.label}</h2>
    <ul className="lg:grid lg:grid-cols-2 lg:gap-x-6 xl:grid-cols-3">{day.rows.map(row => <li key={row.key} data-testid="carnet-entry" className="relative flex gap-3 border-t border-deck-line py-[11px]">
      <div className="relative h-[88px] w-[88px] shrink-0 overflow-hidden rounded-field">{row.photo}{row.more > 0 && <span className="absolute bottom-[5px] right-[5px] rounded-md bg-ink/80 px-1.5 text-xs font-bold leading-5 text-white" dir="ltr">+{row.more}</span>}</div>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h3 className="line-clamp-2 text-base font-bold leading-tight text-ink" translate="no">{row.href ? <a href={row.href} data-entry={row.key} className="after:absolute after:inset-0">{row.note}</a> : row.note}</h3>
        <p className="truncate text-[13.5px] text-ink/70"><span>{`${day.label === 'Aujourd’hui' ? '' : `${day.label.split(' ')[0]}, `}${clock(row.at)}`}</span>{row.place && <> · <span translate="no">{row.place}</span></>}</p>
        <div className="mt-auto flex flex-wrap gap-1.5">{row.badges}</div>{row.actions}
      </div></li>)}</ul></section>)}</div>;
}
