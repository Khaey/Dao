'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { supabaseBrowser } from '../../../../lib/supabase-browser';
import { Card, SectionHeading } from '../../../../components/ui';

type Mandate={id:string;project_id:string;responsibility:string;request_id:string|null;
  capabilities:string[];status:string;ends_at:string|null;created_at:string};
type Scope={project_id:string;title:string|null;lots:{id:string;title:string;scope:string}[]};
const states:Record<string,string>={proposed:'À accepter',active:'Active',declined:'Refusée',revoked:'Révoquée',completed:'Terminée'};
const actions:Record<string,string>={view_technical_scope:'Voir le périmètre',view_shared_plans:'Voir les plans partagés',submit_study:'Déposer une étude',propose_technical_change:'Proposer une modification',answer_technical_question:'Répondre aux questions',propose_schedule:'Proposer le planning',inspect:'Inspecter',submit_observation:'Déposer un constat',view_shared_evidence:'Voir les preuves partagées',prepare_report:'Préparer un rapport',prepare_client_decision:'Préparer une décision'};
export default function MyEngineeringMandates() {
  const [rows,setRows]=useState<Mandate[]>([]);
  const [scope,setScope]=useState<Record<string,Scope>>({});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function load() {
    setScope({});
    const {data:auth}=await supabaseBrowser().auth.getUser();
    if(!auth.user){setError('Session expirée.');return;}
    const {data, error:queryError}=await supabaseBrowser().from('engineering_mandates')
      .select('id,project_id,responsibility,request_id,capabilities,status,ends_at,created_at')
      .eq('professional_id',auth.user.id).order('created_at',{ascending:false});
    if(queryError)setError('Impossible de charger vos missions.');else {setRows((data??[]) as Mandate[]);setError('');}
  }
  useEffect(()=>{void load();},[]);
  async function respond(id:string,accept:boolean) {
    setBusy(true);setError('');
    const {error:commandError}=await supabaseBrowser().rpc('engineering_mandate_command',{
      p_action:accept?'accept':'decline',p_mandate_id:id,
    });
    if(commandError)setError('Cette proposition ne peut plus être acceptée ou refusée.');else await load();
    setBusy(false);
  }
  async function showScope(id:string) {
    setBusy(true);setError('');
    const {data, error:queryError}=await supabaseBrowser().rpc('engineering_mandate_scope',{p_mandate_id:id});
    if(queryError)setError('Le périmètre technique n’est plus accessible.');
    else setScope(current=>({...current,[id]:data as Scope}));
    setBusy(false);
  }
  return <section className="mx-auto max-w-4xl space-y-5"><header><Link href="/app/profile" className="text-sm font-semibold text-teal">← Mon profil</Link><h1 className="mt-3 text-3xl font-bold">Mes missions techniques</h1><p className="mt-2 text-sm text-black/60">Acceptez les responsabilités et capacités proposées par le Client avant de contribuer au chantier.</p></header>
    {error&&<p role="alert" className="rounded-xl bg-red-50 p-4 text-red-700">{error}</p>}
    <Card><SectionHeading title="Propositions et historique" /><div className="mt-4 space-y-3">{rows.length===0?<p className="text-sm text-black/60">Aucune mission technique reçue.</p>:rows.map(row=><div key={row.id} className="rounded-xl border border-black/10 p-4"><div className="flex flex-wrap justify-between gap-2"><div><p className="font-semibold">{row.responsibility}</p><p className="text-sm text-black/60">Chantier {row.project_id.slice(0,8)} · {row.request_id?'Lot ciblé':'Ensemble du chantier'}</p><p className="mt-1 text-xs text-black/60">{row.capabilities.map(action=>actions[action]??action).join(' · ')}</p></div><span className="text-sm font-semibold text-teal">{row.status==='active'&&row.ends_at&&new Date(row.ends_at).getTime()<=Date.now()?'Expirée':states[row.status]??row.status}</span></div>{row.status==='proposed'&&<div className="mt-3 flex gap-2"><button disabled={busy} onClick={()=>void respond(row.id,true)} className="rounded-lg bg-teal px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Accepter</button><button disabled={busy} onClick={()=>void respond(row.id,false)} className="rounded-lg border px-4 py-2 text-sm disabled:opacity-50">Refuser</button></div>}{row.status==='active'&&row.capabilities.includes('view_technical_scope')&&<button disabled={busy} onClick={()=>void showScope(row.id)} className="mt-3 rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-50">Voir le périmètre technique</button>}{scope[row.id]&&<div className="mt-3 rounded-xl bg-sand p-3"><p className="font-semibold">{scope[row.id].title??'Chantier'}</p><ul className="mt-2 space-y-2">{scope[row.id].lots.map(lot=><li key={lot.id} className="text-sm"><strong>{lot.title}</strong> · {lot.scope}</li>)}</ul></div>}</div>)}</div></Card>
  </section>;
}
