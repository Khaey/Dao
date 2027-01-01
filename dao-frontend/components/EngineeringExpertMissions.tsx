'use client';

import { primaryAction } from './ui/primary-action';
import { FormEvent, useEffect, useState } from 'react';
import { supabaseBrowser } from '../lib/supabase-browser';
import { Card, SectionHeading } from './ui';
import EngineeringInspections from './EngineeringInspections';

type Mandate={id:string;responsibility:string;request_id:string|null;status:string;capabilities:string[];ends_at:string|null};
type Mission={id:string;mandate_id:string;request_id:string|null;title:string;scope:string;status:string;
  points_to_examine:string[];evidence_required:string[];expected_result:string;due_at:string|null};
const types:Record<string,string>={before_start:'Avant démarrage',work_check:'Vérification d’ouvrage',progress:'Constat d’avancement',
  lot_inspection:'Inspection du lot',correction_check:'Contrôle d’une correction',technical_opinion:'Avis technique'};
const statuses:Record<string,string>={to_prepare:'À préparer',in_progress:'En cours',submitted:'Soumise',completed:'Terminée',
  conflicted:'Conflit déclaré',recused:'Expert récusé'};

export default function EngineeringExpertMissions({projectId,canManage,mandates,lots}:{projectId:string;canManage:boolean;
  mandates:Mandate[];lots:{id:string;title:string}[]}) {
  const [rows,setRows]=useState<Mission[]>([]);
  const [mandateId,setMandateId]=useState('');
  const [type,setType]=useState('lot_inspection');
  const [title,setTitle]=useState('');
  const [scope,setScope]=useState('');
  const [point,setPoint]=useState('');
  const [evidence,setEvidence]=useState('');
  const [expected,setExpected]=useState('');
  const [dueDate,setDueDate]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function load() {
    const {data,error:queryError}=await supabaseBrowser().from('engineering_expert_missions')
      .select('id,mandate_id,request_id,title,scope,status,points_to_examine,evidence_required,expected_result,due_at')
      .eq('project_id',projectId).order('created_at',{ascending:false});
    if(queryError)setError('Impossible de charger les missions d’expertise.');else {setRows((data??[]) as Mission[]);setError('');}
  }
  useEffect(()=>{void load();},[projectId]);
  const eligible=mandates.filter(m=>m.status==='active'&&m.capabilities.includes('inspect')&&
    (!m.ends_at||new Date(m.ends_at).getTime()>Date.now()));
  async function create(event:FormEvent) {
    event.preventDefault();const mandate=eligible.find(m=>m.id===mandateId);if(!mandate)return;
    setBusy(true);setError('');
    const {error:commandError}=await supabaseBrowser().rpc('engineering_expert_command',{
      p_action:'create',p_idempotency_key:crypto.randomUUID(),p_input:{mandate_id:mandateId,
        request_id:mandate.request_id,mission_type:type,title:title.trim(),scope:scope.trim(),
        points_to_examine:[point.trim()],evidence_required:evidence.trim()?[evidence.trim()]:[],
        expected_result:expected.trim(),due_at:dueDate?new Date(`${dueDate}T12:00:00`).toISOString():null},
    });
    if(commandError)setError('Mission refusée. Vérifiez le périmètre et les liens d’intérêts connus.');
    else {setTitle('');setScope('');setPoint('');setEvidence('');setExpected('');setDueDate('');await load();}
    setBusy(false);
  }
  async function complete(id:string) {
    setBusy(true);setError('');
    const {error:commandError}=await supabaseBrowser().rpc('engineering_expert_command',{
      p_action:'complete',p_idempotency_key:crypto.randomUUID(),p_input:{mission_id:id},
    });
    if(commandError)setError('La mission ne peut pas être terminée dans cet état.');else await load();
    setBusy(false);
  }
  return <Card className="p-5 sm:p-6"><SectionHeading title="Missions d’expertise" description="Un mandat d’inspection et un périmètre précis sont nécessaires. Les conflits connus bloquent la mission ; l’indépendance réelle reste à vérifier hors application." />
    {error&&<p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    <ul className="mt-4 space-y-3">{rows.map(row=><li key={row.id} id={`engineering-mission-${row.id}`} className="rounded-xl border border-black/10 p-4"><div className="flex flex-wrap justify-between gap-2"><p className="font-semibold">{row.title}</p><span className="text-sm font-semibold text-teal">{statuses[row.status]??row.status}</span></div><p className="mt-1 text-sm text-black/60">{row.scope}</p><p className="mt-1 text-xs text-black/60">Points : {row.points_to_examine.join(', ')} · Résultat attendu : {row.expected_result}{row.due_at&&` · Échéance : ${new Date(row.due_at).toLocaleDateString('fr-TN')}`}{row.request_id&&` · ${lots.find(l=>l.id===row.request_id)?.title??'Lot ciblé'}`}</p>{['in_progress','submitted','completed'].includes(row.status)&&<EngineeringInspections missionId={row.id} projectId={projectId} canEdit={false} canManage={canManage} />}{canManage&&row.status==='submitted'&&<button disabled={busy} onClick={()=>void complete(row.id)} className="mt-3 rounded-xl border px-3 py-2 text-sm disabled:opacity-50">Terminer la mission</button>}</li>)}</ul>
    {canManage&&eligible.length>0&&<form onSubmit={create} className="mt-5 grid gap-3 border-t border-black/10 pt-5 sm:grid-cols-2"><h3 className="font-semibold sm:col-span-2">Confier une expertise</h3><label className="text-sm font-semibold">Mandat<select required value={mandateId} onChange={event=>setMandateId(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border px-3"><option value="">Choisir</option>{eligible.map(m=><option key={m.id} value={m.id}>{m.responsibility}</option>)}</select></label><label className="text-sm font-semibold">Type<select value={type} onChange={event=>setType(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border px-3">{Object.entries(types).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><label className="text-sm font-semibold sm:col-span-2">Objet<input required maxLength={160} value={title} onChange={event=>setTitle(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border px-3" /></label><label className="text-sm font-semibold sm:col-span-2">Périmètre<textarea required maxLength={4000} value={scope} onChange={event=>setScope(event.target.value)} className="mt-2 min-h-20 w-full rounded-xl border p-3" /></label><label className="text-sm font-semibold">Point à examiner<input required maxLength={200} value={point} onChange={event=>setPoint(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border px-3" /></label><label className="text-sm font-semibold">Preuve attendue, facultative<input maxLength={200} value={evidence} onChange={event=>setEvidence(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border px-3" /></label><label className="text-sm font-semibold">Résultat attendu<input required maxLength={1000} value={expected} onChange={event=>setExpected(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border px-3" /></label><label className="text-sm font-semibold">Échéance facultative<input type="date" value={dueDate} onChange={event=>setDueDate(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border px-3" /></label><button disabled={busy||!mandateId} className={`min-h-11 rounded-xl px-4 font-semibold disabled:opacity-50 sm:col-span-2 ${primaryAction}`}>Créer la mission</button></form>}
  </Card>;
}
