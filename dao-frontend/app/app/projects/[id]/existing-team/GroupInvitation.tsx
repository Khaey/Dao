'use client';

import { useCallback, useEffect, useState } from 'react';
import { Copy, MessageCircle, UserPlus } from 'lucide-react';
import { supabaseBrowser } from '../../../../../lib/supabase-browser';
import InvitationEmailButton, { type PreparedInvitation } from '../../../../../components/InvitationEmailButton';
import { projectApi } from '../../../../../lib/collaboration';
import { Pill, primaryAction, secondaryAction } from '../../_components/ProjectUi';
import { useConfirm } from '../../../../../components/ui';
import { settingAvailable, useMySettings } from '../../../../../lib/settings';

type Claim = { claimant_id:string; display_name:string|null; business_name:string|null; approved:boolean };
type State = { artisan_id:string; invitation_id:string|null; status:string|null; expires_at:string|null; claim:Claim|null };
type Contact = { id:string; name:string; email:string|null; phone:string|null };

export default function GroupInvitation({ projectId, artisans, onChanged, revision=0 }: {projectId:string;artisans:Contact[];onChanged?:()=>void;revision?:number}) {
  const [states,setStates]=useState<State[]>([]), [loading,setLoading]=useState(true);
  const [prepared,setPrepared]=useState<(PreparedInvitation & {artisanId:string;link:string})|null>(null);
  const [pending,setPending]=useState<string|null>(null), [error,setError]=useState(''), [copied,setCopied]=useState(false);
  const [ask,dialog]=useConfirm();
  const allowed=settingAvailable(useMySettings('client',projectId),'client.invite_professionals');
  const reload=useCallback(async()=>{
    setLoading(true);
    try {
      const {data,error}=await supabaseBrowser().rpc('existing_team_v2_invitation_states',{p_project_id:projectId});
      if(error) throw error;
      setStates(data??[]);setError('');
    } catch {setError('Impossible de charger les invitations.');}
    finally{setLoading(false);}
  },[projectId]);
  useEffect(()=>{void reload();},[reload,revision]);
  async function issue(a:Contact) {
    setPending(a.id);setError('');setCopied(false);
    try{
      const {data,error}=await supabaseBrowser().rpc('invite_existing_team_v2',{p_artisan_id:a.id,p_email:a.email||null});
      if(error) throw error;
      setPrepared({id:data.id,token:data.token,hasEmail:Boolean(a.email),artisanId:a.id,link:`${window.location.origin}/invite/${data.token}`});
      await reload();onChanged?.();
    }catch{setError('Impossible de préparer cette invitation.');}
    finally{setPending(null);}
  }
  async function review(s:State,confirm:boolean) {
    if(!s.claim||!s.invitation_id)return;
    const ok=await ask({title:confirm?'Confirmer cette identité ?':'Refuser cette identité ?',text:confirm?'Confirmez uniquement si vous reconnaissez cet artisan. Il pourra rejoindre ses lots, sans accès à vos notes personnelles.':'Le lien sera annulé et aucun lot ne sera attribué.',confirm:confirm?'Confirmer':'Refuser'});
    if(!ok)return;
    setPending(s.artisan_id);setError('');
    try {
      const {error}=await supabaseBrowser().rpc('review_direct_invitation_claim_1114',{p_invitation_id:s.invitation_id,p_claimant_id:s.claim.claimant_id,p_confirm:confirm});
      if(error) throw error;
      if(!confirm)setPrepared(null);await reload();onChanged?.();
    }catch{setError('Impossible de confirmer cette identité. Actualisez le statut.');}
    finally{setPending(null);}
  }
  async function revoke(s:State) {
    if(!s.invitation_id||!await ask({title:'Annuler cette invitation ?',text:'Le lien ne pourra plus être utilisé.',confirm:'Annuler l’invitation'}))return;
    setPending(s.artisan_id);setError('');
    try {await projectApi('/api/projects/invitations/revoke',{invitation_id:s.invitation_id});setPrepared(null);await reload();onChanged?.();}
    catch{setError('Impossible d’annuler cette invitation.');}
    finally{setPending(null);}
  }
  return <section className="space-y-4 rounded-panel border border-deck-line bg-deck-card p-4 sm:p-6">
    {dialog}<div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-bold text-ink">Vos artisans</h2><button className={secondaryAction} disabled={loading||!!pending} onClick={async()=>{await reload();onChanged?.();}}>Actualiser</button></div>
    {loading&&<p role="status" className="text-sm text-ink/65">Chargement…</p>}
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    {!loading&&artisans.map(a=>{
      const s=states.find(x=>x.artisan_id===a.id);
      if(!s&&error)return null;
      const status=s?.status;
      const label=status==='accepted'?'Artisan rattaché':status==='pending'?(s?.claim?.approved?'Identité confirmée · attente Artisan':s?.claim?'Identité à confirmer':'Invitation préparée'):status==='revoked'?'Invitation annulée':status==='declined'?'Invitation refusée':status==='expired'?'Invitation expirée':'Pas encore invité';
      const link=prepared?.artisanId===a.id&&status==='pending'?prepared:null;
      const text=link?`Je vous invite à rejoindre votre chantier sur D.A.O. : ${link.link}`:'';
      return <article key={a.id} className="min-w-0 space-y-3 rounded-xl border border-deck-line p-3 sm:p-4">
        <div className="flex flex-wrap justify-between gap-2"><h3 className="font-bold break-words">{a.name}</h3><Pill tone={status==='accepted'?'teal':'neutral'}>{label}</Pill></div>
        {status!=='accepted'&&status!=='pending'&&allowed&&<button type="button" className={secondaryAction} disabled={!!pending||!s} onClick={()=>void issue(a)}><UserPlus size={16}/>Inviter cet artisan</button>}
        {status==='pending'&&s?.claim&&!s.claim.approved&&<div className="space-y-2 bg-sand/60 rounded-xl p-3">
          <p className="text-sm text-ink/70">Ce compte demande à rejoindre vos lots :</p><p className="font-semibold break-words">{s.claim.business_name||s.claim.display_name||'Compte Artisan'}</p>{s.claim.business_name&&s.claim.display_name&&<p className="text-sm break-words">{s.claim.display_name}</p>}
          <div className="flex flex-wrap gap-2"><button className={primaryAction} disabled={!!pending} onClick={()=>void review(s,true)}>C’est bien mon artisan</button><button className={secondaryAction} disabled={!!pending} onClick={()=>void review(s,false)}>Ce n’est pas lui</button></div>
        </div>}
        {link&&<div className="space-y-3 rounded-xl bg-teal/5 p-3">
          <label className="text-sm font-semibold" htmlFor={`invite-${a.id}`}>Lien d’invitation</label>
          <input id={`invite-${a.id}`} readOnly value={link.link} onFocus={e=>e.currentTarget.select()} className="min-h-11 w-full rounded-lg border border-deck-line p-2 text-sm"/>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={secondaryAction} onClick={async()=>{try{await navigator.clipboard.writeText(link.link);setCopied(true);}catch{setError('Sélectionnez le lien pour le copier.');}}}><Copy size={16}/>{copied?'Lien copié':'Copier le lien'}</button>
            <a className={secondaryAction} href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer"><MessageCircle size={16}/>WhatsApp</a>
            {link.hasEmail&&<InvitationEmailButton invitation={link}/>}
          </div><p className="text-xs text-ink/65">Le lien expire dans sept jours et ne donne aucun accès sans votre confirmation.</p>
        </div>}
        {status==='pending'&&s&&<button className={secondaryAction} disabled={!!pending} onClick={()=>void revoke(s)}>Annuler l’invitation</button>}
      </article>;
    })}
  </section>;
}
