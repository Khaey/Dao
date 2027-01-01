'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { supabaseBrowser } from '../../../../../lib/supabase-browser';
import { contractState, type WorkContract } from '../../../../../lib/work-contract';
import { Pill, secondaryAction } from '../../_components/ProjectUi';

type Request = { id:string; status:string; contractor_member_id:string|null };
type Award = { request_id:string; award_id:string };
type Today = { request_id:string; percent:number; status:string; progress_at:string|null };
type Review = { request_id:string; kind:string; decision:string|null; superseded:boolean };
type Row = { id:string; title:string; participation:boolean; award:string|null; contract:string; progress:number|null; agreement:string };
export default function LotLifecycle({projectId,revision=0}:{projectId:string;revision?:number}) {
 const [rows,setRows]=useState<Row[]|null>(null),[failed,setFailed]=useState(false);
 const load=useCallback(async()=>{
  const db=supabaseBrowser();
  const [requests,versions,awards,reviews,today]=await Promise.all([
   db.from('project_requests').select('id,status,contractor_member_id').eq('project_id',projectId),
   db.from('project_request_versions').select('request_id,title,version_no').eq('project_id',projectId).order('version_no',{ascending:false}),
   db.from('award_items').select('request_id,award_id').eq('project_id',projectId).eq('active',true),
   db.rpc('existing_team_v2_reviews',{p_project_id:projectId}),
   db.rpc('project_today_v1',{p_project_id:projectId})
  ]);
  if(requests.error||versions.error||awards.error||reviews.error){setFailed(true);return;}
  const titles=new Map<string,string>();
  for(const v of versions.data??[])if(!titles.has(v.request_id))titles.set(v.request_id,v.title);
  const items=(awards.data??[]) as Award[];
  const contracts=new Map<string,string>();
  await Promise.all([...new Set(items.map(a=>a.award_id))].map(async id=>{
   const r=await db.rpc('work_contracts_v1',{p_award_id:id});
   if(!r.error)contracts.set(id,(r.data?.contract as WorkContract|null)?.state??'none');
  }));
  const progress=(today.data?.lots??[]) as Today[];
  const shared=(reviews.data?.reviews??[]) as Review[];
  setRows((requests.data as Request[]).filter(r=>r.status!=='withdrawn').map(r=>{
   const award=items.find(a=>a.request_id===r.id)?.award_id??null;
   const current=shared.filter(v=>v.request_id===r.id&&!v.superseded&&['scope_noted','price_noted'].includes(v.kind));
   const agreement=current.some(v=>v.decision==='contested')?'Contesté':current.length===2&&current.every(v=>v.decision==='confirmed')?'Périmètre et prix confirmés':current.some(v=>v.decision==='confirmed')?'Partiellement confirmé':current.length?'En attente de réponse':'À confirmer';
   return {id:r.id,title:titles.get(r.id)??'Lot',participation:!!r.contractor_member_id,award,
    contract:award?(contracts.get(award)??'unavailable'):'none',progress:progress.find(p=>p.request_id===r.id&&p.progress_at!==null)?.percent??null,agreement};
  }));setFailed(false);
 },[projectId]);
 useEffect(()=>{void load();},[load,revision]);
 return <section className="space-y-3 rounded-panel border border-deck-line bg-deck-card p-4 sm:p-6">
  <h2 className="text-xl font-bold text-ink">État par lot</h2>
  {failed&&<p role="alert">États indisponibles. <button className={secondaryAction} onClick={()=>void load()}>Actualiser</button></p>}
  {rows?.map(r=><article key={r.id} className="space-y-2 rounded-xl border border-deck-line p-3">
   <h3 className="font-bold text-ink">{r.title}</h3>
   <div className="flex flex-wrap gap-2">
    <Pill tone={r.participation?'teal':'neutral'}>{r.participation?'Participation acceptée':'Participation à confirmer'}</Pill>
    <Pill tone="neutral">Accord · {r.agreement}</Pill>
    <Pill tone={r.award?'teal':'neutral'}>{r.award?'Attribué':'Non attribué'}</Pill>
    <Pill tone="neutral">Contrat · {r.contract==='unavailable'?'Indisponible':contractState[r.contract as keyof typeof contractState]?.label??'À préciser'}</Pill>
    <Pill tone="neutral">Avancement · {r.progress===null?'Non déclaré':r.progress+' %'}</Pill>
   </div>
   {r.award&&<div className="flex flex-wrap gap-2">
    <Link className={secondaryAction} href={'/app/awards/'+r.award+'/contrat'}>Contrat et avenants</Link>
    <Link className={secondaryAction} href={'/app/native-execution/'+projectId+'?section=versements'}>Paiements</Link>
    <Link className={secondaryAction} href={'/app/native-execution/'+projectId+'?section=reception'}>Réception</Link>
   </div>}
  </article>)}
  <p className="text-xs text-ink/65">Une participation acceptée ne confirme aucun prix et ne signe aucun contrat.</p>
 </section>;
}
