'use client';
import { useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Flag, MessageCircle, Send } from 'lucide-react';
import { Badge } from '../ui';
import ProjectHero from '../project-tabs/ProjectHero';
import { defaultProjectPhoto } from '../../../dao-backend/src/project-journey/hero';
import { fieldClass } from '../../app/app/projects/_components/ProjectUi';
import { cn } from '../../lib/utils';
import { answerEntry, isOffline, replyToClient, type JournalEntry, type JournalLot, type JournalObservation, type PhotoJournal } from '../../lib/site-photos';
import { clock, dayLabel, EntryBadges, MainButton, panel, SideButton, SitePhoto } from './parts';

const when = (iso: string) => `${dayLabel(iso)}, ${clock(iso)}`;
const titles: Record<JournalObservation['outcome'], string> = { acknowledged: 'Vu par le Client', technical_validated: 'Étape confirmée techniquement par le Client', question: 'Question du Client', disputed: 'Point signalé par le Client', progress_confirmed: 'Avancement confirmé par le Client', evidence_requested: 'Justificatifs demandés par le Client' };

function Composer({ label, placeholder, button, onSend, onCancel }: { label: string; placeholder: string; button: string; onSend: (text: string) => Promise<void>; onCancel?: () => void }) {
  const [text, setText] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  return <form className={cn(panel, 'space-y-2.5 p-3.5')} onSubmit={async event => { event.preventDefault(); setBusy(true); setError('');
    try { await onSend(text.trim()); } catch (exception) { setError(isOffline(exception) ? 'Pas de réseau. Votre texte reste ici : réessayez dans un instant.' : (exception as Error).message); setBusy(false); } }}>
    <label className="block text-[14.5px] font-bold text-ink">{label}<textarea autoFocus={Boolean(onCancel)} rows={2} minLength={3} maxLength={1000} required value={text} onChange={event => setText(event.target.value)} placeholder={placeholder} className={cn(fieldClass, 'mt-1.5 min-h-[68px] resize-none text-base font-normal')} /></label>
    {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
    <div className="flex flex-wrap gap-2"><MainButton type="submit" disabled={busy || text.trim().length < 3}><Send size={18} aria-hidden="true" />{busy ? 'Envoi…' : button}</MainButton>{onCancel && <SideButton type="button" onClick={onCancel}>Annuler</SideButton>}</div>
  </form>;
}

/** Écran 7 de la maquette : la photo en grand, puis la réponse du Client ou de l'Artisan. */
export default function EntryDetail({ entry, lot, role, projectTitle, onBack, onChanged }: { entry: JournalEntry; lot: JournalLot | undefined; role: PhotoJournal['role']; projectTitle: string; onBack: () => void; onChanged: () => Promise<void> }) {
  const [shown, setShown] = useState(0); const [writing, setWriting] = useState<'question' | 'disputed' | 'evidence_requested' | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const strip = useRef<HTMLDivElement>(null); const keys = useRef<Record<string, string>>({});
  const seenAt = entry.observations.find(item => item.outcome === 'acknowledged')?.createdAt;
  const thread = entry.observations.filter(item => item.outcome !== 'acknowledged' || item.reason);
  // Une même réponse garde sa clé : un second essai après une coupure ne crée pas de doublon.
  const answer = async (outcome: 'acknowledged' | 'question' | 'disputed' | 'progress_confirmed' | 'evidence_requested', reason: string | null) => { const name = `${outcome}:${reason ?? ''}`; await answerEntry(entry.id, outcome, reason, keys.current[name] ??= `reponse-${crypto.randomUUID()}`); setWriting(null); await onChanged(); };
  const markSeen = async () => { setBusy(true); setError(''); try { await answer('acknowledged', null); } catch (exception) { setError(isOffline(exception) ? 'Pas de réseau. Réessayez dans un instant.' : (exception as Error).message); } finally { setBusy(false); } };
  const move = (step: number) => { const box = strip.current; if (box) box.scrollTo({ left: Math.sign(box.scrollLeft || (document.dir === 'rtl' ? -1 : 1)) * (shown + step) * box.clientWidth, behavior: 'smooth' }); };
  const arrow = 'absolute top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-field bg-ink/70 text-white disabled:opacity-0 lg:flex';
  return <article className="mx-auto max-w-3xl space-y-3">
    <ProjectHero slim back={{ onClick: onBack, label: 'Retour au carnet' }} photo={defaultProjectPhoto('renovation')} title={entry.place ?? lot?.title ?? 'Carnet de chantier'} titleId="carnet-title" as="h1"><span translate="no">{entry.place && lot ? `${lot.title} · ` : ''}{projectTitle}</span></ProjectHero>
    <div className={cn(panel, 'overflow-hidden')}>
      {entry.photos.length > 0 && <div className="relative">
        <div ref={strip} tabIndex={0} role="group" aria-label="Photos" onScroll={event => setShown(Math.round(Math.abs(event.currentTarget.scrollLeft) / event.currentTarget.clientWidth))} className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {entry.photos.map((photo, index) => <a key={photo.documentId} href={photo.url ?? undefined} target="_blank" rel="noreferrer" aria-label={`Ouvrir la photo ${index + 1} en grand`} className="block h-[262px] w-full shrink-0 snap-start lg:h-[340px]"><SitePhoto photo={photo} alt={`Photo ${index + 1}`} /></a>)}</div>
        {entry.photos.length > 1 && <><button type="button" aria-label="Photo précédente" disabled={shown === 0} onClick={() => move(-1)} className={cn(arrow, 'left-3')}><ChevronLeft size={22} aria-hidden="true" /></button><button type="button" aria-label="Photo suivante" disabled={shown >= entry.photos.length - 1} onClick={() => move(1)} className={cn(arrow, 'right-3')}><ChevronRight size={22} aria-hidden="true" /></button>
          <span className="absolute bottom-2.5 right-2.5 rounded-pill bg-ink/80 px-2.5 py-0.5 text-[13px] font-bold text-white" dir="ltr">{shown + 1} / {entry.photos.length}</span></>}
      </div>}
      <div className="px-3.5 pb-[15px] pt-[13px] lg:px-5">
        <h2 className="whitespace-pre-wrap break-words text-lg font-bold leading-snug text-ink" translate="no">{entry.note}</h2>
        <p className="mt-0.5 text-sm text-ink/70">{lot && <><span translate="no">{lot.contractorName}</span> · </>}<span>{when(entry.createdAt)}</span></p>
        <div className="mt-2 flex flex-wrap gap-1.5"><EntryBadges entry={entry} role={role} /></div>
        {entry.percent !== null && <div className="mt-3 space-y-1 border-t border-deck-line pt-3 text-[15px]"><p className="flex items-center justify-between gap-3"><span>Avancement officiel</span><b dir="ltr" className="tabular-nums">{lot?.percent ?? entry.officialPercent} %</b></p><p className="flex items-center justify-between gap-3 text-sm text-ink/70"><span>Déclaré · {entry.agreementStatus === 'confirmed' ? 'confirmé' : entry.agreementStatus === 'contested' ? 'contesté' : entry.agreementStatus === 'evidence_requested' ? 'justificatifs demandés' : 'en attente'}</span><span dir="ltr" className="tabular-nums">{entry.previousPercent !== null && entry.previousPercent !== entry.percent && <span>{entry.previousPercent} % → </span>}<b>{entry.percent} %</b></span></p></div>}
      </div>
    </div>
    {thread.map(item => <section key={item.id} data-testid="carnet-thread" className={cn(panel, 'space-y-2 px-3.5 py-3')}>
      <p className="flex flex-wrap items-center gap-2 text-sm"><Badge vivid tone={item.outcome === 'disputed' ? 'red' : item.outcome === 'question' ? 'waiting' : 'success'}>{titles[item.outcome]}</Badge><span className="text-ink/70">{when(item.createdAt)}</span></p>
      {item.reason && <p className="whitespace-pre-wrap break-words text-[15px] text-ink" translate="no">{item.reason}</p>}
      {item.reply && <div className="border-l-4 border-vif pl-3"><p className="text-sm text-ink/70"><span className="font-bold text-ink">Réponse de l’Artisan</span> · <span>{when(item.reply.createdAt)}</span></p><p className="whitespace-pre-wrap break-words text-[15px] text-ink" translate="no">{item.reply.body}</p></div>}
    </section>)}
    {role === 'contractor' && lot?.canWrite && thread.filter(item => !item.reply && (item.outcome === 'question' || item.outcome === 'disputed' || item.outcome === 'evidence_requested')).slice(0, 1).map(item => <Composer key={item.id} label="Votre réponse" placeholder="Écrivez au Client" button="Répondre" onSend={async text => { await replyToClient(item.id, text); await onChanged(); }} />)}
    {role === 'client' && <>
      {writing ? <Composer key={writing} label={writing === 'question' ? 'Votre question' : writing === 'evidence_requested' ? 'Justificatifs à demander' : 'Ce que vous signalez'} placeholder={writing === 'question' ? 'Ex. Quelle couleur de joint avez-vous posée ?' : writing === 'evidence_requested' ? 'Ex. Ajoutez une photo de la zone terminée' : 'Ex. Une fissure près de la porte'} button="Envoyer" onSend={text => answer(writing, text)} onCancel={() => setWriting(null)} />
        : <div className="flex flex-wrap gap-2">{entry.percent !== null && entry.isCurrentDeclaration && <MainButton type="button" disabled={busy || entry.agreementStatus === 'confirmed'} onClick={async () => { setBusy(true); setError(''); try { await answer('progress_confirmed', null); } catch (exception) { setError(isOffline(exception) ? 'Pas de réseau. Réessayez dans un instant.' : (exception as Error).message); } finally { setBusy(false); } }}><Check size={19} aria-hidden="true" />{entry.agreementStatus === 'confirmed' ? 'Avancement confirmé' : 'Confirmer l’avancement'}</MainButton>}<SideButton type="button" disabled={busy || Boolean(seenAt)} onClick={() => void markSeen()}><Check size={19} aria-hidden="true" />{seenAt ? `Vu à ${clock(seenAt)}` : 'J’ai vu'}</SideButton><SideButton type="button" onClick={() => setWriting('question')}><MessageCircle size={18} aria-hidden="true" />Question</SideButton><SideButton type="button" onClick={() => setWriting('disputed')}><Flag size={18} aria-hidden="true" />Signaler</SideButton>{entry.percent !== null && entry.isCurrentDeclaration && <SideButton type="button" onClick={() => setWriting('evidence_requested')}><MessageCircle size={18} aria-hidden="true" />Demander des justificatifs</SideButton>}</div>}
      {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
      <p className="px-0.5 text-[13.5px] leading-snug text-ink/75">« J’ai vu » informe l’Artisan. Ce n’est ni une réception des travaux, ni un paiement.</p>
    </>}
  </article>;
}
