'use client';

import { useEffect,useRef,useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Bell, Smartphone } from 'lucide-react';
import ProjectHero from '../../../../components/project-tabs/ProjectHero';
import { Card } from '../../../../components/ui';
import { fetchNotificationPreferences,NotificationApiError,updateNotificationPreferences } from '../../../../lib/notifications';

export default function NotificationPreferencesPage(){
  const router=useRouter(),controller=useRef<AbortController|null>(null);
  const [enabled,setEnabled]=useState<boolean|null>(null),[workspace,setWorkspace]=useState(''),[saving,setSaving]=useState(false),[error,setError]=useState(''),[unavailable,setUnavailable]=useState(false),[status,setStatus]=useState('');
  useEffect(()=>{const c=new AbortController();controller.current=c;fetchNotificationPreferences(c.signal).then(data=>{if(!data||!['client','contractor'].includes(data.workspace)||typeof data.invitation_expiring!=='boolean')throw new NotificationApiError(503);setEnabled(data.invitation_expiring);setWorkspace(data.workspace);}).catch(e=>{if(c.signal.aborted)return;if(e instanceof NotificationApiError&&e.status===401)router.replace('/auth/login');else if(e instanceof NotificationApiError&&e.status===403)setUnavailable(true);else setError('Impossible de charger les préférences. Réessayez.');});return()=>c.abort();},[router]);
  async function change(value:boolean){const c=new AbortController();controller.current?.abort();controller.current=c;setSaving(true);setError('');setStatus('');try{const data=await updateNotificationPreferences(value,c.signal);if(data?.invitation_expiring!==value)throw new Error();setEnabled(value);setStatus('Préférence enregistrée pour cet espace.');}catch{if(!c.signal.aborted)setError('Préférence non enregistrée. Réessayez.');}finally{if(!c.signal.aborted)setSaving(false);}}
  return <section className="mx-auto w-full max-w-2xl space-y-4" aria-labelledby="preferences-title">
    <ProjectHero slim back={{ href: '/app/notifications', label: 'Retour aux notifications' }} photo="/simulateur/maison.webp" title="Préférences de notifications" titleId="preferences-title" as="h1">{unavailable?'Rappels facultatifs des espaces Client et Artisan.':<>Rappels facultatifs de votre espace {workspace==='contractor'?'Artisan':'Client'}.</>}</ProjectHero>
    {error&&<p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{error}</p>}<p role="status" aria-live="polite" className="sr-only">{status}</p>
    <Card className="flex flex-wrap items-center justify-between gap-4 p-5"><div className="flex min-w-0 flex-1 gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal/10 text-teal"><Smartphone size={20}/></span><div><h2 className="font-bold">Alertes sur le téléphone</h2><p className="mt-1 text-sm text-black/60">Recevez vos notifications D.A.O. comme celles d’une application.</p></div></div><Link href="/app/telephone" className="inline-flex min-h-11 items-center rounded-xl border border-black/10 bg-white px-4 text-sm font-semibold text-teal hover:bg-teal/5">Régler</Link></Card>
    {unavailable?<Card className="p-5"><p className="text-sm text-black/60">Ces rappels existent seulement dans les espaces Client et Artisan. Il n’y a rien à régler ici.</p></Card>:<Card className="flex flex-wrap items-center justify-between gap-4 p-5"><div className="flex min-w-0 flex-1 gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal/10 text-teal"><Bell size={20}/></span><div><h2 className="font-bold">Invitation bientôt expirée</h2><p className="mt-1 text-sm text-black/60">Rappel dans les 24 heures précédant l’échéance, uniquement si l’invitation reste valide.</p></div></div><button type="button" role="switch" aria-checked={enabled??false} disabled={enabled===null||saving} onClick={()=>void change(!enabled)} className={`min-h-11 min-w-24 rounded-xl px-4 text-sm font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal disabled:opacity-50 ${enabled?'bg-teal text-white':'bg-black/10 text-black/70'}`}>{saving?'Enregistrement…':enabled?'Activé':'Désactivé'}</button></Card>}
  </section>;
}
