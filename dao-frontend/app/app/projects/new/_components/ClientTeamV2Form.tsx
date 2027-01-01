'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '../../../../../lib/supabase-browser';
import { projectApi } from '../../../../../lib/collaboration';
import { useKeptInput } from '../../../../../lib/i18n/keep-input';
import { cn } from '../../../../../lib/utils';
import { primaryAction, secondaryAction } from '../../_components/ProjectUi';
import type { Place } from '../../../../../../dao-backend/src/territory/locate';
import { LocationPicker } from './LocationPicker';
import { controlClass, CreationHeader, describe, Field, focusField, FormAlert, MoreDetails, creationForm, creationScreen } from './CreationUi';

type LotDraft = { id: string; title: string; tradeId: string; price: string };
type ArtisanDraft = { id: string; name: string; phone: string; email: string; lots: LotDraft[] };
type Trade = { id: string; name_fr: string };
const lot = (): LotDraft => ({ id: crypto.randomUUID(), title: '', tradeId: '', price: '' });
const artisan = (): ArtisanDraft => ({ id: crypto.randomUUID(), name: '', phone: '', email: '', lots: [lot()] });

function millimes(value: string) {
  const clean = value.trim().replace(',', '.');
  if (!clean) return null;
  if (!/^\d+(?:\.\d{1,3})?$/.test(clean)) throw new Error('Montant invalide.');
  const [whole, fraction=''] = clean.split('.');
  const amount = Number(whole)*1000 + Number(fraction.padEnd(3,'0'));
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('Montant invalide.');
  return amount;
}

/** #1114 — a single V2 entry, contact and price optional, grouping before confirmation.
 * The old e-mail-only path stays unchanged when the capability is OFF. */
export default function ClientTeamV2Form({ onCancel }: { onCancel: () => void }) {
  const router = useRouter();
  const [kept, keep] = useKeptInput<{ title: string; place: Place | null; artisans: ArtisanDraft[]; creationId: string }>('chantier-equipe-v2');
  const [title, setTitle] = useState(kept.title ?? '');
  const [place, setPlace] = useState<Place | null>(kept.place ?? null);
  const [artisans, setArtisans] = useState<ArtisanDraft[]>(() => kept.artisans?.length ? kept.artisans : [artisan()]);
  const creationId = useRef(kept.creationId ?? '');
  const [trades, setTrades] = useState<Trade[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState<Record<string,string>>({});
  keep({title, place, artisans, creationId: creationId.current});
  useEffect(() => { void supabaseBrowser().from('trades').select('id,name_fr').eq('active',true).order('name_fr').then(({data})=>setTrades(data ?? [])); }, []);
  const updateArtisan = (id: string, patch: Partial<ArtisanDraft>) => {
    setError('');setFields({});setArtisans(rows=>rows.map(a=>a.id===id?{...a,...patch}:a));
  };
  const updateLot = (aid: string, lid: string, patch: Partial<LotDraft>) => {
    setError('');setFields({});setArtisans(rows=>rows.map(a=>a.id===aid?{...a,lots:a.lots.map(l=>l.id===lid?{...l,...patch}:l)}:a));
  };
  function addLot(aid: string) { setArtisans(rows=>rows.map(a=>a.id===aid?{...a,lots:[...a.lots,lot()]}:a)); }
  function removeLot(aid: string,lid: string) { setArtisans(rows=>rows.map(a=>a.id===aid&&a.lots.length>1?{...a,lots:a.lots.filter(l=>l.id!==lid)}:a)); }
  function validate() {
    const next: Record<string,string> = {};
    if (!title.trim()) next['v2-title']='Écrivez les travaux de ce chantier.';
    if (!place) next['v2-place']='Indiquez où est le chantier.';
    artisans.forEach((a,ai)=>{
      if (!a.name.trim()) next['v2-name-'+ai]='Renseignez le nom de votre artisan.';
      if (a.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email.trim())) next['v2-email-'+ai]='L’adresse e-mail est invalide.';
      if (a.phone.trim() && (!/^[+0-9 ()-]+$/.test(a.phone.trim())||!/^\d{8,15}$/.test(a.phone.replace(/\D/g,'')))) next['v2-phone-'+ai]='Le numéro de téléphone est invalide.';
      a.lots.forEach((l,li)=>{
        if (!(ai===0&&li===0)&&!l.title.trim()) next[`v2-lot-${ai}-${li}`]='Renseignez le nom du lot.';
        try { millimes(l.price); } catch { next[`v2-price-${ai}-${li}`]='Montant invalide.'; }
      });
    });
    setFields(next);
    const first=Object.keys(next)[0];
    if (first) {setError(next[first]);focusField(first);}
    return !first;
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving||!validate()||!place) return;
    setSaving(true);setError('');
    try {
      creationId.current ||= crypto.randomUUID();
      const result=await projectApi<{id:string}>('/api/projects',{
        project_origin:'client_existing_team',creation_id:creationId.current,title:title.trim(),
        governorate_id:place.governorateId,delegation_id:place.delegationId??null,locality_id:place.localityId??null,
        team_v2:artisans.map((a,ai)=>({id:a.id,name:a.name.trim(),phone:a.phone.trim()||null,email:a.email.trim().toLowerCase()||null,
          lots:a.lots.map((l,li)=>({id:l.id,title:l.title.trim()||(ai===0&&li===0?title.trim():''),trade_id:l.tradeId||null,price_millimes:millimes(l.price)}))})),
      });
      router.push(`/app/projects/${result.id}/existing-team`);
    } catch (e) {
      setError(e instanceof TypeError?'La connexion a été interrompue. Réessayez : aucun doublon ne sera créé.':e instanceof Error?e.message:'Création impossible pour le moment.');
    } finally {setSaving(false);}
  }
  const first=artisans[0];
  const priceField=(a:ArtisanDraft,l:LotDraft,ai:number,li:number)=>{
    const id=`v2-price-${ai}-${li}`;
    return <Field id={id} label="Prix noté (TND)" optional hint="Votre note personnelle. L’artisan pourra la confirmer." error={fields[id]}>
      <input {...describe(id,fields[id],'hint')} className={controlClass(fields[id])} type="text" inputMode="decimal" value={l.price} onChange={e=>updateLot(a.id,l.id,{price:e.target.value})}/>
    </Field>;
  };
  const contactField=(a:ArtisanDraft,ai:number,kind:'email'|'phone')=>{
    const id=`v2-${kind}-${ai}`;
    return <Field id={id} label={kind==='phone'?'Son téléphone':'Son e-mail'} optional hint={kind==='phone'?'Pour l’inviter plus tard, quand vous voulez.':undefined} error={fields[id]}>
      <input {...describe(id,fields[id],kind==='phone'?'hint':undefined)} className={controlClass(fields[id])} value={a[kind]} type={kind==='phone'?'tel':'email'} autoComplete={kind==='phone'?'tel':'email'} maxLength={kind==='phone'?40:254} onChange={e=>updateArtisan(a.id,{[kind]:e.target.value})}/>
    </Field>;
  };
  const nameField=(a:ArtisanDraft,ai:number)=>{
    const id='v2-name-'+ai;
    return <Field id={id} label="Nom de votre artisan" error={fields[id]}><input {...describe(id,fields[id])} className={controlClass(fields[id])} value={a.name} maxLength={160} onChange={e=>updateArtisan(a.id,{name:e.target.value})} required/></Field>;
  };
  return <section className={creationScreen}>
    <CreationHeader title="J’ai déjà mon artisan" description="Trois réponses, et le suivi commence." onBack={onCancel} backLabel="Changer de parcours"/>
    <form className={creationForm} onSubmit={submit} noValidate>
      <div className="grid gap-5">
        <Field id="v2-title" label="Quels travaux ?" error={fields['v2-title']}><input {...describe('v2-title',fields['v2-title'])} className={controlClass(fields['v2-title'])} value={title} onChange={e=>{setTitle(e.target.value);setFields({});}} maxLength={200} required/></Field>
        <LocationPicker id="v2-place" place={place} onChange={setPlace} error={fields['v2-place']}/>
        {nameField(first,0)}
        <div className="grid gap-5 sm:grid-cols-2">{contactField(first,0,'phone')}{priceField(first,first.lots[0],0,0)}</div>
        <MoreDetails title="Ajouter des précisions" text="Métier, lots, autre artisan…">
          {artisans.map((a,ai)=><div key={a.id} className={cn('grid gap-4',ai>0&&'border-t border-deck-line pt-5')}>
            {ai>0&&<><div className="flex items-center justify-between gap-2"><h3 className="font-semibold text-ink">Autre artisan</h3><button type="button" className={secondaryAction} onClick={()=>setArtisans(rows=>rows.filter(x=>x.id!==a.id))}><Trash2 size={16}/>Retirer</button></div>{nameField(a,ai)}{contactField(a,ai,'phone')}</>}
            {contactField(a,ai,'email')}
            {a.lots.map((l,li)=><div key={l.id} className="grid gap-4 rounded-xl border border-deck-line p-3 sm:p-4">
              <div className="flex items-center justify-between gap-2"><h4 className="text-sm font-bold text-ink">{ai===0&&li===0?'Lot principal':'Lot supplémentaire'}</h4>{a.lots.length>1&&<button type="button" className={secondaryAction} onClick={()=>removeLot(a.id,l.id)}><Trash2 size={16}/>Retirer</button>}</div>
              <Field id={`v2-lot-${ai}-${li}`} label="Nom du lot" optional={ai===0&&li===0} error={fields[`v2-lot-${ai}-${li}`]}><input {...describe(`v2-lot-${ai}-${li}`,fields[`v2-lot-${ai}-${li}`])} className={controlClass(fields[`v2-lot-${ai}-${li}`])} value={l.title} placeholder={ai===0&&li===0?title:undefined} maxLength={200} onChange={e=>updateLot(a.id,l.id,{title:e.target.value})}/></Field>
              <Field id={`v2-trade-${ai}-${li}`} label="Métier" optional><select id={`v2-trade-${ai}-${li}`} className={controlClass()} value={l.tradeId} onChange={e=>updateLot(a.id,l.id,{tradeId:e.target.value})}><option value="">À préciser</option>{trades.map(t=><option key={t.id} value={t.id}>{t.name_fr}</option>)}</select></Field>
              {!(ai===0&&li===0)&&priceField(a,l,ai,li)}
            </div>)}
            <button type="button" className={cn(secondaryAction,'w-full sm:w-fit')} disabled={a.lots.length>=40} onClick={()=>addLot(a.id)}><Plus size={16}/>Ajouter un lot à cet artisan</button>
          </div>)}
          <button type="button" className={cn(secondaryAction,'w-full sm:w-fit')} disabled={artisans.length>=20} onClick={()=>setArtisans(rows=>[...rows,artisan()])}><Plus size={16}/>Ajouter un autre artisan</button>
        </MoreDetails>
      </div>
      {error&&<FormAlert>{error}</FormAlert>}
      <div className="mt-auto pt-6 sm:flex sm:justify-end"><button type="submit" className={cn(primaryAction,'w-full sm:w-auto')} disabled={saving} aria-busy={saving}>{saving?'Création…':'Commencer le suivi'}</button></div>
    </form>
  </section>;
}
