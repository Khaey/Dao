'use client';

import { primaryAction } from './ui/primary-action';
import { FormEvent, useState } from 'react';
import { supabaseBrowser } from '../lib/supabase-browser';
import { projectApi } from '../lib/collaboration';
import { uploadSignedProjectFile } from './documents/dossier-model';

type Lot={id:string;requestId:string;title:string};
type Note={id:string;awardItemId:string;title:string;note:string;at:string};
type Photo={id:string;name:string;status:string};

export default function EngineeringLocalObservation({mandateId}:{mandateId:string}) {
  const [lots,setLots]=useState<Lot[]|null>(null);
  const [notes,setNotes]=useState<Note[]>([]);
  const [photos,setPhotos]=useState<Photo[]>([]);
  const [selectedPhotos,setSelectedPhotos]=useState<string[]>([]);
  const [awardItemId,setAwardItemId]=useState('');
  const [title,setTitle]=useState('');
  const [note,setNote]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  async function load() {
    setBusy(true);setMessage('');
    const {data,error}=await supabaseBrowser().rpc('engineering_observation_scope',{p_mandate_id:mandateId});
    if(error){setLots(null);setMessage('Le mandat de visite n’est plus accessible.');}
    else {setLots((data?.lots??[]) as Lot[]);setNotes((data?.observations??[]) as Note[]);setPhotos((data?.photos??[]) as Photo[]);}
    setBusy(false);
  }
  async function submit(event:FormEvent) {
    event.preventDefault();if(!awardItemId||!title.trim()||!note.trim())return;
    setBusy(true);setMessage('');
    const {error}=await supabaseBrowser().rpc('engineering_site_observation',{
      p_mandate_id:mandateId,p_award_item_id:awardItemId,p_title:title.trim(),p_note:note.trim(),
      p_document_ids:selectedPhotos,p_idempotency_key:crypto.randomUUID(),
    });
    if(error)setMessage('Constat refusé : vérifiez le mandat et le lot.');
    else {setTitle('');setNote('');setSelectedPhotos([]);await load();setMessage('Constat enregistré dans le carnet de chantier. Il ne valide pas les travaux.');}
    setBusy(false);
  }
  async function upload(file:File) {
    if(!awardItemId)return;
    setBusy(true);setMessage('');
    try {
      if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size<1||file.size>10*1024*1024)
        throw new Error('Choisissez une image JPEG, PNG ou WebP de 10 Mo maximum.');
      const prepared=await projectApi<{path:string;token:string}>('/api/documents/engineering-observation',{
        mandate_id:mandateId,award_item_id:awardItemId,original_name:file.name,mime_type:file.type,
        size_bytes:file.size,upload_key:crypto.randomUUID(),
      });
      await uploadSignedProjectFile(prepared.path,prepared.token,file);
      await load();setMessage('Photo déposée pour contrôle. Elle pourra être liée au constat après approbation.');
    }catch(error){setMessage((error as Error).message??'Photo refusée.');}
    finally{setBusy(false);}
  }
  return <div className="mt-3 rounded-xl border border-black/10 p-3">
    <button disabled={busy} onClick={()=>void load()} className="rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50">Ouvrir les visites du mandat</button>
    {message&&<p role="status" className="mt-2 text-sm">{message}</p>}
    {lots&&<><form onSubmit={submit} className="mt-3 space-y-3">
      <label className="block text-sm font-semibold">Lot attribué<select required value={awardItemId} onChange={event=>setAwardItemId(event.target.value)} className="mt-1 block min-h-11 w-full rounded-lg border p-2"><option value="">Choisir</option>{lots.map(lot=><option key={lot.id} value={lot.id}>{lot.title}</option>)}</select></label>
      <label className="block text-sm font-semibold">Objet du constat<input required maxLength={160} value={title} onChange={event=>setTitle(event.target.value)} className="mt-1 block min-h-11 w-full rounded-lg border p-2" /></label>
      <label className="block text-sm font-semibold">Observation<textarea required minLength={3} maxLength={2000} value={note} onChange={event=>setNote(event.target.value)} className="mt-1 block min-h-24 w-full rounded-lg border p-2" /></label>
      <div className="text-sm"><p className="font-semibold">Photos autorisées</p><label className="mt-2 inline-block cursor-pointer rounded-lg border px-3 py-2">{busy?'Envoi…':'Ajouter une photo'}<input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy||!awardItemId} onChange={event=>{const file=event.target.files?.[0];if(file)void upload(file);event.currentTarget.value='';}} /></label><ul className="mt-2 space-y-1">{photos.map(photo=><li key={photo.id}><label className="flex items-center gap-2"><input type="checkbox" disabled={photo.status!=='approved'} checked={selectedPhotos.includes(photo.id)} onChange={event=>setSelectedPhotos(current=>event.target.checked?[...current,photo.id]:current.filter(id=>id!==photo.id))} />{photo.name} · {photo.status==='approved'?'Approuvée':'En contrôle'}</label></li>)}</ul></div>
      <button disabled={busy||lots.length===0} className={`rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50 ${primaryAction}`}>Enregistrer le constat</button>
      {lots.length===0&&<p className="text-sm text-black/60">Aucun lot attribué dans ce périmètre.</p>}
    </form><ul className="mt-4 space-y-2">{notes.map(item=><li key={item.id} className="rounded-lg bg-sand p-3 text-sm"><strong>{item.title}</strong> · {new Date(item.at).toLocaleDateString('fr-TN')}<p>{item.note}</p></li>)}</ul></>}
  </div>;
}
