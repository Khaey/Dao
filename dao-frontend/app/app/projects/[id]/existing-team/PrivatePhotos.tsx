'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { uploadPrivateFile, signedDocumentUrl } from '../../../../../components/documents/dossier-model';
import { supabaseBrowser } from '../../../../../lib/supabase-browser';
import { secondaryAction } from '../../_components/ProjectUi';

type Photo={request_id:string;document_id:string;name:string;status:string};
export default function PrivatePhotos({projectId,requestId}:{projectId:string;requestId:string}){
 const [photos,setPhotos]=useState<Photo[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const input=useRef<HTMLInputElement>(null);
 const load=useCallback(async()=>{const r=await supabaseBrowser().rpc('existing_team_v2_photos',{p_project_id:projectId});
  if(r.error){setError('Photos indisponibles.');return;}setPhotos(r.data??[]);
 },[projectId]);
 useEffect(()=>{void load();},[load]);
 async function upload(file?:File){
  if(!file)return;
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>20*1024*1024){setError('Choisissez une image JPG, PNG ou WebP de 20 Mo maximum.');return;}
  setBusy(true);setError('');
  try{const doc=await uploadPrivateFile(projectId,file);
   const r=await supabaseBrowser().rpc('attach_existing_team_v2_photo',{p_request_id:requestId,p_document_id:doc.id});
   if(r.error)throw r.error;await load();
  }catch{setError('Ajout impossible. Le fichier éventuellement déposé reste privé.');}
  finally{setBusy(false);if(input.current)input.current.value='';}
 }
 async function open(id:string){
  try{const url=await signedDocumentUrl(id);window.open(url,'_blank','noopener,noreferrer');}
  catch{setError('Photo indisponible.');}
 }
 return <div className="space-y-2">
  {photos.filter(p=>p.request_id===requestId).map(p=><button type="button" className={secondaryAction} key={p.document_id} onClick={()=>void open(p.document_id)}>{p.name} · Noté par vous</button>)}
  <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={e=>void upload(e.target.files?.[0])}/>
  <button type="button" className={secondaryAction} disabled={busy} onClick={()=>input.current?.click()}>{busy?'Ajout…':'Ajouter une photo privée'}</button>
  {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
 </div>;
}
