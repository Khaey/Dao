'use client';

import { primaryAction } from './ui/primary-action';
import { FormEvent, useEffect, useState } from 'react';
import { supabaseBrowser } from '../lib/supabase-browser';
import { Card, SectionHeading } from './ui';
import EngineeringStudyFiles from './EngineeringStudyFiles';
import EngineeringStudyQuestions from './EngineeringStudyQuestions';

type Mandate={id:string;responsibility:string;request_id:string|null;status:string;capabilities:string[];ends_at:string|null};
type Study={id:string;mandate_id:string;request_id:string|null;title:string;description:string;
  status:string;due_at:string|null;expected_deliverables:string[]};
type Recipient={id:string;user_id:string;label:string};
const types:Record<string,string>={architecture:'Architecture',structure:'Structure',electricity:'Électricité',
  plumbing:'Plomberie',thermal:'Thermique',feasibility:'Faisabilité',other:'Autre étude'};
const statuses:Record<string,string>={to_prepare:'À préparer',in_progress:'En cours',submitted:'Soumise',
  changes_requested:'À corriger',technically_received:'Reçue techniquement',completed:'Terminée'};

export default function EngineeringStudies({projectId,canManage,mandates,lots}:{projectId:string;canManage:boolean;
  mandates:Mandate[];lots:{id:string;title:string}[]}) {
  const [rows,setRows]=useState<Study[]>([]);
  const [recipients,setRecipients]=useState<Recipient[]>([]);
  const [assignedLots,setAssignedLots]=useState<Record<string,string|null>>({});
  const [mandateId,setMandateId]=useState('');
  const [title,setTitle]=useState('');
  const [description,setDescription]=useState('');
  const [type,setType]=useState('architecture');
  const [deliverable,setDeliverable]=useState('');
  const [dueDate,setDueDate]=useState('');
  const [note,setNote]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function load() {
    const db=supabaseBrowser();
    const {data, error:queryError}=await db.from('engineering_studies')
      .select('id,mandate_id,request_id,title,description,status,due_at,expected_deliverables')
      .eq('project_id',projectId).order('created_at',{ascending:false});
    if(queryError)setError('Impossible de charger les études.');else {setRows((data??[]) as Study[]);setError('');}
    if(canManage){
      const {data:members}=await db.from('project_members').select('id,user_id')
        .eq('project_id',projectId).eq('participation_role','contractor').eq('status','accepted');
      const {data:lotRows}=await db.from('project_requests').select('id,contractor_member_id').eq('project_id',projectId);
      setAssignedLots(Object.fromEntries((lotRows??[]).map(lot=>[lot.id,lot.contractor_member_id])));
      const ids=(members??[]).map(member=>member.user_id);
      const {data:profiles}=ids.length?await db.from('profiles').select('user_id,display_name').in('user_id',ids):{data:[]};
      const names=new Map((profiles??[]).map(profile=>[profile.user_id,profile.display_name]));
      setRecipients((members??[]).map(member=>({id:member.id,user_id:member.user_id,
        label:names.get(member.user_id)??`Participant ${member.user_id.slice(0,8)}`})));
    }
  }
  useEffect(()=>{void load();},[projectId]);
  const eligible=mandates.filter(m=>m.status==='active'&&m.capabilities.includes('submit_study')&&
    (!m.ends_at||new Date(m.ends_at).getTime()>Date.now()));
  async function create(event:FormEvent) {
    event.preventDefault();const mandate=eligible.find(m=>m.id===mandateId);if(!mandate)return;
    setBusy(true);setError('');
    const {error:commandError}=await supabaseBrowser().rpc('engineering_study_command',{
      p_action:'create',p_idempotency_key:crypto.randomUUID(),
      p_input:{mandate_id:mandateId,request_id:mandate.request_id,study_type:type,title:title.trim(),
        description:description.trim(),expected_deliverables:[deliverable.trim()],due_at:dueDate?new Date(`${dueDate}T12:00:00`).toISOString():null},
    });
    if(commandError)setError('Impossible de créer cette étude. Vérifiez le mandat et les informations.');
    else {setTitle('');setDescription('');setDeliverable('');setDueDate('');await load();}
    setBusy(false);
  }
  async function requestChanges(id:string) {
    if(!note.trim()){setError('Précisez la correction demandée.');return;}
    setBusy(true);setError('');
    const {error:commandError}=await supabaseBrowser().rpc('engineering_study_command',{
      p_action:'request_changes',p_idempotency_key:crypto.randomUUID(),p_input:{study_id:id,note:note.trim()},
    });
    if(commandError)setError('Impossible de demander cette correction.');else {setNote('');await load();}
    setBusy(false);
  }
  async function decide(id:string,action:'receive'|'complete') {
    setBusy(true);setError('');
    const {error:commandError}=await supabaseBrowser().rpc('engineering_study_command',{
      p_action:action,p_idempotency_key:crypto.randomUUID(),p_input:{study_id:id},
    });
    if(commandError)setError(action==='receive'?'Une version contrôlée et revue après soumission est nécessaire.':'Décision impossible.');
    else await load();
    setBusy(false);
  }
  return <Card className="p-5 sm:p-6"><SectionHeading title="Études techniques" description="Les livrables attendus et les corrections sont suivis ici. La réception technique attend une version documentaire contrôlée." />
    {error&&<p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    <ul className="mt-4 space-y-3">{rows.map(row=><li key={row.id} id={`engineering-study-${row.id}`} className="rounded-xl border border-black/10 p-4"><div className="flex flex-wrap justify-between gap-2"><p className="font-semibold">{row.title}</p><span className="text-sm font-semibold text-teal">{statuses[row.status]??row.status}</span></div><p className="mt-1 text-sm text-black/60">{row.description}</p><p className="mt-1 text-xs text-black/60">Livrables : {row.expected_deliverables.join(', ')}{row.due_at&&` · Échéance : ${new Date(row.due_at).toLocaleDateString('fr-TN')}`}{row.request_id&&` · ${lots.find(l=>l.id===row.request_id)?.title??'Lot ciblé'}`}</p><EngineeringStudyFiles studyId={row.id} canUpload={false} canReview={canManage&&row.status==='submitted'} transmitRecipients={canManage&&['technically_received','completed'].includes(row.status)?recipients.filter(person=>!row.request_id||assignedLots[row.request_id]===person.id).map(person=>({id:person.user_id,label:person.label})):[]} /><EngineeringStudyQuestions studyId={row.id} />{canManage&&row.status==='submitted'&&<div className="mt-3 flex flex-wrap gap-2"><input aria-label="Correction demandée" value={note} onChange={event=>setNote(event.target.value)} className="min-h-11 flex-1 rounded-xl border border-black/15 px-3 text-sm" placeholder="Correction demandée" /><button disabled={busy} onClick={()=>void requestChanges(row.id)} className="rounded-xl border px-3 text-sm disabled:opacity-50">Demander une correction</button><button disabled={busy} onClick={()=>void decide(row.id,'receive')} className={`rounded-xl px-3 py-2 text-sm font-semibold disabled:opacity-50 ${primaryAction}`}>Réception technique</button></div>}{canManage&&row.status==='technically_received'&&<button disabled={busy} onClick={()=>void decide(row.id,'complete')} className="mt-3 rounded-xl border px-3 py-2 text-sm disabled:opacity-50">Terminer la mission</button>}</li>)}</ul>
    {canManage&&eligible.length>0&&<form onSubmit={create} className="mt-5 grid gap-3 border-t border-black/10 pt-5 sm:grid-cols-2"><h3 className="font-semibold sm:col-span-2">Confier une étude</h3><label className="text-sm font-semibold">Mandat<select required value={mandateId} onChange={event=>setMandateId(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-black/15 bg-white px-3"><option value="">Choisir</option>{eligible.map(m=><option key={m.id} value={m.id}>{m.responsibility}</option>)}</select></label><label className="text-sm font-semibold">Type<select value={type} onChange={event=>setType(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-black/15 bg-white px-3">{Object.entries(types).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><label className="text-sm font-semibold sm:col-span-2">Intitulé<input required maxLength={160} value={title} onChange={event=>setTitle(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-black/15 px-3" /></label><label className="text-sm font-semibold sm:col-span-2">Description<textarea required maxLength={4000} value={description} onChange={event=>setDescription(event.target.value)} className="mt-2 min-h-24 w-full rounded-xl border border-black/15 p-3" /></label><label className="text-sm font-semibold">Livrable attendu<input required maxLength={200} value={deliverable} onChange={event=>setDeliverable(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-black/15 px-3" /></label><label className="text-sm font-semibold">Échéance facultative<input type="date" value={dueDate} onChange={event=>setDueDate(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-black/15 px-3" /></label><button disabled={busy||!mandateId} className={`min-h-11 rounded-xl px-4 font-semibold disabled:opacity-50 sm:col-span-2 ${primaryAction}`}>Créer l’étude</button></form>}
  </Card>;
}
