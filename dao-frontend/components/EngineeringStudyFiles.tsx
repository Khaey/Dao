'use client';

import { useEffect, useState } from 'react';
import { supabaseBrowser } from '../lib/supabase-browser';
import { projectApi } from '../lib/collaboration';
import { PROJECT_FILE_ACCEPT, projectFileMime, uploadSignedProjectFile, signedDocumentUrl } from './documents/dossier-model';

type Revision={id:string;family_id:string;document_id:string;revision_no:number};
type FileRow=Revision&{name:string;status:string};

export default function EngineeringStudyFiles({studyId,canUpload}:{studyId:string;canUpload:boolean}) {
  const [files,setFiles]=useState<FileRow[]>([]);
  const [familyId,setFamilyId]=useState('');
  const [title,setTitle]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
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
    try {const url=await signedDocumentUrl(id);window.open(url,'_blank','noopener,noreferrer');}
    catch {setMessage('Ce fichier n’est pas encore accessible.');}
  }
  const families=[...new Set(files.map(row=>row.family_id))];
  return <div className="mt-3 border-t border-black/10 pt-3"><p className="text-sm font-semibold">Plans et livrables</p>
    <ul className="mt-2 space-y-1">{files.map(row=><li key={row.id} className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>{row.name} · version {row.revision_no} · {row.status==='approved'?'Fichier contrôlé':'En contrôle'}</span><button type="button" className="font-semibold text-teal underline disabled:opacity-50" disabled={!canUpload&&row.status!=='approved'} onClick={()=>void download(row.document_id)}>Consulter</button></li>)}</ul>
    {canUpload&&<div className="mt-3 flex flex-wrap items-end gap-2"><label className="text-sm">Plan<select aria-label="Plan à versionner" value={familyId} onChange={event=>setFamilyId(event.target.value)} className="ml-2 min-h-10 rounded-lg border px-2"><option value="">Nouveau plan</option>{families.map(id=><option key={id} value={id}>Plan · {files.find(row=>row.family_id===id)?.name}</option>)}</select></label>{!familyId&&<input aria-label="Intitulé du nouveau plan" maxLength={160} value={title} onChange={event=>setTitle(event.target.value)} placeholder="Intitulé du plan" className="min-h-10 rounded-lg border px-2 text-sm" />}<label className="cursor-pointer rounded-lg bg-teal px-3 py-2 text-sm font-semibold text-white">{busy?'Envoi…':'Déposer une version'}<input className="sr-only" type="file" accept={PROJECT_FILE_ACCEPT} disabled={busy} onChange={event=>{const file=event.target.files?.[0];if(file)void upload(file);event.currentTarget.value='';}} /></label></div>}
    {message&&<p role="status" className="mt-2 text-sm text-black/70">{message}</p>}
  </div>;
}
