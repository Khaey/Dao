'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useState } from 'react';
import { supabaseBrowser } from '../../../../lib/supabase-browser';
import { Badge, Card, Input, SectionHeading } from '../../../../components/ui';

const specialties: Record<string,string> = {
  architecture:'Architecture', civil_engineering:'Génie civil', structure:'Structure',
  electricity:'Électricité', fluids:'Fluides', thermal:'Thermique',
  technical_studies:'Études techniques', expertise:'Expertise',
  coordination:'Coordination', quality_control:'Contrôle qualité',
};
type Qualification = { id:string; user_id:string; specialty:string; declared_label:string;
  review_status:'declared'|'verified'|'refused'; valid_until:string|null; review_note:string|null };

export default function EngineeringQualifications() {
  const [userId,setUserId]=useState('');
  const [admin,setAdmin]=useState(false);
  const [visible,setVisible]=useState(false);
  const [rows,setRows]=useState<Qualification[]>([]);
  const [specialty,setSpecialty]=useState('architecture');
  const [label,setLabel]=useState('');
  const [reason,setReason]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);

  async function load() {
    setLoading(true);
    const db=supabaseBrowser();
    const { data:auth,error:authError }=await db.auth.getUser();
    if(authError || !auth.user){setError('Session expirée.');setLoading(false);return;}
    setUserId(auth.user.id);
    const [roles,qualifications,professional]=await Promise.all([
      db.from('user_roles').select('role').eq('user_id',auth.user.id),
      db.from('engineering_qualifications').select('id,user_id,specialty,declared_label,review_status,valid_until,review_note').order('created_at',{ascending:false}),
      db.from('engineering_professionals').select('directory_visible').eq('user_id',auth.user.id).maybeSingle(),
    ]);
    if(roles.error || qualifications.error || professional.error) setError('Impossible de charger les qualifications.');
    else {setAdmin(roles.data?.some(row=>row.role==='dao_admin')??false);setRows((qualifications.data??[]) as Qualification[]);setVisible(professional.data?.directory_visible??false);setError('');}
    setLoading(false);
  }
  useEffect(()=>{void load();},[]);
  async function declare(event:FormEvent) {
    event.preventDefault();setBusy(true);setError('');
    const {error:commandError}=await supabaseBrowser().rpc('engineering_qualification_command',{
      p_action:'declare',p_user_id:userId,p_specialty:specialty,p_label:label.trim(),
    });
    if(commandError)setError('Déclaration impossible. Vérifiez les informations saisies.');
    else {setLabel('');await load();}
    setBusy(false);
  }
  async function review(row:Qualification,action:'verify'|'refuse') {
    if(!reason.trim()) {setError('Indiquez le motif de votre décision.');return;}
    setBusy(true);setError('');
    const {error:commandError}=await supabaseBrowser().rpc('engineering_qualification_command',{
      p_action:action,p_user_id:row.user_id,p_specialty:row.specialty,p_review_note:reason.trim(),
    });
    if(commandError)setError('Décision impossible.');
    else {setReason('');await load();}
    setBusy(false);
  }
  async function changeVisibility(next:boolean) {
    setBusy(true);setError('');
    const {error:commandError}=await supabaseBrowser().rpc('engineering_set_directory_visibility',{p_visible:next});
    if(commandError)setError('Impossible de modifier la visibilité du profil.');
    else setVisible(next);
    setBusy(false);
  }
  return <section className="mx-auto max-w-4xl space-y-6">
    <header><Link href="/app/profile" className="text-sm font-semibold text-teal">← Mon profil</Link><h1 className="mt-3 text-3xl font-bold">Qualifications techniques</h1><p className="mt-2 text-sm text-black/60">Déclarez vos compétences. La vérification est une décision distincte ; une pièce déposée ne vaut pas validation.</p></header>
    {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}</p>}
    <Card><SectionHeading title="Déclarer une compétence" /><form onSubmit={declare} className="mt-4 grid gap-4 sm:grid-cols-2"><label className="text-sm font-semibold">Spécialité<select className="mt-2 min-h-11 w-full rounded-xl border border-black/15 bg-white px-3" value={specialty} onChange={event=>setSpecialty(event.target.value)}>{Object.entries(specialties).map(([key,title])=><option key={key} value={key}>{title}</option>)}</select></label><label className="text-sm font-semibold">Intitulé déclaré<Input className="mt-2" value={label} maxLength={200} required onChange={event=>setLabel(event.target.value)} /></label><button disabled={busy || !userId} className="min-h-11 rounded-xl bg-teal px-4 font-semibold text-white disabled:opacity-50 sm:col-span-2">Enregistrer la déclaration</button></form></Card>
    {rows.some(row=>row.user_id===userId) && <Card><label className="flex items-center gap-3 text-sm font-semibold"><input type="checkbox" checked={visible} disabled={busy} onChange={event=>void changeVisibility(event.target.checked)} />Afficher mon profil dans l’annuaire technique</label><p className="mt-2 text-sm text-black/60">Seules les spécialités vérifiées et encore valides apparaissent aux Clients. Vous pouvez retirer votre profil à tout moment.</p></Card>}
    <Card><SectionHeading title={admin?'Qualifications à contrôler':'Mes qualifications'} /><div className="mt-4 space-y-3">{loading?<p>Chargement…</p>:rows.length===0?<p className="text-sm text-black/60">Aucune qualification déclarée.</p>:rows.map(row=>{
      const expired=row.review_status==='verified' && row.valid_until && row.valid_until<new Date().toISOString().slice(0,10);
      const status=expired?'Expirée':({declared:'Déclarée',verified:'Vérifiée',refused:'Refusée'} as const)[row.review_status];
      return <div key={row.id} className="rounded-xl border border-black/10 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-semibold">{specialties[row.specialty]} · {row.declared_label}</p>{admin && <p className="text-xs text-black/50">Compte : {row.user_id}</p>}</div><Badge>{status}</Badge></div>{row.review_note && <p className="mt-2 text-sm text-black/60">Motif : {row.review_note}</p>}{admin && <div className="mt-3 flex flex-wrap gap-2"><button disabled={busy} onClick={()=>void review(row,'verify')} className="rounded-lg border px-3 py-2 text-sm">Vérifier</button><button disabled={busy} onClick={()=>void review(row,'refuse')} className="rounded-lg border px-3 py-2 text-sm">Refuser</button></div>}</div>;
    })}</div>{admin && <label className="mt-4 block text-sm font-semibold">Motif de vérification ou de refus<Input className="mt-2" value={reason} onChange={event=>setReason(event.target.value)} /></label>}</Card>
  </section>;
}
