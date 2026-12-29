'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { BellRing, Plus, Store } from 'lucide-react';
import ProjectHero from '../project-tabs/ProjectHero';
import { StaffButton } from '../backoffice/PageChrome';
import { ActionDialog, Card, Input, ToolButton, dialogAction } from '../ui';
import { cn } from '../../lib/utils';
import { SUPPLIER_ACTIVITIES, activitiesLabel, activitiesOf, readSupplier, readZones, saveDepot, saveSupplier, type SupplierActivity, type SupplierDepot, type SupplierProfile, type Zone } from '../../lib/supplier';

const soft = 'text-[13px] leading-snug text-[#5E584F]';
const long = { sale: 'Vente de matériaux', rent: 'Location de matériel' } as const;
const toggle = <T,>(list: T[], item: T) => list.includes(item) ? list.filter(other => other !== item) : [...list, item];
const text = (problem: unknown) => problem instanceof Error ? problem.message : 'Action impossible. Réessayez.';

/** Mon dossier : ce qu'il fait, et ses dépôts avec les gouvernorats livrés. */
export default function SupplierFile() {
  const [profile, setProfile] = useState<SupplierProfile | null>(null);
  const [name, setName] = useState('');
  const [activities, setActivities] = useState<SupplierActivity[]>([]);
  const [depot, setDepot] = useState<SupplierDepot | 'new' | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const show = useCallback((next: SupplierProfile) => { setProfile(next); setName(next.businessName); setActivities(activitiesOf(next)); }, []);
  const load = useCallback(async () => { setMessage(null); try { show(await readSupplier()); } catch (problem) { setMessage({ ok: false, text: text(problem) }); } }, [show]);
  useEffect(() => { void load(); }, [load]);
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage(null);
    try { show(await saveSupplier(name.trim(), activities)); setMessage({ ok: true, text: 'Dossier mis à jour.' }); } catch (problem) { setMessage({ ok: false, text: text(problem) }); }
    setBusy(false);
  }
  const changed = profile && (name.trim() !== profile.businessName || activities.length !== activitiesOf(profile).length || activities.some(item => !activitiesOf(profile).includes(item)));
  const note = message && <p role={message.ok ? 'status' : 'alert'} className={`text-sm font-semibold ${message.ok ? 'text-emerald-800' : 'text-red-700'}`}>{message.text}</p>;
  return <section className="space-y-3.5" aria-labelledby="supplier-file-title">
    <ProjectHero slim as="h1" titleId="supplier-file-title" photo="/simulateur/mat-bois.webp" title="Mon dossier">{profile?.businessName}</ProjectHero>
    {!profile ? message ? <Card className="flex flex-wrap items-center justify-between gap-3 p-4">{note}<ToolButton onClick={() => void load()}>Réessayer</ToolButton></Card> : <div aria-busy="true" className="h-40 animate-pulse rounded-panel bg-black/[0.06]"><p role="status" className="sr-only">Chargement…</p></div>
      : <div className="grid items-start gap-3.5 lg:grid-cols-[1fr_1.7fr]">
        <Card className="p-4"><form onSubmit={save} className="space-y-2">
          <div><h2 className="text-lg font-bold tracking-tight text-ink">Mes activités</h2><p className={soft}>Votre espace montre seulement ce que vous cochez.</p></div>
          {SUPPLIER_ACTIVITIES.map(item => <label key={item.id} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold"><input type="checkbox" checked={activities.includes(item.id)} onChange={() => setActivities(now => toggle(now, item.id))} className="h-5 w-5 shrink-0 accent-vif" />{long[item.id]}</label>)}
          <label className="block text-sm font-semibold">Nom du magasin<Input className="mt-1.5 bg-white font-normal" value={name} maxLength={160} required autoComplete="organization" onChange={event => setName(event.target.value)} /></label>
          {(changed || busy) && <StaffButton disabled={busy || !activities.length || !name.trim()} className="max-sm:w-full">Enregistrer</StaffButton>}
          {note}
          <p className={cn(soft, 'flex items-start gap-2 border-t border-deck-line pt-3')}><BellRing size={16} className="mt-0.5 shrink-0" aria-hidden="true" />Vous êtes prévenu quand une demande arrive dans vos zones.</p>
        </form></Card>
        <Card className="p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 p-4 pb-3"><h2 className="text-lg font-bold tracking-tight text-ink">Mes dépôts</h2><ToolButton className="min-h-11" onClick={() => setDepot('new')}><Plus size={16} aria-hidden="true" />Ajouter un dépôt</ToolButton></div>
          {profile.depots.length ? <ul>{profile.depots.map(item => <li key={item.id} className="flex min-h-[52px] items-center justify-between gap-3 border-t border-deck-line px-4 py-2.5 text-sm">
            <span className="flex min-w-0 items-center gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-field bg-[#FFE3CF] text-vif"><Store size={20} aria-hidden="true" /></span><span className="min-w-0"><b className="block">{item.name}</b><span className={cn(soft, 'block')}><span>Livre à :</span> {item.zones.map(zone => zone.name).join(', ')}</span><span className={cn(soft, 'block')}>{activitiesLabel(item)}</span></span></span>
            <button type="button" aria-label={`Modifier ${item.name}`} onClick={() => setDepot(item)} className="min-h-11 shrink-0 text-sm font-semibold text-teal">Modifier</button></li>)}</ul>
            : <p className="border-t border-deck-line px-4 py-4 text-sm text-black/60">Aucun dépôt. Ajoutez-en un pour recevoir des demandes de prix.</p>}
        </Card>
      </div>}
    {depot && profile && <DepotDialog depot={depot === 'new' ? null : depot} activities={activitiesOf(profile)} onClose={() => setDepot(null)} onSaved={next => { show(next); setDepot(null); }} />}
  </section>;
}

function DepotDialog({ depot, activities, onClose, onSaved }: { depot: SupplierDepot | null; activities: SupplierActivity[]; onClose: () => void; onSaved: (next: SupplierProfile) => void }) {
  const [name, setName] = useState(depot?.name ?? '');
  const [address, setAddress] = useState(depot?.address ?? '');
  const [does, setDoes] = useState<SupplierActivity[]>(depot ? activitiesOf(depot) : activities);
  const [zones, setZones] = useState<string[]>(depot?.zones.map(zone => zone.id) ?? []);
  const [all, setAll] = useState<Zone[]>(depot?.zones ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { void readZones().then(setAll).catch(problem => setError(text(problem))); }, []);
  async function send(input: Parameters<typeof saveDepot>[0]) {
    setBusy(true); setError('');
    try { onSaved(await saveDepot(input)); } catch (problem) { setError(text(problem)); setBusy(false); }
  }
  const save = () => void send({ id: depot?.id, name: name.trim(), address: address.trim(), activities: does, zones });
  return <ActionDialog title={depot ? 'Modifier le dépôt' : 'Ajouter un dépôt'} busy={busy} onClose={onClose} actions={<>
    <button type="button" className={dialogAction.main} disabled={busy || !name.trim() || !zones.length || !does.length} onClick={save}>Enregistrer</button>
    <button type="button" className={dialogAction.back} disabled={busy} onClick={onClose}>Annuler</button></>}>
    <div className="space-y-3">
      <label className="block text-sm font-semibold">Nom du dépôt<Input className="mt-1.5 bg-white font-normal" value={name} maxLength={120} placeholder="Dépôt La Marsa" onChange={event => setName(event.target.value)} /></label>
      <label className="block text-sm font-semibold">Adresse <span className="font-normal text-ink/55">(facultatif)</span><Input className="mt-1.5 bg-white font-normal" value={address} maxLength={300} onChange={event => setAddress(event.target.value)} /></label>
      {(activities.length > 1 || does.some(item => !activities.includes(item))) && <fieldset className="flex flex-wrap gap-x-6"><legend className="sr-only">Activités de ce dépôt</legend>{SUPPLIER_ACTIVITIES.map(item => <label key={item.id} className="inline-flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-semibold"><input type="checkbox" checked={does.includes(item.id)} onChange={() => setDoes(now => toggle(now, item.id))} className="h-5 w-5 accent-vif" />{item.label}</label>)}</fieldset>}
      <fieldset><legend className="text-sm font-semibold">Vous livrez dans</legend><div className="mt-1 grid max-h-52 grid-cols-2 gap-x-3 overflow-y-auto rounded-field border border-deck-line px-3 py-1 sm:grid-cols-3">{all.map(zone => <label key={zone.id} className="flex min-h-10 cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={zones.includes(zone.id)} onChange={() => setZones(now => toggle(now, zone.id))} className="h-4 w-4 shrink-0 accent-vif" />{zone.name}</label>)}</div></fieldset>
      {depot && <button type="button" disabled={busy} onClick={() => void send({ id: depot.id, closed: true })} className="min-h-10 text-sm font-semibold text-red-700">Retirer ce dépôt</button>}
      {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
    </div></ActionDialog>;
}
