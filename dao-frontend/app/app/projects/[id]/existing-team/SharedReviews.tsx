'use client';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { supabaseBrowser } from '../../../../../lib/supabase-browser';
import { formatMillimes } from '../../../../../lib/money';
import { useConfirm } from '../../../../../components/ui';
import { Pill, primaryAction, secondaryAction } from '../../_components/ProjectUi';

type Review={id:string;note_id:string;request_id:string;title:string;kind:string;amount:number|null;scope:string|null;date:string|null;previous_id:string|null;decision:string|null;counterpart_amount:number|null;reason:string|null;superseded:boolean};
type View={owner:boolean;reviews:Review[]};
export type ShareNote={id:string;request_id:string;title:string;kind:string;note:string|null;amount_millimes:number|null;noted_on:string|null};
function parseAmount(value:string) {
 const clean=value.trim().replace(',','.');
 if(!/^\d+(?:\.\d{1,3})?$/.test(clean))throw new Error('Montant invalide.');
 const [whole,fraction='']=clean.split('.');const n=Number(whole)*1000+Number(fraction.padEnd(3,'0'));
 if(!Number.isSafeInteger(n)||n<0)throw new Error('Montant invalide.');return n;
}
export default function SharedReviews({projectId,notes=[],onChanged,revision=0}:{projectId:string;notes?:ShareNote[];onChanged?:()=>void;revision?:number}) {
 const [view,setView]=useState<View|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [assigned,setAssigned]=useState<Set<string>>(new Set());
 const [replacement,setReplacement]=useState<Record<string,string>>({});
 const [selected,setSelected]=useState<string|null>(null),[amount,setAmount]=useState(''),[reason,setReason]=useState('');
 const [ask,dialog]=useConfirm();
 const load=useCallback(async()=>{const r=await supabaseBrowser().rpc('existing_team_v2_reviews',{p_project_id:projectId});
  if(r.error){setError('Suivi partagé indisponible.');return;}
  const next=r.data as View;setView(next);
  if(next.owner){
   const q=await supabaseBrowser().from('project_requests').select('id,contractor_member_id').eq('project_id',projectId);
   if(q.error){setError('Suivi partagé indisponible.');return;}
   setAssigned(new Set((q.data??[]).filter(r=>r.contractor_member_id).map(r=>r.id)));
  }
 },[projectId]);
 useEffect(()=>{void load();},[load,revision]);
 async function share(note:ShareNote) {
  const prior=view?.reviews.find(r=>!r.superseded&&r.kind===note.kind&&
    (note.kind==='price_noted'||note.kind==='scope_noted') && r.request_id===note.request_id)
    ??view?.reviews.find(r=>r.id===replacement[note.id]&&!r.superseded&&r.request_id===note.request_id&&r.kind===note.kind);
  // Payment entries are independent. Price revisions supersede the previous price.
  if(!await ask({title:'Partager cette proposition ?',text:'L’artisan de ce lot pourra confirmer ou contester cette proposition. Vos notes personnelles restent privées.',confirm:'Partager'}))return;
  setBusy(true);setError('');
  try{const r=await supabaseBrowser().rpc('share_existing_team_v2_note',{p_note_id:note.id,p_previous_id:prior?.id??null});
   if(r.error)throw r.error;await load();onChanged?.();
  }catch{setError('Partage impossible. Vérifiez le rattachement de l’artisan et les versions.');}
  finally{setBusy(false);}
 }
 async function answer(e:FormEvent,review:Review,decision:'confirmed'|'contested'){
  e.preventDefault();setBusy(true);setError('');
  try{const n=review.kind==='scope_noted'?null:decision==='confirmed'?review.amount:parseAmount(amount);
   if(decision==='contested'&&!reason.trim())throw new Error('Précisez le motif.');
   const r=await supabaseBrowser().rpc('answer_existing_team_v2_review',{p_review_id:review.id,p_decision:decision,p_amount:n,p_reason:decision==='contested'?reason:null});
   if(r.error)throw new Error('Réponse impossible ou version remplacée.');
   setSelected(null);await load();onChanged?.();
  }catch(e){setError(e instanceof Error?e.message:'Réponse impossible.');}finally{setBusy(false);}
 }
 if(!view)return error?<p role="alert">{error}</p>:null;
 const shared=new Set(view.reviews.map(r=>r.note_id));
 const currentNotes=notes.filter(n=>!['price_noted','scope_noted'].includes(n.kind)||!notes.slice(notes.indexOf(n)+1).some(x=>x.request_id===n.request_id&&x.kind===n.kind));
 if(!view.reviews.length&&!currentNotes.some(n=>assigned.has(n.request_id)&&['price_noted','payment_noted','scope_noted'].includes(n.kind)))return null;
 return <section className="space-y-4 rounded-panel border border-deck-line bg-deck-card p-4 sm:p-6">
  {dialog}<h2 className="text-xl font-bold text-ink">Propositions à confirmer</h2>
  {view.owner&&currentNotes.filter(n=>assigned.has(n.request_id)&&!shared.has(n.id)&&(['price_noted','payment_noted','scope_noted'].includes(n.kind))).map(n=><div key={n.id} className="space-y-2 border-b border-deck-line pb-3">
   <p><strong>{n.title}</strong> · {n.kind==='price_noted'?'Prix':n.kind==='scope_noted'?'Périmètre':'Versement'} · {n.kind==='scope_noted'?n.note:formatMillimes(n.amount_millimes??0)}</p>
   {n.kind==='payment_noted'&&<label className="block text-sm">Correction d’un versement précédent
    <select className="block w-full rounded-lg border p-2" value={replacement[n.id]??''} onChange={e=>setReplacement(v=>({...v,[n.id]:e.target.value}))}>
     <option value="">Nouveau versement</option>
     {view.reviews.filter(r=>r.request_id===n.request_id&&r.kind==='payment_noted'&&!r.superseded).map(r=><option key={r.id} value={r.id}>{formatMillimes(r.amount??0)} · {r.date}</option>)}
    </select></label>}
   <button className={secondaryAction} disabled={busy} onClick={()=>void share(n)}>Partager pour confirmation</button>
  </div>)}
  {!view.reviews.length&&<p className="text-sm text-ink/65">Aucune proposition partagée pour le moment.</p>}
  {view.reviews.map(r=><article key={r.id} className="space-y-2 rounded-xl border border-deck-line p-3">
   <h3 className="font-bold">{r.title} · {r.kind==='price_noted'?'Prix':r.kind==='scope_noted'?'Périmètre':'Versement'}</h3>
   <p>{r.kind==='scope_noted'?r.scope:formatMillimes(r.amount??0)} {r.date&&` · ${r.date}`}</p>
   <Pill tone={r.superseded?'neutral':r.decision==='confirmed'?'teal':r.decision==='contested'?'clay':'neutral'}>{r.superseded?'Version remplacée':r.decision==='confirmed'?'Confirmé par l’artisan':r.decision==='contested'?'Contesté':'En attente de l’artisan'}</Pill>
   {r.decision==='contested'&&<p className="text-sm">{r.kind==='scope_noted'?'Motif':'Montant proposé · '+formatMillimes(r.counterpart_amount??0)} · {r.reason}</p>}
   {!view.owner&&!r.superseded&&!r.decision&&<div className="flex flex-wrap gap-2">
    <button className={primaryAction} disabled={busy} onClick={()=>void answer({preventDefault(){} } as FormEvent,r,'confirmed')}>Confirmer</button>
    <button className={secondaryAction} disabled={busy} onClick={()=>{setSelected(r.id);setAmount('');setReason('');}}>Contester</button>
   </div>}
   {selected===r.id&&<form className="space-y-2" onSubmit={e=>void answer(e,r,'contested')}>
    {r.kind!=='scope_noted'&&<label className="block text-sm">Montant proposé (TND)<input className="block w-full rounded-lg border p-2" inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} required/></label>}
    <label className="block text-sm">Motif<textarea className="block w-full rounded-lg border p-2" value={reason} onChange={e=>setReason(e.target.value)} maxLength={2000} required/></label>
    <button className={primaryAction} disabled={busy}>Envoyer la contestation</button>
   </form>}
  </article>)}
  {error&&<p role="alert" className="text-red-700">{error}</p>}
  <p className="text-xs text-ink/65">Ces confirmations restent distinctes des contrats et des paiements du chantier.</p>
 </section>;
}
