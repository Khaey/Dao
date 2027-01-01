'use client';

import { primaryAction } from './ui/primary-action';
import { useState } from 'react';
import { supabaseBrowser } from '../lib/supabase-browser';

type Activity={id:string;requestId:string;awardItemId:string;parentActivityId:string|null;
  kind:string;title:string;scope:string|null;position:number;revision:number;
  plannedStart:string|null;plannedEnd:string|null;durationDays:number|null};

export default function EngineeringSchedule({mandateId}:{mandateId:string}) {
  const [activities,setActivities]=useState<Activity[]|null>(null);
  const [start,setStart]=useState<Record<string,string>>({});
  const [end,setEnd]=useState<Record<string,string>>({});
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  async function load() {
    setBusy(true);setMessage('');
    const {data,error}=await supabaseBrowser().rpc('engineering_schedule_scope',{p_mandate_id:mandateId});
    if(error){setActivities(null);setMessage('Le planning de cette mission n’est plus accessible.');}
    else setActivities((data?.activities??[]) as Activity[]);
    setBusy(false);
  }
  async function propose(activity:Activity) {
    setBusy(true);setMessage('');
    const {error}=await supabaseBrowser().rpc('native_execution_prepare_activity_change',{
      p_award_item_id:activity.awardItemId,p_action:'update',p_activity_id:activity.id,
      p_parent_activity_id:activity.parentActivityId,p_kind:activity.kind,p_title:activity.title,
      p_scope:activity.scope,p_position:activity.position,
      p_planned_start:start[activity.id]||activity.plannedStart,
      p_planned_end:end[activity.id]||activity.plannedEnd,
      p_duration_days:activity.durationDays,p_expected_revision:activity.revision,
      p_idempotency_key:crypto.randomUUID(),
    });
    setMessage(error?'Proposition refusée : vérifiez le mandat, les dates et la révision.':'Proposition transmise. Le planning ne change qu’après acceptation du Client et de l’entreprise.');
    setBusy(false);
  }
  return <div className="mt-3 rounded-xl border border-black/10 p-3">
    <button disabled={busy} onClick={()=>void load()} className="rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50">Consulter le planning du mandat</button>
    {message&&<p role="status" className="mt-2 text-sm">{message}</p>}
    {activities&&<ul className="mt-3 space-y-3">{activities.length===0&&<li className="text-sm text-black/60">Aucune activité planifiée sur ce périmètre.</li>}{activities.map(a=><li key={a.id} className="rounded-lg bg-sand p-3 text-sm">
      <p className="font-semibold">{a.title}</p><p className="text-black/60">Révision {a.revision} · {a.plannedStart??'Début non fixé'} → {a.plannedEnd??'Fin non fixée'}</p>
      <div className="mt-2 flex flex-wrap items-end gap-2"><label>Début proposé<input type="date" className="mt-1 block rounded-lg border p-2" value={start[a.id]??a.plannedStart??''} onChange={event=>setStart(current=>({...current,[a.id]:event.target.value}))} /></label><label>Fin proposée<input type="date" className="mt-1 block rounded-lg border p-2" value={end[a.id]??a.plannedEnd??''} onChange={event=>setEnd(current=>({...current,[a.id]:event.target.value}))} /></label><button disabled={busy} onClick={()=>void propose(a)} className={`rounded-lg px-3 py-2 font-semibold disabled:opacity-50 ${primaryAction}`}>Proposer ces dates</button></div>
    </li>)}</ul>}
  </div>;
}
