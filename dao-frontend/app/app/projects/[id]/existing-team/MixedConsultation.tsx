'use client';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { supabaseBrowser } from '../../../../../lib/supabase-browser';
import { formatMillimes } from '../../../../../lib/money';
import { useConfirm } from '../../../../../components/ui';
import { Pill, primaryAction, secondaryAction } from '../../_components/ProjectUi';
import { controlClass, Field, FormAlert } from '../../new/_components/CreationUi';

type State={project_status:string;version_status:string;lots:{id:string;title:string;scope:string;budget_millimes:number|null;status:string;published:boolean}[]};
function price(value:string) {
  const clean=value.trim().replace(',','.'); if(!clean)return null;
  if(!/^\d+(?:\.\d{1,3})?$/.test(clean))throw new Error('Montant invalide.');
  const [whole,fraction='']=clean.split('.');const n=Number(whole)*1000+Number(fraction.padEnd(3,'0'));
  if(!Number.isSafeInteger(n)||n<0)throw new Error('Montant invalide.');return n;
}
export default function MixedConsultation({projectId,onChanged,revision=0}:{projectId:string;onChanged?:()=>void;revision?:number}) {
  const [state,setState]=useState<State|null>(null),[trades,setTrades]=useState<{id:string;name_fr:string}[]>([]);
  const [open,setOpen]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState('');
  const [title,setTitle]=useState(''),[scope,setScope]=useState(''),[trade,setTrade]=useState(''),[budget,setBudget]=useState('');
  const op=useRef('');const [ask,dialog]=useConfirm();
  const refresh=useCallback(async()=>{
    const {data,error}=await supabaseBrowser().rpc('existing_team_v2_consultation_state',{p_project_id:projectId});
    if(error){setError('Consultation indisponible.');return;}
    setState(data);
  },[projectId]);
  useEffect(()=>{void refresh();},[refresh,revision]);
  useEffect(()=>{void supabaseBrowser().from('trades').select('id,name_fr').eq('active',true).order('name_fr').then(({data})=>setTrades(data??[]));},[]);
  async function add(e:FormEvent) {
    e.preventDefault();if(saving)return;setSaving(true);setError('');
    try{
      op.current ||= crypto.randomUUID();
      const {error}=await supabaseBrowser().rpc('add_existing_team_v2_consultation',{p_project_id:projectId,p_operation_id:op.current,p_trade_id:trade,p_title:title,p_scope:scope,p_budget_millimes:price(budget)});
      if(error)throw error;
      setOpen(false);op.current='';setTitle('');setScope('');setTrade('');setBudget('');await refresh();onChanged?.();
    }catch{setError('Impossible d’ajouter ce lot. Vérifiez le métier, le périmètre et le montant.');}
    finally{setSaving(false);}
  }
  async function submit() {
    if(!await ask({title:'Envoyer les lots en consultation ?',text:'Seuls les lots de cette section pourront être publiés après revue D.A.O. Vos artisans et leurs notes restent privés.',confirm:'Envoyer pour revue'}))return;
    setSaving(true);setError('');
    try{
      const {error}=await supabaseBrowser().rpc('submit_project_for_review',{p_project_id:projectId});if(error)throw error;await refresh();onChanged?.();
    }catch{setError('Impossible d’envoyer ces lots en revue.');}
    finally{setSaving(false);}
  }
  const draft=state?.project_status==='draft'&&state.version_status==='draft';
  return <section className="space-y-4 rounded-panel border border-deck-line bg-deck-card p-4 sm:p-6">
    {dialog}<div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-bold text-ink">Autres travaux</h2>{state&&draft&&!open&&<button type="button" className={secondaryAction} onClick={()=>{setOpen(true);op.current='';}}>Ajouter d’autres travaux</button>}</div>
    {!state&&!error&&<p role="status" className="text-sm text-ink/65">Chargement…</p>}
    {state&&!state.lots.length&&!open&&<p className="text-sm text-ink/65">Aucun autre lot sélectionné.</p>}
    {state?.lots.map(l=><article key={l.id} className="rounded-xl border border-deck-line p-3 space-y-2"><div className="flex flex-wrap justify-between gap-2"><h3 className="font-bold break-words">{l.title}</h3><Pill tone={l.published?'teal':'neutral'}>{l.published?'Publié':l.status==='withdrawn'?'Retiré':state.version_status==='approved'?'Approuvé · à publier':state.version_status==='draft'?'Consultation souhaitée':'En revue'}</Pill></div><p className="break-words whitespace-pre-wrap text-sm text-ink/70">{l.scope}</p>{l.budget_millimes!==null&&<p className="text-sm font-semibold">Budget indicatif : {formatMillimes(l.budget_millimes)}</p>}</article>)}
    {open&&<form className="rounded-xl border border-deck-line p-3 space-y-3" onSubmit={add}>
      <Field id="consultation-title" label="Nom du lot"><input id="consultation-title" className={controlClass()} value={title} onChange={e=>setTitle(e.target.value)} maxLength={200} required/></Field>
      <Field id="consultation-trade" label="Métier"><select id="consultation-trade" className={controlClass()} value={trade} onChange={e=>setTrade(e.target.value)} required><option value="">Choisir un métier</option>{trades.map(t=><option key={t.id} value={t.id}>{t.name_fr}</option>)}</select></Field>
      <Field id="consultation-scope" label="Travaux à consulter"><textarea id="consultation-scope" className={controlClass()} value={scope} onChange={e=>setScope(e.target.value)} maxLength={4000} required/></Field>
      <Field id="consultation-budget" label="Budget indicatif (TND)" optional><input id="consultation-budget" className={controlClass()} value={budget} onChange={e=>setBudget(e.target.value)} inputMode="decimal"/></Field>
      <p className="text-sm text-ink/65">Ces informations seront visibles par les candidats après publication.</p>
      <div className="flex flex-wrap gap-2"><button className={primaryAction} type="submit" disabled={saving}>Choisir ce lot pour consultation</button><button type="button" className={secondaryAction} disabled={saving} onClick={()=>setOpen(false)}>Annuler</button></div>
    </form>}
    {draft&&state?.lots.some(l=>l.status==='open')&&!open&&<button className={primaryAction} disabled={saving} onClick={()=>void submit()}>Envoyer pour revue</button>}
    {state&&state.version_status==='rejected'&&<p className="text-sm text-ink/70">La revue demande une correction. Ouvrez le dossier avant de renvoyer en consultation.</p>}
    {error&&<FormAlert>{error}</FormAlert>}
  </section>;
}
