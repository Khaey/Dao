'use client';

import { FormEvent, useState } from 'react';
import { supabaseBrowser } from '../lib/supabase-browser';

type Lot={id:string;requestId:string;title:string};
type Note={id:string;awardItemId:string;title:string;note:string;at:string};

export default function EngineeringLocalObservation({mandateId}:{mandateId:string}) {
  const [lots,setLots]=useState<Lot[]|null>(null);
  const [notes,setNotes]=useState<Note[]>([]);
  const [awardItemId,setAwardItemId]=useState('');
  const [title,setTitle]=useState('');
  const [note,setNote]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  async function load() {
    setBusy(true);setMessage('');
    const {data,error}=await supabaseBrowser().rpc('engineering_observation_scope',{p_mandate_id:mandateId});
    if(error){setLots(null);setMessage('Le mandat de visite n’est plus accessible.');}
    else {setLots((data?.lots??[]) as Lot[]);setNotes((data?.observations??[]) as Note[]);}
    setBusy(false);
  }
  async function submit(event:FormEvent) {
    event.preventDefault();if(!awardItemId||!title.trim()||!note.trim())return;
    setBusy(true);setMessage('');
    const {error}=await supabaseBrowser().rpc('engineering_site_observation',{
      p_mandate_id:mandateId,p_award_item_id:awardItemId,p_title:title.trim(),p_note:note.trim(),
      p_document_ids:[],p_idempotency_key:crypto.randomUUID(),
    });
    if(error)setMessage('Constat refusé : vérifiez le mandat et le lot.');
    else {setTitle('');setNote('');await load();setMessage('Constat enregistré dans le carnet de chantier. Il ne valide pas les travaux.');}
    setBusy(false);
  }
  return <div className="mt-3 rounded-xl border border-black/10 p-3">
    <button disabled={busy} onClick={()=>void load()} className="rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50">Ouvrir les visites du mandat</button>
    {message&&<p role="status" className="mt-2 text-sm">{message}</p>}
    {lots&&<><form onSubmit={submit} className="mt-3 space-y-3">
      <label className="block text-sm font-semibold">Lot attribué<select required value={awardItemId} onChange={event=>setAwardItemId(event.target.value)} className="mt-1 block min-h-11 w-full rounded-lg border p-2"><option value="">Choisir</option>{lots.map(lot=><option key={lot.id} value={lot.id}>{lot.title}</option>)}</select></label>
      <label className="block text-sm font-semibold">Objet du constat<input required maxLength={160} value={title} onChange={event=>setTitle(event.target.value)} className="mt-1 block min-h-11 w-full rounded-lg border p-2" /></label>
      <label className="block text-sm font-semibold">Observation<textarea required minLength={3} maxLength={2000} value={note} onChange={event=>setNote(event.target.value)} className="mt-1 block min-h-24 w-full rounded-lg border p-2" /></label>
      <button disabled={busy||lots.length===0} className="rounded-lg bg-teal px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Enregistrer le constat</button>
      {lots.length===0&&<p className="text-sm text-black/60">Aucun lot attribué dans ce périmètre.</p>}
    </form><ul className="mt-4 space-y-2">{notes.map(item=><li key={item.id} className="rounded-lg bg-sand p-3 text-sm"><strong>{item.title}</strong> · {new Date(item.at).toLocaleDateString('fr-TN')}<p>{item.note}</p></li>)}</ul></>}
  </div>;
}
