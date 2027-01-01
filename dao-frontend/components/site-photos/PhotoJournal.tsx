'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, Camera, Check, RefreshCw, Smartphone, WifiOff } from 'lucide-react';
import ProjectHero from '../project-tabs/ProjectHero';
import { defaultProjectPhoto } from '../../../dao-backend/src/project-journey/hero';
import { cn } from '../../lib/utils';
import { flushEntries, forgetEntry, isOffline, JournalError, journalAccount, keepEntry, keepJournal, keptJournal, onJournalChanged, pendingEntries, readJournal, type JournalEntry, type PendingEntry, type PhotoJournal as Journal } from '../../lib/site-photos';
import { isDemo } from '../../lib/phone';
import { expiredSessionLoginUrl } from '../../lib/session-return';
import AddPhotos, { type NewPhotos } from './AddPhotos';
import EntryDetail from './EntryDetail';
import { BlobPhoto, EntryBadges, EntryList, LotCard, MainButton, panel, PendingBadge, SideButton, SitePhoto, type Shown } from './parts';

/** Carnet de chantier (#926) : le même écran pour l'Artisan titulaire, qui ajoute, et pour le Client, qui regarde et répond. */
export default function PhotoJournal({ projectId }: { projectId: string }) {
  const router = useRouter(); const selected = useSearchParams().get('photo');
  const [journal, setJournal] = useState<Journal | null>(null); const [focused, setFocused] = useState<JournalEntry | null>(null);
  const [userId, setUserId] = useState<string | null>(null); const [pending, setPending] = useState<PendingEntry[]>([]);
  const [lot, setLot] = useState<string | null>(null); const [files, setFiles] = useState<File[] | null>(null);
  const [offline, setOffline] = useState(false); const [stale, setStale] = useState(false);
  const [error, setError] = useState(''); const [sent, setSent] = useState(''); const [more, setMore] = useState(false);
  const camera = useRef<HTMLInputElement>(null);
  const base = `/app/carnet/${projectId}`;

  const load = useCallback(async () => {
    const account = await journalAccount();
    if (!account) { router.replace(expiredSessionLoginUrl(window.location.pathname + window.location.search)); return; }
    setUserId(account); setPending(await pendingEntries(account, projectId));
    try {
      const next = await readJournal(projectId);
      setJournal(next); setStale(false); setError(''); void keepJournal(account, next);
    } catch (exception) {
      const kept = exception instanceof JournalError && exception.status < 500 && exception.status !== 401 ? null : await keptJournal(account, projectId);
      if (kept) { setJournal(value => value ?? kept); setStale(true); } else setError(isOffline(exception) ? 'Pas de réseau. Ouvrez ce carnet une première fois avec du réseau.' : (exception as Error).message);
    }
  }, [projectId, router]);
  const focus = useCallback(async () => {
    if (!selected) { setFocused(null); return; }
    try { setFocused((await readJournal(projectId, { event: selected })).entries[0] ?? null); } catch { /* l'entrée déjà lue reste affichée */ }
  }, [projectId, selected]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void focus(); window.scrollTo(0, 0); }, [focus]);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine); update();
    const online = () => { update(); void load(); };
    window.addEventListener('online', online); window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', online); window.removeEventListener('offline', update); };
  }, [load]);
  useEffect(() => onJournalChanged(async done => {
    if (userId) setPending(await pendingEntries(userId, projectId));
    if (done?.projectId === projectId) { setSent(done.photos.length > 1 ? `${done.photos.length} photos envoyées. Le Client est prévenu.` : 'Photo envoyée. Le Client est prévenu.'); await load(); }
  }), [load, projectId, userId]);

  async function send(entry: NewPhotos) {
    const { photos, ...rest } = entry;
    await keepEntry({ ...rest, key: `envoi-${crypto.randomUUID()}`, userId: userId!, projectId, createdAt: new Date().toISOString(), photos: photos.map(blob => ({ key: `photo-${crypto.randomUUID()}`, blob })) });
    setFiles(null); setSent(''); window.scrollTo(0, 0);
    void flushEntries();
  }
  async function loadMore() {
    if (!journal?.next) return;
    setMore(true);
    try { const page = await readJournal(projectId, { before: journal.next }); setJournal(value => value && { ...value, entries: [...value.entries, ...page.entries], next: page.next }); } catch (exception) { setError((exception as Error).message); }
    setMore(false);
  }

  const heroPhoto = defaultProjectPhoto('renovation');
  if (!journal) return <section className="mx-auto max-w-7xl space-y-3"><ProjectHero slim back={{ href: '/app/projects', label: 'Mes chantiers' }} photo={heroPhoto} title="Carnet de chantier" titleId="carnet-title" as="h1" />
    {error ? <div role="alert" className={cn(panel, 'p-4')}><p className="flex items-start gap-2 font-bold text-ink"><AlertCircle size={19} aria-hidden="true" className="mt-0.5 shrink-0 text-teal" />Carnet indisponible</p><p className="mt-1 text-sm text-ink/75">{error}</p><SideButton type="button" className="mt-3" onClick={() => void load()}><RefreshCw size={17} aria-hidden="true" />Réessayer</SideButton></div>
      : <div aria-busy="true" className={cn(panel, 'space-y-3 p-4')}><span role="status" className="sr-only">Chargement du carnet de chantier…</span>{[0, 1, 2].map(item => <div key={item} className="flex gap-3"><span className="h-[88px] w-[88px] animate-pulse rounded-field bg-sand" /><span className="mt-1 h-4 flex-1 animate-pulse rounded bg-sand" /></div>)}</div>}</section>;

  const writable = journal.lots.filter(item => item.canWrite); const artisan = journal.role === 'contractor';
  const lots = artisan ? writable : journal.lots;
  const back = artisan ? { href: `/app/native-execution/${projectId}?section=journal`, label: 'Suivi du chantier' } : { href: `/app/projects/${projectId}?tab=preuves`, label: 'Preuves' };
  if (files && writable.length) return <AddPhotos files={files} lots={writable} entries={journal.entries} lotId={lot ?? writable[0].awardItemId} projectTitle={journal.projectTitle} onBack={() => setFiles(null)} onSend={send} />;
  const entry = selected ? (focused?.id === selected ? focused : journal.entries.find(item => item.id === selected)) : undefined;
  if (entry) return <EntryDetail key={entry.id} entry={entry} lot={journal.lots.find(item => item.awardItemId === entry.awardItemId)} role={journal.role} projectTitle={journal.projectTitle} onBack={() => router.replace(base, { scroll: false })} onChanged={async () => { await Promise.all([focus(), load()]); }} />;

  const waiting = pending.filter(item => !item.error);
  const rows: Shown[] = [
    ...pending.filter(item => !lot || item.awardItemId === lot).reverse().map(item => ({ key: item.key, at: item.createdAt, note: item.note, place: item.place, photo: item.photos[0] && <BlobPhoto blob={item.photos[0].blob} alt={`Photo : ${item.note}`} />, more: item.photos.length - 1, badges: <PendingBadge entry={item} offline={offline} />,
      actions: item.error ? <div className="mt-1.5"><p className="text-sm text-red-700">{item.error}</p><div className="mt-1.5 flex flex-wrap gap-2"><SideButton type="button" className="min-h-11 text-sm" onClick={async () => { await keepEntry({ ...item, error: undefined }); void flushEntries(); }}>Réessayer</SideButton><SideButton type="button" className="min-h-11 text-sm" onClick={() => void forgetEntry(item.key)}>Supprimer</SideButton></div></div> : undefined })),
    ...journal.entries.filter(item => !lot || item.awardItemId === lot).map(item => ({ key: item.id, at: item.createdAt, note: item.note, place: item.place, photo: <SitePhoto photo={item.photos[0]} alt={`Photo : ${item.note}`} />, more: item.photos.length - 1, badges: <EntryBadges entry={item} role={journal.role} />, href: `${base}?photo=${item.id}` })),
  ];
  const contractors = [...new Set(journal.lots.map(item => item.contractorName))];
  const take = <><Camera size={23} aria-hidden="true" />Prendre une photo</>;
  return <section className="mx-auto max-w-7xl space-y-2.5 pb-16 lg:space-y-4 lg:pb-0">
    <ProjectHero slim back={back} photo={heroPhoto} title="Carnet de chantier" titleId="carnet-title" as="h1" aside={artisan && writable.length > 0 ? <MainButton type="button" className="hidden lg:inline-flex" onClick={() => camera.current?.click()}><Camera size={20} aria-hidden="true" />Ajouter des photos</MainButton> : undefined}><span translate="no">{journal.projectTitle}{contractors.length === 1 && ` · ${contractors[0]}`}</span></ProjectHero>
    {sent && !waiting.length && <p role="status" className="flex items-center gap-2.5 rounded-panel bg-[#1f7a4d] px-3.5 py-3 text-[15px] font-semibold text-white"><Check size={21} aria-hidden="true" className="shrink-0" />{sent}</p>}
    {offline ? <div role="status" className="flex gap-3 rounded-panel border border-[#ecd48a] bg-[#FFF0C9] px-3.5 py-3 text-[#4f3b00]"><WifiOff size={22} aria-hidden="true" className="shrink-0" /><div>
      <p className="text-[15.5px] font-bold">{waiting.length ? 'Pas de réseau, rien n’est perdu' : 'Pas de réseau'}</p>
      <p className="mt-0.5 text-sm">{waiting.length > 1 ? `${waiting.length} envois gardés sur ce téléphone. Ils partiront dès que vous rouvrirez D.A.O. avec du réseau.` : waiting.length ? 'Votre envoi est gardé sur ce téléphone. Il partira dès que vous rouvrirez D.A.O. avec du réseau.' : artisan ? 'Vous pouvez prendre des photos : elles partiront avec le réseau.' : 'Vous voyez le carnet de votre dernière visite.'}</p></div></div>
      : stale && <div role="status" className="flex items-center justify-between gap-3 rounded-panel border border-[#ecd48a] bg-[#FFF0C9] px-3.5 py-2.5 text-sm text-[#4f3b00]"><span>Le serveur ne répond pas : vous voyez le carnet de votre dernière visite.</span><button type="button" className="min-h-11 shrink-0 font-bold underline" onClick={() => void load()}>Réessayer</button></div>}
    {lots.length > 0 && <div className={lots.length > 1 ? 'flex snap-x gap-2.5 overflow-x-auto [scrollbar-width:none] lg:grid lg:grid-cols-3 [&::-webkit-scrollbar]:hidden' : ''}>{lots.map(item => <LotCard key={item.awardItemId} lot={item} {...(lots.length > 1 ? { selected: lot === item.awardItemId, onSelect: () => setLot(value => value === item.awardItemId ? null : item.awardItemId) } : {})} />)}</div>}
    {rows.length ? <div onClick={event => { const link = (event.target as HTMLElement).closest<HTMLAnchorElement>('a[data-entry]'); if (link && !event.metaKey && !event.ctrlKey) { event.preventDefault(); router.push(link.getAttribute('href')!, { scroll: false }); } }}><EntryList rows={rows} /></div>
      : <div className={cn(panel, 'px-5 py-9 text-center')}><Camera size={28} aria-hidden="true" className="mx-auto text-ink/45" /><p className="mt-2 font-bold text-ink">Aucune photo pour le moment</p><p className="mx-auto mt-1 max-w-sm text-sm text-ink/70">{artisan ? 'Prenez une photo, envoyez : le Client est prévenu.' : 'Vous serez prévenu dès que l’Artisan ajoute une photo.'}</p></div>}
    {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
    {journal.next && <SideButton type="button" disabled={more} onClick={() => void loadMore()}>{more ? 'Chargement…' : 'Voir plus ancien'}</SideButton>}
    {!isDemo() && <Link href="/app/telephone" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-teal lg:hidden"><Smartphone size={17} aria-hidden="true" />Icône et alertes sur ce téléphone</Link>}
    {artisan && writable.length > 0 && <>
      <input ref={camera} type="file" accept="image/*" hidden data-testid="carnet-camera" {...(typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches ? { capture: 'environment' as const } : { multiple: true })} onChange={event => { const list = [...event.target.files ?? []]; event.target.value = ''; if (list.length) setFiles(list); }} />
      <MainButton type="button" onClick={() => camera.current?.click()} className="fixed bottom-[calc(72px+env(safe-area-inset-bottom))] right-3.5 z-30 min-h-[54px] rounded-tile shadow-[0_8px_22px_rgba(16,27,26,.28)] lg:hidden">{take}</MainButton>
    </>}
  </section>;
}
