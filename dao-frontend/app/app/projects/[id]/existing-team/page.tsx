'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { Plus } from 'lucide-react';
import GroupInvitation from './GroupInvitation';
import MixedConsultation from './MixedConsultation';
import ProjectHero from '../../../../../components/project-tabs/ProjectHero';
import { defaultProjectPhoto } from '../../../../../../dao-backend/src/project-journey/hero';
import { summarizePrivateFollowUp, type NotebookLot } from '../../../../../../dao-backend/src/project-journey/private-follow-up-summary';
import { projectApi } from '../../../../../lib/collaboration';
import { formatMillimes } from '../../../../../lib/money';
import { cn } from '../../../../../lib/utils';
import { ErrorPanel, Pill, primaryAction, secondaryAction } from '../../_components/ProjectUi';
import { controlClass, Field, FormAlert } from '../../new/_components/CreationUi';

type Note = { id:string; kind:'price_noted'|'payment_noted'|'note'; amount_millimes:number|null; note:string|null; noted_on:string|null; created_at:string };
type Lot = { id:string; title:string; trade_id:string|null; intent:string|null; status:string; notes:Note[] };
type Artisan = { id:string; name:string; email:string|null; phone:string|null; lots:Lot[] };
type Snapshot = { project_id:string; title:string; location:string|null; artisans:Artisan[] };
type Kind = Note['kind'];
const label = (n: Note) => n.kind==='price_noted'?'Prix noté':n.kind==='payment_noted'?'Versement noté':'Note personnelle';
const localDate=()=>{ const now=new Date();return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`; };
function amount(value:string) {
  const clean=value.trim().replace(',','.');
  if(!/^\d+(?:\.\d{1,3})?$/.test(clean)) throw new Error('Montant invalide.');
  const [whole,fraction='']=clean.split('.');
  const n=Number(whole)*1000+Number(fraction.padEnd(3,'0'));
  if(!Number.isSafeInteger(n)||n<0) throw new Error('Montant invalide.');
  return n;
}
function asProjection(l:Lot):NotebookLot {
  const price=l.notes.filter(n=>n.kind==='price_noted').at(-1)?.amount_millimes;
  return {lotId:l.id,price:price==null?{state:'unknown'}:{state:'noted',amount:price},
    payments:l.notes.filter(n=>n.kind==='payment_noted'&&n.amount_millimes!==null).map(n=>({id:n.id,state:'noted',amount:n.amount_millimes!}))};
}

export default function ExistingTeamNotebook() {
  const {id}=useParams<{id:string}>();
  const [data,setData]=useState<Snapshot|null>(null);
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
      const n=editor.kind==='note'?null:amount(value);
      if(editor.kind==='payment_noted'&&(!date||!n)) throw new Error('Indiquez le montant et la date du versement.');
      if(editor.kind==='note'&&!note.trim()) throw new Error('Écrivez votre note.');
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
  const summary=summarizePrivateFollowUp(active.map(asProjection));
  const priceText=summary.priceEstimated===null?'À préciser':formatMillimes(summary.priceEstimated);
  const paidText=formatMillimes(summary.paidNoted);
  const remainingText=summary.remainingEstimate===null?'—':formatMillimes(summary.remainingEstimate);
  const card='min-w-0 rounded-panel border border-deck-line bg-deck-card px-3 py-4 sm:px-5 sm:py-5';
  const money='break-words text-base font-black tracking-tight text-ink sm:text-2xl';
  return <section className="mx-auto max-w-5xl space-y-5">
    <ProjectHero slim photo={defaultProjectPhoto('construction')} title={data.title} as="h1" back={{href:'/app/projects',label:'Mes chantiers'}}>{data.location||''}</ProjectHero>
    <div className="grid grid-cols-3 gap-2 sm:gap-4">
      <div className={cn(card,'border-t-2 border-t-vif')}><p className={money}>{priceText}</p><p className="mt-1 text-xs text-ink/70">Prix noté</p></div>
      <div className={cn(card,'border-t-2 border-t-ink')}><p className={money}>{paidText}</p><p className="mt-1 text-xs text-ink/70">Payé noté</p></div>
      <div className={cn(card,'border-t-2 border-t-amber-500')}><p className={money}>{remainingText}</p><p className="mt-1 text-xs text-ink/70">Reste estimé</p>{summary.excludedLots>0&&<p className="mt-1 text-xs text-ink/65">{summary.pricedLots} lot(s) chiffré(s) sur {summary.lots}</p>}</div>
    </div>
    {message&&<p role="status" className="rounded-panel border border-teal/20 bg-teal/5 px-4 py-3 text-sm text-teal">{message}</p>}
    <GroupInvitation projectId={id} artisans={data.artisans}/>
    <MixedConsultation projectId={id}/>
    <section className="space-y-4 rounded-panel border border-deck-line bg-deck-card p-4 sm:p-6">
      <h2 className="text-xl font-bold text-ink">Prix et paiements</h2>
      {data.artisans.map(a=>{
        const lots=a.lots.filter(l=>l.status!=='withdrawn');
        if(!lots.length)return null;
        const subtotal=summarizePrivateFollowUp(lots.map(asProjection));
        return <section key={a.id} className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-1"><h3 className="break-words font-bold text-ink">{a.name}</h3>{subtotal.priceEstimated!==null&&<span className="text-sm font-bold text-ink">{formatMillimes(subtotal.priceEstimated)}</span>}</div>
          {lots.map(l=>{
            const projected=asProjection(l);
            const current=l.notes.filter(n=>n.kind==='price_noted').at(-1);
            return <article key={l.id} className="overflow-hidden rounded-xl border border-deck-line">
              <div className="flex flex-wrap items-center justify-between gap-2 border-s-4 border-vif bg-vif/10 p-3 sm:p-4"><h4 className="min-w-0 break-words font-semibold text-ink">{l.title}</h4>
                <div className="flex flex-wrap items-center gap-2">{projected.price.state==='noted'&&<><strong>{formatMillimes(projected.price.amount)}</strong><Pill tone="clay">Noté par vous</Pill></>}</div></div>
              <div className="space-y-3 p-3 sm:p-4">
                {l.notes.filter(n=>n.kind!=='price_noted'||n.id!==current?.id).map(n=><div key={n.id} className="flex flex-wrap items-start justify-between gap-2 border-b border-deck-line pb-3 last:border-0"><div className="min-w-0"><p className="font-semibold text-ink">{label(n)}</p>{n.note&&<p className="whitespace-pre-wrap break-words text-sm text-ink/70">{n.note}</p>}{n.noted_on&&<p className="text-xs text-ink/65">{new Date(n.noted_on+'T12:00:00').toLocaleDateString('fr-TN')}</p>}{n.kind==='price_noted'&&<p className="text-xs text-ink/65">Historique du prix</p>}</div><div className="text-end">{n.amount_millimes!==null&&<p className="font-semibold">{formatMillimes(n.amount_millimes)}</p>}<Pill tone="clay">Noté par vous</Pill></div></div>)}
                {editor?.lotId===l.id ? <form onSubmit={save} className="space-y-3 rounded-xl border border-deck-line bg-white p-3">
                  <h5 className="font-bold text-ink">{editor.kind==='payment_noted'?'Noter un paiement':editor.kind==='price_noted'?'Noter le prix':'Ajouter une note'}</h5>
                  {editor.kind!=='note'&&<Field id="note-amount" label="Montant (TND)"><input id="note-amount" className={controlClass()} inputMode="decimal" value={value} onChange={e=>setValue(e.target.value)}/></Field>}
                  {editor.kind==='payment_noted'&&<Field id="note-date" label="Date du versement"><input id="note-date" type="date" className={controlClass()} value={date} max={localDate()} onChange={e=>setDate(e.target.value)}/></Field>}
                  <Field id="note-text" label="Note personnelle" optional={editor.kind!=='note'}><textarea id="note-text" className={controlClass()} value={note} maxLength={4000} onChange={e=>setNote(e.target.value)}/></Field>
                  {error&&<FormAlert>{error}</FormAlert>}
                  <div className="flex flex-wrap gap-2"><button type="submit" className={primaryAction} disabled={saving}>{saving?'Enregistrement…':'Enregistrer'}</button><button type="button" className={secondaryAction} disabled={saving} onClick={()=>setEditor(null)}>Annuler</button></div>
                </form>:<div className="flex flex-wrap gap-2">
                  <button type="button" className={secondaryAction} onClick={()=>open(l.id,'payment_noted')}><Plus size={16}/>Noter un paiement</button>
                  <button type="button" className={secondaryAction} onClick={()=>open(l.id,'price_noted')}>{current?'Modifier le prix noté':'Ajouter le prix'}</button>
                  <button type="button" className={secondaryAction} onClick={()=>open(l.id,'note')}>Ajouter une note</button>
                </div>}
              </div>
            </article>;
          })}
        </section>;
      })}
      <p className="text-sm text-ink/65">« Noté par vous » : c’est votre carnet. Ce n’est pas un accord avec l’artisan.</p>
    </section>
  </section>;
}
