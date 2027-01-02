'use client';

import { primaryAction } from './ui/primary-action';
import { useEffect, useState } from 'react';
import { supabaseBrowser } from '../lib/supabase-browser';
import { projectApi } from '../lib/collaboration';
import { signedDocumentUrl, uploadSignedProjectFile } from './documents/dossier-model';

type Point={position:number;description:string;reference_source:string|null;observation_method:string;expected_evidence:string|null};
type Visit={id:string;request_id:string|null;status:string;checklist_snapshot:Point[];visited_at:string|null;limits:string|null};
type Finding={id:string;point_position:number;result:string;observation:string|null};
type Template={id:string;project_id:string|null;title:string;version:number};
type Evidence={finding_id:string;document_id:string;name:string;status:string};
type Reserve={id:string;title:string;status:string};
const results:Record<string,string>={satisfactory_observed:'Observé satisfaisant',adverse_observation:'Observation défavorable',
  to_check:'À contrôler',not_verifiable:'Non vérifiable',not_applicable:'Non applicable'};

export default function EngineeringInspections({missionId,projectId,canEdit,canManage=false}:{missionId:string;projectId:string;canEdit:boolean;canManage?:boolean}) {
  const [visit,setVisit]=useState<Visit|null>(null);
  const [findings,setFindings]=useState<Finding[]>([]);
  const [templates,setTemplates]=useState<Template[]>([]);
  const [evidence,setEvidence]=useState<Evidence[]>([]);
  const [reserves,setReserves]=useState<Reserve[]>([]);
  const [reserveLinks,setReserveLinks]=useState<{finding_id:string;reserve_id:string}[]>([]);
  const [reserveChoice,setReserveChoice]=useState<Record<string,string>>({});
  const [templateId,setTemplateId]=useState('');
  const [selected,setSelected]=useState<Record<number,string>>({});
  const [notes,setNotes]=useState<Record<number,string>>({});
  const [limits,setLimits]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function load() {
    const db=supabaseBrowser();
    const {data,error:visitError}=await db.from('engineering_inspections')
      .select('id,request_id,status,checklist_snapshot,visited_at,limits').eq('mission_id',missionId).maybeSingle();
    if(visitError){setError('Inspection indisponible.');return;}
    const row=(data??null) as Visit|null;setVisit(row);
    if(row){const {data:found,error:findingError}=await db.from('engineering_inspection_findings')
      .select('id,point_position,result,observation').eq('inspection_id',row.id).order('point_position');
      if(findingError)setError('Constats indisponibles.');else {setFindings((found??[]) as Finding[]);setError('');}
      const {data:links}=await db.from('engineering_inspection_evidence')
        .select('finding_id,document_id').eq('inspection_id',row.id);
      const documentIds=(links??[]).map(link=>link.document_id as string);
      const {data:documents}=documentIds.length?await db.from('documents').select('id,original_name,status').in('id',documentIds):{data:[]};
      const byId=new Map((documents??[]).map(document=>[document.id,document]));
      setEvidence((links??[]).map(link=>({finding_id:link.finding_id,document_id:link.document_id,
        name:byId.get(link.document_id)?.original_name??'Fichier en contrôle',
        status:byId.get(link.document_id)?.status??'quarantined'})));
      if(canManage&&row.status==='submitted'){
        const [{data:reserveData},{data:linked}]=await Promise.all([
          db.from('site_technical_reserves').select('id,title,status').eq('project_id',projectId)
            .eq('request_id',row.request_id??''),
          db.from('engineering_inspection_reserve_links').select('finding_id,reserve_id')
            .in('finding_id',(found??[]).map(item=>item.id)),
        ]);
        setReserves((reserveData??[]) as Reserve[]);setReserveLinks((linked??[]) as {finding_id:string;reserve_id:string}[]);
      }
    }
    else if(canEdit){const {data:catalog}=await db.from('engineering_checklist_templates')
      .select('id,project_id,title,version').order('created_at',{ascending:false});
      setTemplates(((catalog??[]) as Template[]).filter(t=>!t.project_id||t.project_id===projectId));}
  }
  useEffect(()=>{void load();},[missionId,projectId,canEdit]);
  async function command(action:string,input:Record<string,unknown>) {
    setBusy(true);setError('');
    const {error:commandError}=await supabaseBrowser().rpc('engineering_inspection_command',{
      p_action:action,p_input:input,p_idempotency_key:crypto.randomUUID(),
    });
    if(commandError)setError('Action refusée. Vérifiez le mandat, les points et les preuves attendues.');
    else await load();
    setBusy(false);
  }
  async function upload(findingId:string,file:File) {
    setBusy(true);setError('');
    try {if(file.size<1||file.size>20*1024*1024||!['application/pdf','image/jpeg','image/png','image/webp'].includes(file.type))
      throw new Error('Joignez un PDF ou une image de 20 Mo maximum.');
      const prepared=await projectApi<{path:string;token:string}>('/api/documents/engineering-inspection',{
        finding_id:findingId,original_name:file.name,mime_type:file.type,size_bytes:file.size,
        idempotency_key:`inspection-${crypto.randomUUID()}`,
      });
      await uploadSignedProjectFile(prepared.path,prepared.token,file);await load();}
    catch(error){setError((error as Error).message??'Preuve refusée.');}
    finally{setBusy(false);}
  }
  async function download(id:string) {
    try {window.open(await signedDocumentUrl(id),'_blank','noopener,noreferrer');}
    catch {setError('Fichier indisponible avant contrôle.');}
  }
  async function report() {
    if(!visit)return;
    setBusy(true);setError('');
    try {const {data:session}=await supabaseBrowser().auth.getSession();
      const response=await fetch(`/api/engineering/inspections/${visit.id}/report`,{
        headers:{Authorization:`Bearer ${session.session?.access_token??''}`},cache:'no-store'});
      if(!response.ok)throw new Error('Rapport indisponible.');
      const url=URL.createObjectURL(await response.blob());
      const link=document.createElement('a');link.href=url;link.download=`dao-inspection-${visit.id}.pdf`;
      document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60_000);
    }catch(error){setError((error as Error).message??'Rapport indisponible.');}
    finally{setBusy(false);}
  }
  async function linkReserve(findingId:string) {
    const reserveId=reserveChoice[findingId];if(!reserveId)return;
    setBusy(true);setError('');
    const {error:linkError}=await supabaseBrowser().rpc('engineering_inspection_link_reserve',{
      p_finding_id:findingId,p_reserve_id:reserveId,
    });
    if(linkError)setError('Réserve incompatible avec ce lot ou ce constat.');else await load();
    setBusy(false);
  }
  return <div id={visit?`engineering-inspection-${visit.id}`:undefined} className="mt-3 rounded-xl border border-black/10 p-3"><p className="text-sm font-semibold">Visite et constats {visit?.status==='submitted'?'· rapport soumis':'· préparation'}</p>
    {error&&<p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {!visit&&canEdit&&<div className="mt-3 flex flex-wrap items-end gap-2"><label className="text-sm">Liste de contrôle<select aria-label="Liste pour la visite" value={templateId} onChange={event=>setTemplateId(event.target.value)} className="ml-2 min-h-11 rounded-lg border px-2"><option value="">Choisir</option>{templates.map(t=><option key={t.id} value={t.id}>{t.title} · V{t.version}</option>)}</select></label><button disabled={busy||!templateId} onClick={()=>void command('create',{mission_id:missionId,template_id:templateId})} className={`min-h-11 rounded-lg px-3 text-sm font-semibold disabled:opacity-50 ${primaryAction}`}>Préparer la visite</button></div>}
    {visit&&<><ol className="mt-3 space-y-3">{visit.checklist_snapshot.map(point=>{const recorded=findings.find(row=>row.point_position===point.position);return <li key={point.position} className="rounded-lg bg-sand p-3"><p className="text-sm font-semibold">{point.position}. {point.description}</p><p className="mt-1 text-xs text-black/60">{point.observation_method}{point.reference_source&&` · Source : ${point.reference_source}`}{point.expected_evidence&&` · Preuve : ${point.expected_evidence}`}</p>{recorded&&<p className="mt-2 text-sm">{results[recorded.result]}{recorded.observation&&` · ${recorded.observation}`}</p>}{recorded&&<ul className="mt-2 space-y-1">{evidence.filter(item=>item.finding_id===recorded.id).map(item=><li key={item.document_id} className="text-xs"><button disabled={!canEdit&&item.status!=='approved'} onClick={()=>void download(item.document_id)} className="font-semibold text-teal underline disabled:opacity-50">{item.name}</button> · {item.status==='approved'?'Fichier contrôlé':'En contrôle'}</li>)}</ul>}{recorded&&canEdit&&visit.status==='draft'&&<label className="mt-2 inline-flex cursor-pointer rounded-lg border px-3 py-2 text-xs font-semibold">{busy?'Envoi…':'Joindre une preuve'}<input type="file" accept=".pdf,image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} onChange={event=>{const file=event.target.files?.[0];if(file)void upload(recorded.id,file);event.currentTarget.value='';}} /></label>}{canEdit&&visit.status==='draft'&&<div className="mt-2 grid gap-2"><select aria-label={`Résultat du point ${point.position}`} value={selected[point.position]??recorded?.result??''} onChange={event=>setSelected(current=>({...current,[point.position]:event.target.value}))} className="min-h-11 rounded-lg border px-2 text-sm"><option value="">Résultat observé</option>{Object.entries(results).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select><textarea aria-label={`Observation du point ${point.position}`} value={notes[point.position]??recorded?.observation??''} onChange={event=>setNotes(current=>({...current,[point.position]:event.target.value}))} maxLength={2000} placeholder="Observation factuelle, limites et contexte" className="min-h-20 rounded-lg border p-2 text-sm" /><button disabled={busy||!(selected[point.position]??recorded?.result)} onClick={()=>void command('record_point',{inspection_id:visit.id,position:point.position,result:selected[point.position]??recorded?.result,observation:notes[point.position]??recorded?.observation??null})} className="min-h-11 rounded-lg border px-3 text-sm disabled:opacity-50">Enregistrer ce constat</button></div>}</li>;})}</ol>{canManage&&visit.status==='submitted'&&findings.filter(item=>item.result==='adverse_observation').map(item=><div key={item.id} className="mt-3 rounded-lg border p-3 text-sm"><p>Observation défavorable · point {item.point_position}</p>{reserveLinks.filter(link=>link.finding_id===item.id).map(link=><p key={link.reserve_id} className="text-xs text-teal">Réserve liée : {reserves.find(reserve=>reserve.id===link.reserve_id)?.title??link.reserve_id}</p>)}{reserves.length>0&&<div className="mt-2 flex flex-wrap gap-2"><select aria-label={`Réserve du point ${item.point_position}`} value={reserveChoice[item.id]??''} onChange={event=>setReserveChoice(current=>({...current,[item.id]:event.target.value}))} className="min-h-10 rounded-lg border px-2"><option value="">Choisir une réserve existante</option>{reserves.map(reserve=><option key={reserve.id} value={reserve.id}>{reserve.title} · {reserve.status}</option>)}</select><button disabled={busy||!reserveChoice[item.id]} onClick={()=>void linkReserve(item.id)} className="rounded-lg border px-3 disabled:opacity-50">Lier le suivi</button></div>}</div>)}{canEdit&&visit.status==='draft'&&<div className="mt-3 space-y-2"><label className="block text-sm">Limites de la visite<textarea value={limits} onChange={event=>setLimits(event.target.value)} maxLength={2000} className="mt-1 min-h-16 w-full rounded-lg border p-2" /></label><button disabled={busy||findings.length!==visit.checklist_snapshot.length} onClick={()=>void command('submit',{inspection_id:visit.id,limits:limits.trim()||null})} className={`min-h-11 rounded-lg px-4 text-sm font-semibold disabled:opacity-50 ${primaryAction}`}>Soumettre le rapport de visite</button></div>}{visit.status==='submitted'&&<div className="mt-3"><button disabled={busy} onClick={()=>void report()} className="min-h-11 rounded-lg border px-3 text-sm font-semibold disabled:opacity-50">Télécharger le rapport PDF</button><p className="mt-2 text-xs text-black/60">Constats techniques enregistrés, sans certification réglementaire ni réception juridique. {visit.limits&&`Limites : ${visit.limits}`}</p></div>}</>}
  </div>;
}
