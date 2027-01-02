'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, Camera, Check, CheckCheck, ClipboardCheck, Mail, MessageCircle, ChevronRight, RefreshCw, Settings2, Star, ArrowUpRight } from 'lucide-react';
import { Button, Card } from '../../../components/ui';
import ProjectHero, { heroAction } from '../../../components/project-tabs/ProjectHero';
import { cn } from '../../../lib/utils';
import { supabaseBrowser } from '../../../lib/supabase-browser';
import { fetchNotifications, markAllNotificationsRead, markNotificationRead, NotificationApiError, type NotificationItem, type NotificationPage } from '../../../lib/notifications';
import StaffSupportNotifications from './StaffSupportNotifications';
import { supportAvailability } from '../../../lib/support-client';
import { onUnreadChanged } from '../../../lib/unread-events';

const dates=new Intl.DateTimeFormat('fr-FR',{dateStyle:'medium',timeStyle:'short'});
const icons={review_approved:ClipboardCheck,review_rejected:ClipboardCheck,invitation_received:Mail,invitation_accepted:CheckCheck,project_message:MessageCircle,invitation_expiring:Bell,rfi_question:MessageCircle,rfi_clarification:ClipboardCheck,bid_result:ClipboardCheck,bid_received:Bell,direct_offer_negotiation:MessageCircle,
  engineering_mandate_received:Mail,engineering_mandate_accepted:CheckCheck,engineering_mandate_revoked:Bell,engineering_mandate_priced:Bell,supply_sale_request:Bell,supply_sale_order:CheckCheck,supply_sale_delivery:CheckCheck,supply_sale_issue:Bell,supply_sale_answer:MessageCircle,supply_sale_payment:Bell,supply_sale_rental:Bell,supply_buy_rental:Bell,supply_buy_quote:Bell,supply_buy_issue:Bell,supply_buy_answer:MessageCircle,supply_buy_payment:Bell,offer_opinion_requested:Bell,offer_opinion_received:ClipboardCheck,engineering_mandate_price_answered:CheckCheck,engineering_mandate_paid:Bell,engineering_mandate_payment_disputed:Bell,
  engineering_study_submitted:ClipboardCheck,engineering_study_correction_requested:ClipboardCheck,
  engineering_question_received:MessageCircle,engineering_question_answered:MessageCircle,
  engineering_inspection_scheduled:Bell,engineering_report_available:ClipboardCheck,decision_expected:Bell,technical_control_requested:ClipboardCheck,technical_control_correction:ClipboardCheck,technical_control_result:ClipboardCheck,site_photo:Camera,site_photo_question:MessageCircle,site_photo_reported:Bell,site_photo_reply:MessageCircle,site_progress_review:ClipboardCheck,site_progress_decision:ClipboardCheck,contract_suggested:Bell,contract_received:Bell,contract_answered:CheckCheck,material_choice_to_answer:Bell,material_choice_answered:CheckCheck,reception_to_answer:Bell,reception_answered:CheckCheck,payment_to_answer:Bell,payment_answered:CheckCheck,payment_request_received:Bell,payment_request_refused:Bell,payment_check_verified:ClipboardCheck,payment_check_to_fix:Bell,payment_due_soon:Bell,payment_held_received:CheckCheck,payment_held_missing:Bell,payment_held_verified:ClipboardCheck,payment_held_to_fix:Bell,payment_held_released:CheckCheck,payment_held_return_requested:Bell,payment_held_return_answered:Bell,payment_held_returned:CheckCheck,agreement_to_answer:Bell,agreement_answered:CheckCheck,installment_to_check:Bell,installment_answered:CheckCheck,situation_to_check:Bell,situation_answered:CheckCheck,rating_invited:Star,rating_received:Star,rating_answered:MessageCircle,insurance_expiring:Bell,subscription_confirmed:CheckCheck,subscription_rejected:Bell,subscription_ending:Bell,commission_proposed:Bell,commission_due:Bell,commission_confirmed:CheckCheck,commission_rejected:Bell};

const day=new Intl.DateTimeFormat('fr-FR',{day:'numeric',month:'short'}),dayAndYear=new Intl.DateTimeFormat('fr-FR',{day:'numeric',month:'short',year:'numeric'}),hour=new Intl.DateTimeFormat('fr-FR',{hour:'2-digit',minute:'2-digit'});
function shortDate(iso:string) {
  const date=new Date(iso),now=new Date(),yesterday=new Date(now.getFullYear(),now.getMonth(),now.getDate()-1);
  return date.toDateString()===now.toDateString()?hour.format(date):date.toDateString()===yesterday.toDateString()?'Hier':(date.getFullYear()===now.getFullYear()?day:dayAndYear).format(date);
}
/** Lignes identiques d'affilée réunies en une seule : même type, même chantier, même écran (toutes les photos sont dans le même carnet). */
function groupSame(rows:NotificationItem[]) {
  const same=(a:NotificationItem,b:NotificationItem)=>a.kind===b.kind&&a.target_id===b.target_id&&!a.read_at===!b.read_at&&!a.expires_at&&!b.expires_at&&(a.kind==='site_photo'||a.href===b.href);
  return rows.reduce<NotificationItem[][]>((groups,row)=>{const last=groups.at(-1);if(last&&same(last[0],row))last.push(row);else groups.push([row]);return groups;},[]);
}
const markGroup=(group:NotificationItem[],signal:AbortSignal)=>Promise.all(group.map(item=>markNotificationRead(item.id,signal)));

export default function NotificationsPage() {
  const router=useRouter();
  const [filter,setFilter]=useState<'all'|'unread'|'action'>('all');
  const [identity,setIdentity]=useState<string|null>(null);
  const [page,setPage]=useState<NotificationPage|null>(null);
  const [supportUnread,setSupportUnread]=useState(0);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [marking,setMarking]=useState<string|null>(null);
  const [announcement,setAnnouncement]=useState('');
  const generation=useRef(0);
  const readRequest=useRef<AbortController|null>(null);
  const markRequest=useRef<AbortController|null>(null);
  const lastWorkspace=useRef<string|null>(null);
  const openingNotification=useRef<string|null>(null);

  useEffect(()=>{
    const {data}=supabaseBrowser().auth.onAuthStateChange((_event,session)=>{
      generation.current++;readRequest.current?.abort();markRequest.current?.abort();
      setPage(null);setError('');setMarking(null);setAnnouncement('');
      lastWorkspace.current=null;
      setIdentity(session?`${session.user.id}:${generation.current}`:'');
      if(!session)router.replace('/auth/login');
    });
    return()=>{generation.current++;readRequest.current?.abort();markRequest.current?.abort();data.subscription.unsubscribe();};
  },[router]);

  const load=useCallback(async(cursor:string|null=null)=>{
    if(!identity)return;
    const current=++generation.current;
    readRequest.current?.abort();const controller=new AbortController();readRequest.current=controller;
    setLoading(true);setError('');
    try {
      let result=await fetchNotifications(filter,cursor,controller.signal);
      if(current!==generation.current)return;
      // A workspace changed in another tab: discard any old cursor/page and load its first page.
      let append=Boolean(cursor);
      if(cursor&&lastWorkspace.current!==result.workspace){result=await fetchNotifications(filter,null,controller.signal);append=false;}
      if(current!==generation.current)return;
      lastWorkspace.current=result.workspace;
      setPage(previous=>append&&previous?.workspace===result.workspace?{...result,rows:[...previous.rows,...result.rows].filter((row,index,rows)=>rows.findIndex(x=>x.id===row.id)===index)}:result);
    } catch(e) {
      if(controller.signal.aborted||current!==generation.current)return;
      if(e instanceof NotificationApiError&&e.status===401){setPage(null);router.replace('/auth/login');return;}
      if(e instanceof NotificationApiError&&e.status===403)setPage(null);
      setError(e instanceof NotificationApiError?e.message:'Impossible de charger vos notifications. Vérifiez votre connexion et réessayez.');
    } finally {if(current===generation.current)setLoading(false);}
  },[identity,filter,router]);

  useEffect(()=>{setPage(null);setAnnouncement('');void load();return()=>{generation.current++;readRequest.current?.abort();};},[load]);
  useEffect(()=>{
    const refresh=()=>{if(document.visibilityState==='visible')void load();};
    window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);
    return()=>{window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);};
  },[load]);

  // The same JWT-scoped summary powers the Messages & Assistance badge.
  // Staff uses its separate queue; no private message content joins this feed.
  useEffect(()=>{
    if(!identity){setSupportUnread(0);return;}
    let active=true;
    const refresh=async()=>{
      const result=await supportAvailability();
      if(active)setSupportUnread(result.state==='available'?Math.max(0,result.summary.unread):0);
    };
    void refresh();
    const onFocus=()=>{if(document.visibilityState==='visible')void refresh();};
    window.addEventListener('focus',onFocus);
    document.addEventListener('visibilitychange',onFocus);
    const stopUnread=onUnreadChanged(()=>void refresh());
    return()=>{active=false;stopUnread();window.removeEventListener('focus',onFocus);document.removeEventListener('visibilitychange',onFocus);};
  },[identity]);

  // Ordinary navigation acknowledges the selected item before unmounting this page.
  // Modified clicks and middle clicks retain native link behaviour (no interception).
  async function consultNotification(event: MouseEvent<HTMLAnchorElement>, group: NotificationItem[]) {
    const item = group[0];
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || item.read_at) return;
    event.preventDefault();
    if (openingNotification.current) return;
    openingNotification.current = item.id;
    setMarking(item.id);
    try {
      // This controller is local, not aborted by route unmount or the list reload.
      await markGroup(group, new AbortController().signal);
    } catch (error) {
      // An unsuccessful acknowledgement must remain unread, but must not block
      // the user from consulting the destination. 401 requires login first.
      if (error instanceof NotificationApiError && error.status === 401) {
        router.replace('/auth/login');
        return;
      }
    } finally {
      openingNotification.current = null;
      setMarking(null);
    }
    router.push(item.href);
  }

  async function markRead(group:NotificationItem[]) {
    const item=group[0];
    const current=generation.current;
    markRequest.current?.abort();const controller=new AbortController();markRequest.current=controller;
    setMarking(item.id);setError('');setAnnouncement('');
    try {
      await markGroup(group,controller.signal);
      if(current!==generation.current)return;
      setAnnouncement(group.length>1?'Notifications marquées comme lues.':'Notification marquée comme lue.');
      await load();
    } catch(e) {
      if(!controller.signal.aborted&&current===generation.current){
        if(e instanceof NotificationApiError&&e.status===401){setPage(null);router.replace('/auth/login');}
        else {if(e instanceof NotificationApiError&&e.status===403)setPage(null);setError('Lecture non enregistrée. Réessayez.');}
      }
    } finally {if(!controller.signal.aborted)setMarking(null);}
  }
  async function markAll(){const controller=new AbortController();markRequest.current?.abort();markRequest.current=controller;setMarking('all');setError('');try{const data=await markAllNotificationsRead(controller.signal);setAnnouncement(`${data?.marked??0} notification(s) marquée(s) comme lue(s).`);await load();}catch{if(!controller.signal.aborted)setError('Lecture groupée non enregistrée. Réessayez.');}finally{if(!controller.signal.aborted)setMarking(null);}}

  const combinedUnread=(page?.unread_count??0)+(page?.workspace&&page.workspace!=='staff'?supportUnread:0);

  // The general notification RPC intentionally hides staff records. Staff sees its
  // own authenticated support queue instead, without changing private chat RLS.
  if (page?.workspace === 'staff') return <StaffSupportNotifications />;

  return <section className="mx-auto w-full max-w-4xl space-y-3" aria-labelledby="notifications-title">
    <ProjectHero slim photo="/simulateur/maison.webp" title="Mes notifications" titleId="notifications-title" as="h1"
      aside={<div className="flex items-center gap-2"><Link href="/app/notifications/preferences" aria-label="Préférences" title="Préférences" className={cn(heroAction,'min-h-11 min-w-11 justify-center px-2.5')}><Settings2 size={18} aria-hidden="true"/></Link><button type="button" onClick={()=>void load()} disabled={loading||Boolean(marking)||!identity} aria-label="Actualiser les notifications" title="Actualiser" className={cn(heroAction,'min-h-11 min-w-11 justify-center px-2.5 disabled:opacity-60')}><RefreshCw size={18} aria-hidden="true" className={loading?'animate-spin':''}/></button></div>}>
      {page?<span aria-label={`${combinedUnread} notifications non lues`}>{combinedUnread} non lue{combinedUnread!==1?'s':''}</span>:null}</ProjectHero>
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <div role="group" aria-label="Filtrer les notifications" className="inline-flex rounded-field border border-deck-line bg-deck-card p-0.5">
        {([['all','Toutes'],['unread','Non lues'],['action','À traiter']] as const).map(([value,label])=><button key={value} type="button" aria-pressed={filter===value} disabled={Boolean(marking)} onClick={()=>setFilter(value)}
          className={`min-h-11 rounded-[9px] px-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal ${filter===value?'bg-teal text-white':'text-ink/70 hover:bg-sand'}`}>{label}</button>)}
      </div>
      {page&&page.unread_count>0&&<button type="button" onClick={()=>void markAll()} disabled={Boolean(marking)||loading} aria-label={supportUnread>0?'Marquer les autres notifications comme lues':'Tout marquer comme lu'} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-teal hover:underline disabled:opacity-50"><CheckCheck size={16} aria-hidden="true"/>Tout lire</button>}
    </div>
    <p role="status" aria-live="polite" className="sr-only">{loading?'Chargement des notifications…':announcement}</p>
    {error&&<div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-100 bg-red-50 p-4 text-sm text-red-800"><p className="min-w-0 flex-1">{error}</p>
      <button type="button" onClick={()=>void load()} disabled={loading} className="min-h-11 rounded-xl border border-red-200 px-4 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-700">Réessayer</button></div>}
    {page&&supportUnread>0&&filter!=='action'&&<Card className="border-teal/15 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal/10 text-teal"><MessageCircle size={21} aria-hidden="true"/></span>
        <div className="min-w-0 flex-1">
          <h2 className="font-bold">Assistance D.A.O. — {supportUnread} réponse{supportUnread>1?'s':''} non lue{supportUnread>1?'s':''}</h2>
          <p className="mt-1 text-sm text-black/60">Consultez vos demandes pour lire les réponses de l’équipe D.A.O.</p>
        </div>
        <Link href="/app/messages?onglet=assistance" className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-black/10 bg-white px-4 text-sm font-semibold text-teal hover:bg-teal/5">Voir mes demandes d’assistance<ArrowUpRight size={15} aria-hidden="true"/></Link>
      </div>
    </Card>}
    {loading&&!page?<div aria-busy="true" className="space-y-1.5">{[0,1,2,3,4].map(i=><div key={i} aria-hidden="true" className="h-14 animate-pulse rounded-2xl bg-black/5"/>)}</div>
      :page&&page.rows.length===0&&!(supportUnread>0&&filter!=='action')?<Card className="flex flex-col items-center gap-3 border-dashed px-5 py-14 text-center">
        <span aria-hidden="true" className="flex h-14 w-14 items-center justify-center rounded-2xl bg-teal/10 text-teal"><Bell size={26}/></span>
        <h2 className="text-lg font-bold">{filter==='unread'?'Vous êtes à jour':filter==='action'?'Aucune action à traiter':'Aucune notification pour le moment'}</h2>
        <p className="max-w-md text-sm leading-relaxed text-black/60">{filter==='unread'?'Vous avez consulté toutes les notifications disponibles dans cet espace.':filter==='action'?'Aucun rappel facultatif ne demande votre attention.':'Vos prochaines notifications apparaîtront ici lorsqu’un événement vous concernera.'}</p>
      </Card>:page&&page.rows.length>0&&<Card className="overflow-hidden p-0"><ul aria-label="Notifications personnelles" className="divide-y divide-deck-line">{groupSame(page.rows).map(group=>{
        const item=group[0],Icon=icons[item.kind],isUnread=!item.read_at;
        // Toute la ligne ouvre l'élément ; seule la coche reste un bouton à part.
        return <li key={item.id} className={`relative flex items-center gap-3 py-2 pl-3.5 pr-1.5 sm:pl-5 ${isUnread?'bg-teal/[.05]':''}`}>
          <span aria-hidden="true" className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${isUnread?'bg-[#FFE3CF] text-teal':'bg-sand text-ink/55'}`}><Icon size={18}/></span>
          <div className="min-w-0 flex-1 py-0.5">
            <div className="flex items-baseline gap-2"><h2 className={`min-w-0 text-[15px] leading-snug text-ink ${isUnread?'font-bold':'font-medium'}`}>{item.title}</h2>{group.length>1&&<span className="shrink-0 rounded-full bg-ink/[.08] px-1.5 text-xs font-bold leading-5 tabular-nums text-ink/80" dir="ltr">×{group.length}</span>}</div>
            <p className="flex min-w-0 items-center gap-1.5 text-[13px] leading-5 text-ink/65">{item.project_title&&<><span translate="no" className="truncate">{item.project_title}</span><span aria-hidden="true">·</span></>}<time dateTime={item.created_at} title={dates.format(new Date(item.created_at))} className="shrink-0">{shortDate(item.created_at)}</time><span className="sr-only">{isUnread?'Non lue':'Lue'}</span></p>
            {(item.expires_at||(item.reminded&&isUnread))&&<p className="mt-0.5 text-[13px] font-semibold text-amber-900">{item.expires_at?<>Action requise avant le <time dateTime={item.expires_at}>{dates.format(new Date(item.expires_at))}</time></>:'Rappel : votre réponse est attendue'}</p>}
          </div>
          <Link href={item.href} onClick={event=>void consultNotification(event,group)} aria-disabled={openingNotification.current===item.id} className="absolute inset-0 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-teal"><span className="sr-only">Consulter : {item.title}</span></Link>
          {isUnread?<button type="button" onClick={()=>void markRead(group)} disabled={Boolean(marking)||loading} aria-label={`Marquer comme lue : ${item.title}`} title="Marquer comme lue"
            className="relative z-[1] inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-field text-teal hover:bg-teal/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal disabled:opacity-50"><Check size={19} aria-hidden="true" className={marking===item.id?'animate-pulse':''}/></button>
            :<ChevronRight size={18} aria-hidden="true" className="mr-3 shrink-0 text-ink/35 rtl:rotate-180"/>}
        </li>;
      })}</ul></Card>}
    {page?.next_cursor&&<div className="flex justify-center"><Button className="min-h-11" disabled={loading||Boolean(marking)} onClick={()=>void load(page.next_cursor)}>{loading?'Chargement…':'Charger plus'}</Button></div>}
  </section>;
}
