'use client';
import { useState } from 'react';
import { ActionDialog, Button, dialogAction } from '../ui';
import { commandBackoffice, withdrawalReasons } from '../../lib/backoffice';
const field='mt-1.5 w-full rounded-field border border-deck-line bg-transparent px-3.5 py-3 text-sm text-ink outline-none focus:border-teal focus:ring-4 focus:ring-teal/10';
export default function WithdrawLot({lot,onWithdraw}:{lot:{id:string;safe_title:string};onWithdraw:()=>void}){
  const [open,setOpen]=useState(false),[reason,setReason]=useState(''),[comment,setComment]=useState(''),[saving,setSaving]=useState(false),[error,setError]=useState('');
  async function withdraw(){setSaving(true);setError('');try{await commandBackoffice('withdraw_publication_lot',{publication_request_id:lot.id,reason,comment});setOpen(false);onWithdraw();}catch(e:any){setError(e.message);}finally{setSaving(false);}}
  return <><Button className="mt-3 bg-white text-red-700 ring-1 ring-red-200" onClick={()=>setOpen(true)}>Retirer de la publication</Button>{open&&<ActionDialog title={`Retirer ${lot.safe_title}`} busy={saving} onClose={()=>setOpen(false)} actions={<>
    <button type="button" className={dialogAction.danger} disabled={saving||!reason||(reason==='other'&&!comment.trim())} onClick={()=>void withdraw()}>Confirmer le retrait</button>
    <button type="button" className={dialogAction.back} disabled={saving} onClick={()=>setOpen(false)}>Retour</button></>}>
    <p>Ce lot ne reçoit plus d’offres. Les offres déjà reçues restent dans l’historique et les autres lots ne changent pas.</p>
    <label className="block font-semibold text-ink">Motif<select aria-label="Motif" required className={field} value={reason} onChange={e=>setReason(e.target.value)}><option value="">Choisir un motif</option>{Object.entries(withdrawalReasons).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    {reason==='other'&&<label className="block font-semibold text-ink">Commentaire obligatoire<textarea aria-label="Commentaire obligatoire" className={field} value={comment} onChange={e=>setComment(e.target.value)} /></label>}
    {error&&<p role="alert" className="text-red-700">{error}</p>}
  </ActionDialog>}</>;
}
