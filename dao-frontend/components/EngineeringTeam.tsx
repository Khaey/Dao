'use client';

import { primaryAction } from './ui/primary-action';
import { FormEvent, useEffect, useState } from 'react';
import { supabaseBrowser } from '../lib/supabase-browser';
import { useOpenServices } from '../lib/open-services';
import { Card, SectionHeading } from './ui';
import EngineeringStudies from './EngineeringStudies';
import EngineeringExpertMissions from './EngineeringExpertMissions';
import EngineeringChecklists from './EngineeringChecklists';

type Candidate={user_id:string;name:string;specialties:string[]};
type Mandate={id:string;professional_id:string;responsibility:string;request_id:string|null;
  capabilities:string[];status:string;ends_at:string|null;mandate_kind:string;missions?:string[]};
const options:Record<string,string>={
  view_technical_scope:'Consulter le périmètre technique',view_shared_plans:'Consulter les plans partagés',
  submit_study:'Déposer une étude',propose_technical_change:'Proposer une modification',
  answer_technical_question:'Répondre à une question technique',propose_schedule:'Proposer un planning',
  inspect:'Effectuer une inspection',submit_observation:'Déposer un constat',
  view_shared_evidence:'Consulter les preuves partagées',prepare_report:'Préparer un rapport',
  prepare_client_decision:'Préparer une décision pour le Client',
};
const localCapabilities=new Set(['view_technical_scope','view_shared_evidence','submit_observation',
  'answer_technical_question','prepare_client_decision']);

export default function EngineeringTeam({projectId,canManage,lots}:{projectId:string;canManage:boolean;lots:{id:string;title:string}[]}) {
  const [candidates,setCandidates]=useState<Candidate[]>([]);
  const [mandates,setMandates]=useState<Mandate[]>([]);
  const [candidate,setCandidate]=useState('');
  const [kind,setKind]=useState<'technical'|'coordinator'|'local_representative'>('technical');
  const [recipientEmail,setRecipientEmail]=useState('');
  const [responsibility,setResponsibility]=useState('');
  const [requestId,setRequestId]=useState('');
  const [capabilities,setCapabilities]=useState<string[]>([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const open=useOpenServices().engineering;
  async function load() {
    const db=supabaseBrowser();
    const [directory,assigned]=await Promise.all([
      canManage?db.rpc('engineering_professional_directory'):Promise.resolve({data:[],error:null}),
      db.from('engineering_mandates').select('id,professional_id,responsibility,request_id,capabilities,status,ends_at,mandate_kind,missions').eq('project_id',projectId).order('created_at',{ascending:false}),
    ]);
    if(directory.error || assigned.error)setError('Impossible de charger les missions techniques.');
    else {setCandidates((directory.data??[]) as Candidate[]);setMandates((assigned.data??[]) as Mandate[]);setError('');}
  }
  useEffect(()=>{void load();},[projectId,canManage]);
  useEffect(()=>{
    let observer: MutationObserver | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reveal=()=>{
      observer?.disconnect(); if(timer) clearTimeout(timer);
      const target=window.location.hash.slice(1);
      if(!/^engineering-(mandate|study|mission)-[0-9a-f-]{36}$/i.test(target)) return;
      const scroll=()=>{const el=document.getElementById(target); if(!el)return false;
        el.scrollIntoView({block:'start'}); observer?.disconnect(); if(timer)clearTimeout(timer); return true;};
      if(scroll())return;
      observer=new MutationObserver(()=>{scroll();});
      observer.observe(document.body,{childList:true,subtree:true});
      timer=setTimeout(()=>observer?.disconnect(),15000);
    };
    reveal(); window.addEventListener('hashchange',reveal);
    return ()=>{observer?.disconnect(); if(timer)clearTimeout(timer); window.removeEventListener('hashchange',reveal);};
  },[projectId]);
  async function propose(event:FormEvent) {
    event.preventDefault();if(!canManage || !(kind==='local_representative'?recipientEmail.trim():candidate) || !capabilities.length)return;
    setBusy(true);setError('');
    const {error:commandError}=kind==='local_representative'
      ?await supabaseBrowser().rpc('engineering_invite_local_representative',{
        p_project_id:projectId,p_email:recipientEmail.trim(),p_request_id:requestId||null,p_capabilities:capabilities,
      })
      :await supabaseBrowser().rpc('engineering_mandate_command',{
        p_action:kind==='coordinator'?'propose_coordinator':'propose',p_project_id:projectId,p_professional_id:candidate,
        p_responsibility:responsibility.trim(),p_request_id:requestId||null,p_capabilities:capabilities,
      });
    if(commandError)setError('Impossible de proposer cette mission. Vérifiez le compte, les capacités et le périmètre.');
    else {setResponsibility('');setRecipientEmail('');setCapabilities([]);await load();}
    setBusy(false);
  }
  async function revoke(id:string) {
    setBusy(true);setError('');
    const {error:commandError}=await supabaseBrowser().rpc('engineering_mandate_command',{p_action:'revoke',p_mandate_id:id});
    if(commandError)setError('Impossible de révoquer cette mission.');else await load();
    setBusy(false);
  }
  const panels=<><Card className="p-5 sm:p-6"><SectionHeading title="Équipe technique" description="Les missions techniques donnent uniquement les capacités affichées après acceptation. Elles ne confèrent aucun droit commercial." />
    {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    <ul className="mt-4 space-y-3">{mandates.filter(m=>!canManage||!m.missions?.length).map(m=><li key={m.id} id={`engineering-mandate-${m.id}`} className="rounded-xl border border-black/10 p-4"><div className="flex flex-wrap justify-between gap-2"><div><p className="font-semibold">{candidates.find(c=>c.user_id===m.professional_id)?.name??(m.mandate_kind==='local_representative'?'Représentant local':'Intervenant technique')} · {m.responsibility}</p><p className="text-sm text-black/60">{m.request_id?`Lot : ${lots.find(l=>l.id===m.request_id)?.title??'Lot du chantier'}`:'Ensemble du chantier'} · {m.status==='active'&&m.ends_at&&new Date(m.ends_at).getTime()<=Date.now()?'Expirée':m.status}</p><p className="mt-1 text-xs text-black/60">{m.capabilities.map(c=>options[c]??c).join(' · ')}</p></div>{canManage&&['proposed','active'].includes(m.status)&&<button disabled={busy} onClick={()=>void revoke(m.id)} className="rounded-lg border border-red-200 px-3 py-2 text-sm text-red-700 disabled:opacity-50">Révoquer</button>}</div></li>)}</ul>
    {canManage && open && <details className="mt-4 border-t border-deck-line pt-2"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-teal">Autre rôle : coordinateur ou représentant local</summary><form onSubmit={propose} className="mt-2 grid gap-3 sm:grid-cols-2">
      <label className="text-sm font-semibold">Type de mission<select className="mt-2 min-h-11 w-full rounded-xl border border-black/15 bg-white px-3" value={kind} onChange={event=>{setKind(event.target.value as typeof kind);setCapabilities([]);setResponsibility(event.target.value==='coordinator'?'Coordination technique externe':'');}}><option value="technical">Professionnel technique</option><option value="coordinator">Coordinateur externe</option><option value="local_representative">Représentant local du Client</option></select></label>
      {kind==='local_representative'?<label className="text-sm font-semibold">Adresse du compte existant<input className="mt-2 min-h-11 w-full rounded-xl border border-black/15 px-3" type="email" required value={recipientEmail} onChange={event=>setRecipientEmail(event.target.value)} /></label>:<label className="text-sm font-semibold">Professionnel<select className="mt-2 min-h-11 w-full rounded-xl border border-black/15 bg-white px-3" required value={candidate} onChange={event=>setCandidate(event.target.value)}><option value="">Choisir</option>{candidates.map(c=><option key={c.user_id} value={c.user_id}>{c.name} · {c.specialties.join(', ')}</option>)}</select></label>}
      <label className="text-sm font-semibold">Périmètre<select className="mt-2 min-h-11 w-full rounded-xl border border-black/15 bg-white px-3" value={requestId} onChange={event=>setRequestId(event.target.value)}><option value="">Ensemble du chantier</option>{lots.map(l=><option key={l.id} value={l.id}>{l.title}</option>)}</select></label>
      {kind!=='local_representative'&&<label className="text-sm font-semibold sm:col-span-2">Responsabilité<input className="mt-2 min-h-11 w-full rounded-xl border border-black/15 px-3" maxLength={160} required value={responsibility} onChange={event=>setResponsibility(event.target.value)} /></label>}
      <fieldset className="sm:col-span-2"><legend className="mb-2 text-sm font-semibold">Capacités accordées</legend><div className="grid gap-2 sm:grid-cols-2">{Object.entries(options).filter(([key])=>kind!=='local_representative'||localCapabilities.has(key)).map(([key,title])=><label key={key} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={capabilities.includes(key)} onChange={event=>setCapabilities(current=>event.target.checked?[...current,key]:current.filter(value=>value!==key))} />{title}</label>)}</div></fieldset>
      <button disabled={busy||!(kind==='local_representative'?recipientEmail.trim():candidate)||!capabilities.length} className={`min-h-11 rounded-xl px-4 font-semibold disabled:opacity-50 sm:col-span-2 ${primaryAction}`}>Envoyer la proposition</button>
    </form></details>}
  </Card><EngineeringStudies projectId={projectId} canManage={canManage} mandates={mandates} lots={lots} /><EngineeringExpertMissions projectId={projectId} canManage={canManage} mandates={mandates} lots={lots} /><EngineeringChecklists projectId={projectId} canManage={canManage} /></>;
  // Aucune mission sur ce chantier : ces panneaux restent repliés, « Qui contrôle les travaux ? » suffit.
  return canManage&&!mandates.length&&!error?<details className="group"><summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 border-t border-deck-line pt-2 text-sm font-semibold text-ink"><span>Études, expertises et listes de contrôle</span><span aria-hidden="true" className="text-vif transition group-open:rotate-90">›</span></summary><div className="mt-3 space-y-6">{panels}</div></details>:panels;
}
