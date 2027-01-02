'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { CheckCircle2, ChevronDown, Coins, Plus, Scale } from 'lucide-react';
import SummaryTile, { summaryGrid } from '../../../../../components/project-tabs/SummaryTile';
import { lotIcon } from '../../../../../components/ui/lot-icon';
import GroupInvitation from './GroupInvitation';
import MixedConsultation from './MixedConsultation';
import SharedReviews from './SharedReviews';
import LotLifecycle from './LotLifecycle';
import AddPrivateLot from './AddPrivateLot';
import InterventionHistory from './InterventionHistory';
import PrivatePhotos from './PrivatePhotos';
import { DirectOffersPanel } from '../../../../../components/private-offers/DirectOffersPanel';
import NotebookJourneyGuide from '../../../../../components/project-tabs/NotebookJourneyGuide';
import Link from 'next/link';
import { supabaseBrowser } from '../../../../../lib/supabase-browser';
import ProjectHero from '../../../../../components/project-tabs/ProjectHero';
import { defaultProjectPhoto } from '../../../../../../dao-backend/src/project-journey/hero';
import { summarizePrivateFollowUp, type NotebookLot } from '../../../../../../dao-backend/src/project-journey/private-follow-up-summary';
import { projectApi } from '../../../../../lib/collaboration';
import { formatMillimes } from '../../../../../lib/money';
import { cn } from '../../../../../lib/utils';
import { ErrorPanel, Pill, primaryAction, secondaryAction } from '../../_components/ProjectUi';
import { controlClass, Field, FormAlert } from '../../new/_components/CreationUi';

type Note = { id:string; kind:'price_noted'|'payment_noted'|'scope_noted'|'note'; amount_millimes:number|null; note:string|null; noted_on:string|null; created_at:string };
type Lot = { id:string; title:string; trade_id:string|null; intent:string|null; status:string; notes:Note[] };
type Artisan = { id:string; name:string; email:string|null; phone:string|null; lots:Lot[] };
type Snapshot = { project_id:string; title:string; location:string|null; artisans:Artisan[] };
type Kind = Note['kind'];
const lotAction = 'inline-flex min-h-11 items-center gap-1.5 rounded-field px-2 text-sm font-semibold text-teal transition hover:bg-deck-open focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal';
const label = (n: Note) => n.kind==='price_noted'?'Prix noté':n.kind==='payment_noted'?'Versement noté':n.kind==='scope_noted'?'Périmètre proposé':'Note personnelle';
const localDate=()=>{ const now=new Date();return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`; };
function amount(value:string) {
  const clean=value.trim().replace(',','.');
  if(!/^\d+(?:\.\d{1,3})?$/.test(clean)) throw new Error('Montant invalide.');
  const [whole,fraction='']=clean.split('.');
  const n=Number(whole)*1000+Number(fraction.padEnd(3,'0'));
  if(!Number.isSafeInteger(n)||n<0) throw new Error('Montant invalide.');
  return n;
}
type Review={note_id:string;decision:string|null;counterpart_amount:number|null;superseded:boolean};
function asProjection(l:Lot,reviews:Review[]=[]):NotebookLot {
  const price=l.notes.filter(n=>n.kind==='price_noted').at(-1)?.amount_millimes;
  const state=(id:string)=>reviews.find(r=>r.note_id===id&&!r.superseded);
  const priceNote=l.notes.filter(n=>n.kind==='price_noted').at(-1);
  const pr=priceNote?state(priceNote.id):undefined;
  return {lotId:l.id,price:price==null?{state:'unknown'}:pr?.decision==='contested'?{state:'contested',amount:price}: {state:pr?.decision==='confirmed'?'confirmed':'noted',amount:price},
    payments:l.notes.filter(n=>n.kind==='payment_noted'&&n.amount_millimes!==null&&!reviews.some(r=>r.note_id===n.id&&r.superseded)).map(n=>{
      const r=state(n.id);
      if(r?.decision==='contested')return {id:n.id,state:'contested' as const,amount:n.amount_millimes!,counterpartAmount:r.counterpart_amount};
      return {id:n.id,state:r?.decision==='confirmed'?'confirmed' as const:'noted' as const,amount:n.amount_millimes!};
    })};
}

export default function ExistingTeamNotebook() {
  const {id}=useParams<{id:string}>();
  const [data,setData]=useState<Snapshot|null>(null);
  const [reviews,setReviews]=useState<Review[]>([]);
  const [revision,setRevision]=useState(0);
  const [busy,setBusy]=useState(true), [loadError,setLoadError]=useState('');
  const [message,setMessage]=useState('');
  const [editor,setEditor]=useState<{lotId:string;kind:Kind}|null>(null);
  const [value,setValue]=useState(''), [note,setNote]=useState(''), [date,setDate]=useState(localDate);
  const [saving,setSaving]=useState(false), [error,setError]=useState('');
  const operation=useRef('');
  const refresh=useCallback(async()=>{
    setBusy(true);setLoadError('');
    try {
      const current=await projectApi<Snapshot|null>(`/api/projects/existing-team?project_id=${encodeURIComponent(id)}`);
      setData(current);
      const reviewResult=await supabaseBrowser().rpc('existing_team_v2_reviews',{p_project_id:id});
      if(!reviewResult.error)setReviews(reviewResult.data?.reviews??[]);
      if(!current) setLoadError('Ce carnet privé est indisponible.');
    } catch {setData(null);setLoadError('Ce carnet privé est indisponible.');}
    finally{setBusy(false);}
  },[id]);
  useEffect(()=>{void refresh();},[refresh]);
  function open(lotId:string,kind:Kind) {
    setEditor({lotId,kind});setValue('');setNote('');setDate(localDate());setError('');setMessage('');operation.current='';
  }
  async function save(e:FormEvent) {
    e.preventDefault();if(!editor||saving) return;
    setSaving(true);setError('');
    try {
      operation.current ||= crypto.randomUUID();
      const n=editor.kind==='note'||editor.kind==='scope_noted'?null:amount(value);
      if(editor.kind==='payment_noted'&&(!date||!n)) throw new Error('Indiquez le montant et la date du versement.');
      if((editor.kind==='note'||editor.kind==='scope_noted')&&!note.trim()) throw new Error('Écrivez votre note.');
      await projectApi('/api/projects/existing-team',{request_id:editor.lotId,operation_id:operation.current,kind:editor.kind,
        amount_millimes:n,note:note.trim()||null,noted_on:editor.kind==='payment_noted'?date:null});
      setEditor(null);operation.current='';setMessage('Noté par vous.');
      await refresh();
    } catch(e) {setError(e instanceof Error?e.message:'Enregistrement impossible.');}
    finally {setSaving(false);}
  }
  if(busy&&!data) return <div aria-busy="true" className="mx-auto max-w-5xl space-y-4"><span className="sr-only">Chargement…</span><div className="h-24 animate-pulse rounded-2xl bg-deck-line"/><div className="h-40 animate-pulse rounded-2xl bg-deck-line"/></div>;
  if(loadError||!data) return <div className="mx-auto max-w-3xl"><ErrorPanel title="Carnet privé indisponible" message={loadError||'Ce carnet privé est indisponible.'} backHref="/app/projects"/></div>;
  const active=data.artisans.flatMap(a=>a.lots.filter(l=>l.status!=='withdrawn'));
  const summary=summarizePrivateFollowUp(active.map(l=>asProjection(l,reviews)));
  const priceText=summary.priceEstimated===null?'À préciser':formatMillimes(summary.priceEstimated);
  const paidText=formatMillimes(summary.paidForEstimate);
  const remainingText=summary.remainingEstimate===null?'—':formatMillimes(summary.remainingEstimate);
  return <section className="mx-auto max-w-5xl space-y-5">
    <ProjectHero slim mobileHelp photo={defaultProjectPhoto('construction')} title={data.title} as="h1" back={{href:'/app/projects',label:'Mes chantiers'}}>{data.location||''}</ProjectHero>
    <NotebookJourneyGuide key={revision} projectId={id} role="client" onRefresh={()=>setRevision(v=>v+1)} />
    <div className={cn(summaryGrid,'grid-cols-3')} data-testid="private-financial-summary">
      <SummaryTile icon={<Scale size={20}/>} testId="private-price-total" value={priceText} label="Prix estimé" mobileLabel="Prix" hint={summary.excludedLots>0?`${summary.pricedLots} lot(s) chiffré(s) sur ${summary.lots}`:'Prix notés ou confirmés'}/>
      <SummaryTile icon={<CheckCircle2 size={20}/>} testId="private-paid-total" value={paidText} label="Payé noté et confirmé" mobileLabel="Payé" hint={`${formatMillimes(summary.paidConfirmed)} confirmé · ${formatMillimes(summary.paidNoted)} noté`}/>
      <SummaryTile icon={<Coins size={20}/>} testId="private-remaining-total" value={remainingText} label="Reste estimé" mobileLabel="Reste" hint="D’après les notes et confirmations"/>
    </div>
    {summary.excludedLots>0&&<p className="text-sm text-ink/70 min-[701px]:hidden">{summary.pricedLots} lot(s) chiffré(s) sur {summary.lots}</p>}
    {message&&<p role="status" className="rounded-panel border border-teal/20 bg-teal/5 px-4 py-3 text-sm text-teal">{message}</p>}
    {summary.contestedPayments>0&&<p className="rounded-panel border border-amber-300 p-3 text-sm">Versements contestés exclus du reste estimé · {formatMillimes(summary.paidContested)}. Différence à résoudre · {formatMillimes(summary.differenceToResolve)}</p>}
    <AddPrivateLot projectId={id} onChanged={()=>{setRevision(v=>v+1);void refresh();}}/>
    <div id="notebook-artisans" tabIndex={-1} className="scroll-mt-24"><GroupInvitation projectId={id} artisans={data.artisans} revision={revision} onChanged={()=>setRevision(v=>v+1)}/></div>
    <div id="notebook-consultation" tabIndex={-1} className="scroll-mt-24"><MixedConsultation projectId={id} revision={revision} onChanged={()=>setRevision(v=>v+1)}/></div>
    <div id="notebook-reviews" tabIndex={-1} className="scroll-mt-24"><SharedReviews projectId={id} revision={revision} onChanged={()=>setRevision(v=>v+1)} notes={data.artisans.flatMap(a=>a.lots.flatMap(l=>l.notes.map(n=>({...n,request_id:l.id,title:l.title}))))}/></div>
    <section id="notebook-lots" tabIndex={-1} className="scroll-mt-24 space-y-4 rounded-panel border border-deck-line bg-deck-card p-4 sm:p-6">
      <h2 className="text-xl font-bold text-ink">Prix et paiements</h2>
      {data.artisans.map(a=>{
        const lots=a.lots.filter(l=>l.status!=='withdrawn');
        if(!lots.length)return null;
        const subtotal=summarizePrivateFollowUp(lots.map(l=>asProjection(l,reviews)));
        return <section key={a.id} className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-1"><h3 className="break-words font-bold text-ink">{a.name}</h3>{subtotal.priceEstimated!==null&&<span className="text-sm font-bold text-ink">{formatMillimes(subtotal.priceEstimated)}</span>}</div>
          {lots.map(l=>{
            const projected=asProjection(l,reviews);
            const current=l.notes.filter(n=>n.kind==='price_noted').at(-1);
            const [LotIcon,iconColor]=lotIcon(l.title);
            return <article key={l.id} aria-label={l.title} className="overflow-hidden rounded-field border border-deck-line">
              <div className="flex flex-wrap items-center justify-between gap-2 border-s-4 border-vif bg-deck-open px-3 py-2.5"><h4 className="flex min-w-0 items-center gap-2 break-words font-semibold text-ink"><LotIcon size={18} aria-hidden="true" className="shrink-0" style={{color:iconColor}}/>{l.title}</h4>
                <div className="flex flex-wrap items-center gap-2">{projected.price.state==='noted'&&<><strong>{formatMillimes(projected.price.amount)}</strong><Pill tone="clay">Noté par vous</Pill></>}</div></div>
              <div className="space-y-3 p-3 sm:p-4">
                {l.notes.filter(n=>n.kind!=='price_noted'||n.id!==current?.id).map(n=><div key={n.id} className="flex flex-wrap items-start justify-between gap-2 border-b border-deck-line pb-3 last:border-0"><div className="min-w-0"><p className="font-semibold text-ink">{label(n)}</p>{n.note&&<p className="whitespace-pre-wrap break-words text-sm text-ink/70">{n.note}</p>}{n.noted_on&&<p className="text-xs text-ink/65">{new Date(n.noted_on+'T12:00:00').toLocaleDateString('fr-TN')}</p>}{n.kind==='price_noted'&&<p className="text-xs text-ink/65">Historique du prix</p>}</div><div className="text-end">{n.amount_millimes!==null&&<p className="font-semibold">{formatMillimes(n.amount_millimes)}</p>}<Pill tone="clay">Noté par vous</Pill></div></div>)}
                {editor?.lotId===l.id ? <form onSubmit={save} className="space-y-3 rounded-xl border border-deck-line bg-white p-3">
                  <h5 className="font-bold text-ink">{editor.kind==='payment_noted'?'Noter un paiement':editor.kind==='price_noted'?'Noter le prix':editor.kind==='scope_noted'?'Proposer un périmètre':'Ajouter une note'}</h5>
                  {editor.kind!=='note'&&editor.kind!=='scope_noted'&&<Field id="note-amount" label="Montant (TND)"><input id="note-amount" className={controlClass()} inputMode="decimal" value={value} onChange={e=>setValue(e.target.value)}/></Field>}
                  {editor.kind==='payment_noted'&&<Field id="note-date" label="Date du versement"><input id="note-date" type="date" className={controlClass()} value={date} max={localDate()} onChange={e=>setDate(e.target.value)}/></Field>}
                  <Field id="note-text" label={editor.kind==='scope_noted'?'Périmètre proposé':'Note personnelle'} optional={editor.kind!=='note'&&editor.kind!=='scope_noted'}><textarea id="note-text" className={controlClass()} value={note} maxLength={4000} onChange={e=>setNote(e.target.value)}/></Field>
                  {error&&<FormAlert>{error}</FormAlert>}
                  <div className="flex flex-wrap gap-2"><button type="submit" className={primaryAction} disabled={saving}>{saving?'Enregistrement…':'Enregistrer'}</button><button type="button" className={secondaryAction} disabled={saving} onClick={()=>setEditor(null)}>Annuler</button></div>
                </form>:<div className="space-y-1">
                  <div className="flex flex-wrap items-start justify-between gap-x-2">
                    <button type="button" className={lotAction} onClick={()=>open(l.id,'payment_noted')}><Plus size={16} aria-hidden="true" className="text-vif"/>Noter un paiement</button>
                    <details className="group min-w-0">
                      <summary className={cn(lotAction,'cursor-pointer list-none [&::-webkit-details-marker]:hidden')} aria-label={`Autres actions pour ${l.title}`}>Autres actions <ChevronDown size={16} aria-hidden="true" className="transition group-open:rotate-180"/></summary>
                      <div className="flex flex-col items-start border-s border-deck-line ps-2">
                        <button type="button" className={lotAction} onClick={()=>open(l.id,'price_noted')}>{current?'Modifier le prix noté':'Ajouter le prix'}</button>
                        <button type="button" className={lotAction} onClick={()=>open(l.id,'scope_noted')}>Proposer un périmètre</button>
                        <button type="button" className={lotAction} onClick={()=>open(l.id,'note')}>Ajouter une note</button>
                        <PrivatePhotos projectId={id} requestId={l.id}/>
                      </div>
                    </details>
                  </div>
                </div>}
              </div>
            </article>;
          })}
        </section>;
      })}
      <p className="text-sm text-ink/65">« Noté par vous » : c’est votre carnet. Ce n’est pas un accord avec l’artisan.</p>
    </section>
    <div id="notebook-offers" tabIndex={-1} className="scroll-mt-24"><DirectOffersPanel projectId={id} revision={revision} onChanged={()=>{setRevision(v=>v+1);void refresh();}}/></div>
    <InterventionHistory projectId={id} titles={Object.fromEntries(data.artisans.flatMap(a=>a.lots.map(l=>[l.id,l.title])))}/>
    <div id="notebook-followup" tabIndex={-1} className="scroll-mt-24"><LotLifecycle projectId={id} revision={revision}/></div>
    <nav className="flex flex-wrap gap-2" aria-label="Suivi du chantier">
      <Link className={secondaryAction} href={`/app/native-execution/${id}`}>Lots et avancement</Link>
      <Link className={secondaryAction} href={`/app/native-execution/${id}?section=versements`}>Paiements</Link>
      <Link className={secondaryAction} href={`/app/native-execution/${id}?section=conditions`}>Contrats et conditions</Link>
      <Link className={secondaryAction} href={`/app/native-execution/${id}?section=reception`}>Réception par lot</Link>
      <Link className={secondaryAction} href={`/app/projects/${id}/ouvrages?retour=carnet`}>Ouvrages et quantités</Link>
    </nav>
  </section>;
}
