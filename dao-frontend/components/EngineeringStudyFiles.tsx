'use client';

import { primaryAction } from './ui/primary-action';
import { useEffect, useState } from 'react';
import { supabaseBrowser } from '../lib/supabase-browser';
import { projectApi } from '../lib/collaboration';
import { PROJECT_FILE_ACCEPT, projectFileMime, uploadSignedProjectFile, signedDocumentUrl, dossierCommand } from './documents/dossier-model';

type Revision={id:string;family_id:string;document_id:string;revision_no:number};
type FileRow=Revision&{name:string;status:string};

export default function EngineeringStudyFiles({studyId,canUpload,canReview=false,transmitRecipients=[]}:{studyId:string;canUpload:boolean;canReview?:boolean;transmitRecipients?:{id:string;label:string}[]}) {
  const [files,setFiles]=useState<FileRow[]>([]);
  const [familyId,setFamilyId]=useState('');
  const [title,setTitle]=useState('');
  const [reviewNote,setReviewNote]=useState('');
  const [recipientId,setRecipientId]=useState('');
  const [transmitRevisionId,setTransmitRevisionId]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [demo,setDemo]=useState(false);
  const [preview,setPreview]=useState<string|null>(null);
  useEffect(()=>{setDemo(window.origin==='null');},[]);
  async function load() {
    const db=supabaseBrowser();
    const {data:links,error:linkError}=await db.from('engineering_study_deliverables')
      .select('revision_id').eq('study_id',studyId);
    if(linkError){setMessage('Impossible de charger les versions du plan.');return;}
    const ids=(links??[]).map(link=>link.revision_id as string);
    if(!ids.length){setFiles([]);return;}
    const {data:revisions,error:revisionError}=await db.from('document_revisions')
      .select('id,family_id,document_id,revision_no').in('id',ids);
    if(revisionError){setMessage('Versions indisponibles.');return;}
    const rows=(revisions??[]) as Revision[];
    const {data:documents,error:documentError}=await db.from('documents')
      .select('id,original_name,status').in('id',rows.map(row=>row.document_id));
    if(documentError){setMessage('Documents indisponibles.');return;}
    const byId=new Map((documents??[]).map(document=>[document.id,document]));
    setFiles(rows.map(row=>({ ...row,name:byId.get(row.document_id)?.original_name??'Fichier en contrôle',
      status:byId.get(row.document_id)?.status??'quarantined' }))
      .sort((a,b)=>a.family_id.localeCompare(b.family_id)||b.revision_no-a.revision_no));
  }
  useEffect(()=>{void load();},[studyId]);
  async function upload(file:File) {
    setBusy(true);setMessage('');
    try {
      if(file.size<1||file.size>20*1024*1024)throw new Error('Fichier de 20 Mo maximum.');
      const current=files.find(row=>row.family_id===familyId);
      if(!current&&!title.trim())throw new Error('Nommez le nouveau plan.');
      const prepared=await projectApi<{path:string;token:string}>('/api/documents/engineering-study',{
        study_id:studyId,family_id:current?.family_id??null,expected_revision_id:current?.id??null,
        title:current?null:title.trim(),original_name:file.name,mime_type:projectFileMime(file),
        size_bytes:file.size,idempotency_key:`study-${crypto.randomUUID()}`,
      });
      await uploadSignedProjectFile(prepared.path,prepared.token,file);
      setTitle('');await load();setMessage('Version déposée pour contrôle du fichier.');
    }catch(error){setMessage((error as Error).message??'Dépôt refusé.');}
    finally{setBusy(false);}
  }
  async function download(id:string) {
    try {const url=await signedDocumentUrl(id);if(demo&&url==='/simulateur/plans.webp')setPreview(url);else if(!demo)window.open(url,'_blank','noopener,noreferrer');else throw new Error('Document indisponible.');}
    catch {setMessage('Ce fichier n’est pas encore accessible.');}
  }
  async function chooseDemoPlan() {
    setBusy(true);setMessage('');
    try {
      const {error}=await supabaseBrowser().rpc('demo_engineering_study_sample_v1',{p_study_id:studyId});
      if(error)throw error;
      await load();setMessage('Plan fictif ajouté. Aucun fichier réel n’a été envoyé.');
    }catch{setMessage('Impossible d’ajouter le plan de démonstration.');}
    finally{setBusy(false);}
  }
  async function review(revisionId:string,action:'observations'|'correction_requested'|'reviewed') {
    setBusy(true);setMessage('');
    try {await dossierCommand({action,revision_id:revisionId,note:reviewNote.trim()||null});
      setReviewNote('');setMessage(action==='reviewed'?'Revue technique enregistrée.':'Observation enregistrée.');}
    catch(error){setMessage((error as Error).message??'Revue refusée.');}
    finally{setBusy(false);}
  }
  async function transmit() {
    if(!recipientId||!transmitRevisionId)return;
    setBusy(true);setMessage('');
    try {await supabaseBrowser().rpc('engineering_study_transmit',{
      p_study_id:studyId,p_revision_id:transmitRevisionId,p_recipient_id:recipientId,
      p_idempotency_key:`transmit-${crypto.randomUUID()}`,
    }).then(({error})=>{if(error)throw error;});
      setMessage('Cette version a été transmise au destinataire choisi.');}
    catch(error){setMessage((error as Error).message??'Transmission refusée.');}
    finally{setBusy(false);}
  }
  const families=[...new Set(files.map(row=>row.family_id))];
  const currentApproved=files.find(row=>row.status==='approved'&&
    row.revision_no===Math.max(...files.filter(other=>other.family_id===row.family_id).map(other=>other.revision_no)));
  return <div className="mt-3 border-t border-black/10 pt-3"><p className="text-sm font-semibold">Plans et livrables</p>
    <ul className="mt-2 space-y-1">{files.map(row=><li key={row.id} className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>{row.name} · version {row.revision_no} · {row.status==='approved'?'Fichier contrôlé':'En contrôle'}</span><button type="button" className="font-semibold text-teal underline disabled:opacity-50" disabled={!canUpload&&row.status!=='approved'} onClick={()=>void download(row.document_id)}>Consulter</button></li>)}</ul>
    {demo&&canUpload&&<div className="mt-3 space-y-2"><p className="text-sm text-ink/75">Utilisez un plan fictif sans déposer de fichier personnel.</p><button disabled={busy||files.length>0} onClick={()=>void chooseDemoPlan()} className="min-h-11 rounded-field border border-deck-line px-3 text-sm font-semibold text-teal disabled:opacity-50">Ajouter le plan fictif</button></div>}
    {preview&&<div className="mt-3 space-y-2 rounded-field border border-deck-line p-3"><img src={preview} alt="Plan fictif de démonstration" className="max-h-80 w-full object-contain"/><button onClick={()=>setPreview(null)} className="min-h-11 text-sm font-semibold text-teal underline">Fermer l’aperçu</button></div>}
    {canUpload&&!demo&&<div className="mt-3 flex flex-wrap items-end gap-2"><label className="text-sm">Plan<select aria-label="Plan à versionner" value={familyId} onChange={event=>setFamilyId(event.target.value)} className="ml-2 min-h-10 rounded-lg border px-2"><option value="">Nouveau plan</option>{families.map(id=><option key={id} value={id}>Plan · {files.find(row=>row.family_id===id)?.name}</option>)}</select></label>{!familyId&&<input aria-label="Intitulé du nouveau plan" maxLength={160} value={title} onChange={event=>setTitle(event.target.value)} placeholder="Intitulé du plan" className="min-h-10 rounded-lg border px-2 text-sm" />}<label className="inline-flex min-h-10 cursor-pointer items-center rounded-field border border-deck-line px-3 text-sm font-semibold text-ink transition hover:bg-sand">{busy?'Envoi…':'Déposer une version'}<input className="sr-only" type="file" accept={PROJECT_FILE_ACCEPT} disabled={busy} onChange={event=>{const file=event.target.files?.[0];if(file)void upload(file);event.currentTarget.value='';}} /></label></div>}
    {canReview&&currentApproved&&<div className="mt-3 space-y-2"><label className="block text-sm">Note de revue<textarea value={reviewNote} onChange={event=>setReviewNote(event.target.value)} maxLength={2000} className="mt-1 min-h-16 w-full rounded-lg border p-2" /></label><div className="flex flex-wrap gap-2"><button disabled={busy||!reviewNote.trim()} onClick={()=>void review(currentApproved.id,'observations')} className="rounded-lg border px-3 py-2 text-sm disabled:opacity-50">Observation</button><button disabled={busy||!reviewNote.trim()} onClick={()=>void review(currentApproved.id,'correction_requested')} className="rounded-lg border px-3 py-2 text-sm disabled:opacity-50">Correction documentaire</button><button disabled={busy} onClick={()=>void review(currentApproved.id,'reviewed')} className="min-h-11 rounded-field border border-deck-line bg-transparent px-3 py-2 text-sm font-semibold text-ink hover:bg-sand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-50">Revue technique terminée</button></div><p className="text-xs text-black/60">La revue du contenu ne remplace ni la réception technique ni une approbation réglementaire.</p></div>}
    {transmitRecipients.length>0&&<div className="mt-3 flex flex-wrap items-end gap-2 border-t border-black/10 pt-3"><label className="text-sm">Version contrôlée<select aria-label="Version à transmettre" value={transmitRevisionId} onChange={event=>setTransmitRevisionId(event.target.value)} className="ml-2 min-h-10 rounded-lg border px-2"><option value="">Choisir</option>{files.filter(row=>row.status==='approved').map(row=><option key={row.id} value={row.id}>{row.name} · V{row.revision_no}</option>)}</select></label><label className="text-sm">Destinataire<select aria-label="Destinataire du plan" value={recipientId} onChange={event=>setRecipientId(event.target.value)} className="ml-2 min-h-10 rounded-lg border px-2"><option value="">Choisir</option>{transmitRecipients.map(person=><option key={person.id} value={person.id}>{person.label}</option>)}</select></label><button disabled={busy||!recipientId||!transmitRevisionId} onClick={()=>void transmit()} className={`min-h-10 rounded-lg px-3 text-sm font-semibold disabled:opacity-50 ${primaryAction}`}>Transmettre cette version</button></div>}
    {message&&<p role="status" className="mt-2 text-sm text-black/70">{message}</p>}
  </div>;
}
