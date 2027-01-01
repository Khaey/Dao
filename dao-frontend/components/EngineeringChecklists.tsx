'use client';

import { primaryAction } from './ui/primary-action';
import { FormEvent, useEffect, useState } from 'react';
import { supabaseBrowser } from '../lib/supabase-browser';
import { Card, SectionHeading } from './ui';

type Template={id:string;project_id:string|null;family:string;title:string;version:number};
type Point={id:string;template_id:string;description:string;reference_source:string|null;
  observation_method:string;expected_evidence:string|null};
const families:Record<string,string>={structure:'Gros œuvre',masonry:'Maçonnerie',waterproofing:'Étanchéité',
  electricity:'Électricité',plumbing:'Plomberie',joinery:'Menuiserie',coverings:'Revêtements',finishes:'Finitions'};

export default function EngineeringChecklists({projectId,canManage}:{projectId:string;canManage:boolean}) {
  const [templates,setTemplates]=useState<Template[]>([]);
  const [points,setPoints]=useState<Point[]>([]);
  const [family,setFamily]=useState('structure');
  const [sourceId,setSourceId]=useState('');
  const [title,setTitle]=useState('');
  const [description,setDescription]=useState('');
  const [reference,setReference]=useState('');
  const [method,setMethod]=useState('');
  const [evidence,setEvidence]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function load() {
    const db=supabaseBrowser();
    const {data,error:templateError}=await db.from('engineering_checklist_templates')
      .select('id,project_id,family,title,version').order('created_at',{ascending:false});
    if(templateError){setError('Listes de contrôle indisponibles.');return;}
    const visible=((data??[]) as Template[]).filter(row=>!row.project_id||row.project_id===projectId);
    setTemplates(visible);
    if(!visible.length){setPoints([]);return;}
    const {data:pointData,error:pointError}=await db.from('engineering_checklist_points')
      .select('id,template_id,description,reference_source,observation_method,expected_evidence')
      .in('template_id',visible.map(row=>row.id)).order('position');
    if(pointError)setError('Points de contrôle indisponibles.');else {setPoints((pointData??[]) as Point[]);setError('');}
  }
  useEffect(()=>{void load();},[projectId]);
  async function create(event:FormEvent) {
    event.preventDefault();setBusy(true);setError('');
    const {error:commandError}=await supabaseBrowser().rpc('engineering_checklist_create',{
      p_project_id:projectId,p_family:family,p_title:title.trim(),p_source_template_id:sourceId||null,
      p_points:[{description:description.trim(),reference_source:reference.trim()||null,
        observation_method:method.trim(),expected_evidence:evidence.trim()||null}],
      p_idempotency_key:crypto.randomUUID(),
    });
    if(commandError)setError('Impossible de créer cette version. Vérifiez la famille et les points.');
    else {setTitle('');setDescription('');setReference('');setMethod('');setEvidence('');await load();}
    setBusy(false);
  }
  const sources=templates.filter(row=>row.family===family);
  return <Card className="p-5 sm:p-6"><SectionHeading title="Listes de contrôle" description="Modèles réutilisables et versions propres au chantier. Une inspection conservera sa copie des points ; les références normatives doivent être sourcées." />
    {error&&<p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    <ul className="mt-4 grid gap-2 sm:grid-cols-2">{templates.map(row=><li key={row.id} className="rounded-xl border border-black/10 p-3"><p className="font-semibold">{row.title} · V{row.version}</p><p className="text-xs text-black/60">{families[row.family]} · {row.project_id?'Chantier':'Modèle commun'}</p><ul className="mt-2 list-inside list-disc text-sm">{points.filter(point=>point.template_id===row.id).map(point=><li key={point.id}>{point.description}{point.reference_source&&` · Source : ${point.reference_source}`}</li>)}</ul></li>)}</ul>
    {canManage&&<form onSubmit={create} className="mt-5 grid gap-3 border-t border-black/10 pt-5 sm:grid-cols-2"><h3 className="font-semibold sm:col-span-2">Nouvelle version pour ce chantier</h3><label className="text-sm font-semibold">Famille<select value={family} onChange={event=>{setFamily(event.target.value);setSourceId('');}} className="mt-2 min-h-11 w-full rounded-xl border px-3">{Object.entries(families).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><label className="text-sm font-semibold">Version de départ, facultative<select value={sourceId} onChange={event=>setSourceId(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border px-3"><option value="">Nouvelle liste</option>{sources.map(row=><option key={row.id} value={row.id}>{row.title} · V{row.version}</option>)}</select></label><label className="text-sm font-semibold sm:col-span-2">Intitulé<input required maxLength={160} value={title} onChange={event=>setTitle(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border px-3" /></label><label className="text-sm font-semibold sm:col-span-2">Point à examiner<input required maxLength={500} value={description} onChange={event=>setDescription(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border px-3" /></label><label className="text-sm font-semibold">Source technique, facultative<input maxLength={500} value={reference} onChange={event=>setReference(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border px-3" /></label><label className="text-sm font-semibold">Méthode d’observation<input required maxLength={500} value={method} onChange={event=>setMethod(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border px-3" /></label><label className="text-sm font-semibold sm:col-span-2">Preuve attendue, facultative<input maxLength={500} value={evidence} onChange={event=>setEvidence(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border px-3" /></label><button disabled={busy} className={`min-h-11 rounded-xl px-4 font-semibold disabled:opacity-50 sm:col-span-2 ${primaryAction}`}>Créer la liste</button></form>}
  </Card>;
}
