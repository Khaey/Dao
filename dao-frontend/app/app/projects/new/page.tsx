'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { ArrowRight, Plus, Search, Trash2, Users, Wand2, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '../../../../lib/supabase-browser';
import { fetchMySettings } from '../../../../lib/settings';
import CollaborativeProjectForm from '../../../../components/CollaborativeProjectForm';
import { useKeptInput } from '../../../../lib/i18n/keep-input';
import { cn } from '../../../../lib/utils';
import type { Place } from '../../../../../dao-backend/src/territory/locate';
import { ProjectProfileFields } from '../../../../components/project-profile/ProjectProfile';
import { ErrorPanel } from '../_components/ProjectUi';
import ClientTeamProjectForm from './_components/ClientTeamProjectForm';
import ClientTeamV2Form from './_components/ClientTeamV2Form';
import { LocationPicker, placePrecision } from './_components/LocationPicker';
import { controlClass, CreationHeader, describe, Field, focusField, FormAlert, formatTnd, MoreDetails, CreateAction, creationForm, creationScreen } from './_components/CreationUi';

type Trade = { id: string; name_fr: string };
type LotDraft = { key: number; tradeId: string; title: string; scope: string; budget: string };
type FieldErrors = Record<string, string>;
const moneyToMillimes = (value: string) => value ? Math.round(Number(value) * 1000) : null;
const types = { construction: 'Construction', renovation: 'Rénovation', repair: 'Réparation', extension: 'Extension', other: 'Autre' };

const choiceCard = 'group flex h-full items-center gap-4 rounded-panel border border-deck-line bg-deck-card p-4 text-left transition hover:border-vif focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal md:flex-col md:items-start md:p-6';
function ChoiceContent({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text: string }) {
  return <>
    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal/10 text-teal"><Icon size={20} aria-hidden="true" /></span>
    <span className="min-w-0 flex-1"><span className="block text-lg font-bold leading-snug text-ink">{title}</span><span className="mt-1 block text-sm text-ink/70">{text}</span></span>
    <ArrowRight size={18} aria-hidden="true" className="shrink-0 text-teal transition group-hover:translate-x-0.5 motion-reduce:transition-none" />
  </>;
}

export default function NewProject() {
  const [ready, setReady] = useState(false);
  const [contractor, setContractor] = useState(false);
  const [client, setClient] = useState(false);
  const [keptMode, keepMode] = useKeptInput<{ mode: 'marketplace' | 'existing' | '' }>('chantier');
  const [mode, setMode] = useState(keptMode.mode ?? '');
  keepMode({ mode });
  // #577 — entrée « Avec l'assistant » pilotable dans Settings (client.project_assistant, activée par défaut).
  // La base refuse de toute façon un nouveau brouillon d'assistant si la capacité est coupée.
  const [assistantEnabled, setAssistantEnabled] = useState(true);
  const [existingTeamV2Enabled, setExistingTeamV2Enabled] = useState(false);
  useEffect(() => { void (async () => {
    const { data } = await supabaseBrowser().auth.getSession();
    if (data.session) {
      const { data: roles } = await supabaseBrowser().from('user_roles').select('role').eq('user_id', data.session.user.id);
      const isClient = Boolean(roles?.some(row => row.role === 'client'));
      const isContractor = Boolean(roles?.some(row => row.role === 'contractor'));
      setClient(isClient); setContractor(isContractor && !isClient);
      if (isClient) {
        const settings = await fetchMySettings('client').catch(() => null);
        const entry = settings?.settings['client.project_assistant'];
        setAssistantEnabled(!entry || (entry.value !== false && entry.state !== 'unavailable'));
        const teamV2 = settings?.settings['client.existing_team_notebook'];
        setExistingTeamV2Enabled(teamV2?.value === true && teamV2.state === 'available');
      }
    }
    setReady(true);
  })(); }, []);
  if (!ready) return <div aria-busy="true" className="mx-auto max-w-3xl space-y-6"><span className="sr-only">Chargement…</span><div className="h-5 w-28 animate-pulse rounded bg-ink/[0.07]" /><div className="h-9 w-2/3 animate-pulse rounded bg-ink/[0.08]" /><div className="grid gap-4 sm:grid-cols-2">{[0, 1].map(item => <div key={item} className="h-56 animate-pulse rounded-2xl border border-black/[0.04] bg-white" />)}</div></div>;
  if (contractor) return <CollaborativeProjectForm contractor />;
  if (!client) return <div className="mx-auto max-w-3xl"><ErrorPanel title="Création indisponible" message="Un compte client ou artisan est nécessaire pour créer un chantier." backHref="/app/projects" /></div>;
  if (mode === 'marketplace') return <MarketplaceProjectForm onCancel={() => setMode('')} />;
  if (mode === 'existing') return existingTeamV2Enabled ? <ClientTeamV2Form onCancel={() => setMode('')} /> : <ClientTeamProjectForm onCancel={() => setMode('')} />;
  const choices = [
    { id: 'marketplace' as const, icon: Search, title: 'Je cherche des professionnels', text: 'Décrivez vos travaux et recevez des offres.' },
    { id: 'existing' as const, icon: Users, title: existingTeamV2Enabled ? 'J’ai déjà mon artisan' : 'J’ai déjà mes artisans / entreprises', text: existingTeamV2Enabled ? 'Commencez seul, invitez vos artisans quand vous voulez.' : 'Invitez-les et suivez vos travaux ensemble.' },
  ];
  return <section className="mx-auto max-w-4xl space-y-4">
    <CreationHeader backHref="/app/projects" title="Nouveau chantier" description="Comment voulez-vous démarrer ? Vous pourrez tout compléter ensuite." />
    <div className={cn('grid gap-4', assistantEnabled ? 'md:grid-cols-3' : 'md:grid-cols-2')}>
      {assistantEnabled && <Link href="/app/projects/new/assistant" data-testid="entry-assistant" className={choiceCard}><ChoiceContent icon={Wand2} title="Avec l’assistant" text="Quelques questions simples, une à la fois." /></Link>}
      {choices.map(choice => <button key={choice.id} type="button" data-testid={`entry-${choice.id}`} onClick={() => setMode(choice.id)} className={choiceCard}><ChoiceContent {...choice} /></button>)}
    </div>
  </section>;
}

const lotLink = 'mt-1.5 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-teal hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal';
/**
 * Création en un seul écran (Ahmed, 27/12/2026) : quels travaux, où, et c'est créé. Le reste est facultatif et replié.
 */
function MarketplaceProjectForm({ onCancel }: { onCancel: () => void }) {
  const router = useRouter();
  const [kept, keep] = useKeptInput<{ form: Record<'title' | 'description' | 'type' | 'usage' | 'scale' | 'surface' | 'budget' | 'date' | 'endDate' | 'address', string>; place: Place | null; dated: boolean; trade: string; lots: LotDraft[]; creationId: string }>('chantier-offres');
  const [form, setForm] = useState(kept.form ?? { title: '', description: '', type: 'other', usage: 'unspecified', scale: 'unspecified', surface: '', budget: '', date: '', endDate: '', address: '' });
  const [place, setPlace] = useState<Place | null>(kept.place ?? null);
  const [error, setError] = useState(''); const [fieldErrors, setFieldErrors] = useState<FieldErrors>({}); const [saving, setSaving] = useState(false);
  // Règle d'Ahmed (25/12/2026) : lots saisis = ceux-là ; aucun lot saisi = D.A.O. crée le premier depuis le projet.
  const [dated, setDated] = useState(kept.dated ?? false);
  const [trades, setTrades] = useState<Trade[]>([]); const [trade, setTrade] = useState(kept.trade ?? '');
  const [lots, setLots] = useState<LotDraft[]>(kept.lots ?? []); const nextLotKey = useRef(Math.max(0, ...lots.map(lot => lot.key)) + 1);
  const newLot = (tradeId = ''): LotDraft => ({ key: nextLotKey.current++, tradeId, title: '', scope: '', budget: '' });
  const updateLot = (key: number, patch: Partial<LotDraft>) => { setError(''); setLots(current => current.map(lot => lot.key === key ? { ...lot, ...patch } : lot)); setFieldErrors(current => { const next = { ...current }; for (const field of Object.keys(patch)) delete next[`lot-${key}-${field}`]; return next; }); };
  const removeLot = (key: number) => { setError(''); setLots(current => current.filter(lot => lot.key !== key)); };
  // Un seul identifiant par formulaire : une nouvelle tentative retrouve le chantier déjà créé, sans doublon.
  const creationId = useRef(kept.creationId ?? '');
  keep({ form, place, dated, trade, lots, creationId: creationId.current });
  const update = (key: keyof typeof form, value: string) => { setError(''); setForm(current => ({ ...current, [key]: value })); setFieldErrors(current => { const next = { ...current }; delete next[key]; if (key === 'date') delete next.endDate; return next; }); };
  useEffect(() => { void (async () => { const { data } = await supabaseBrowser().from('trades').select('id,name_fr').eq('active', true).order('name_fr'); setTrades(data ?? []); })(); }, []);
  const fieldIds: Record<string, string> = { title: 'project-title', place: 'project-place', surface: 'project-surface', budget: 'project-budget', endDate: 'project-end' };

  function validate() {
    const fields: FieldErrors = {};
    if (!form.title.trim()) fields.title = 'Écrivez les travaux que vous voulez faire.';
    if (!place) fields.place = 'Indiquez où est le chantier.';
    lots.forEach((lot, index) => {
      if (!lot.tradeId) fields[`lot-${lot.key}-tradeId`] = `Choisissez le métier du lot ${index + 1}.`;
      if (lot.budget && !(Number(lot.budget) >= 0)) fields[`lot-${lot.key}-budget`] = `Le budget du lot ${index + 1} doit être un montant positif.`;
    });
    if (form.budget && !(Number(form.budget) >= 0)) fields.budget = 'Le budget doit être un montant positif.';
    if (form.date && form.endDate && form.endDate < form.date) fields.endDate = 'La date de fin doit être postérieure ou égale à la date de début.';
    if (form.surface && !(Number(form.surface) > 0)) fields.surface = 'La surface doit être supérieure à 0.';
    setFieldErrors(fields);
    const first = Object.keys(fields)[0];
    setError(first ? fields[first] : '');
    if (first) focusField(fieldIds[first] ?? first);
    return !first;
  }
  async function submit(event: FormEvent) {
    event.preventDefault(); if (saving || !validate() || !place) return;
    setSaving(true); setError('');
    try {
      const { data } = await supabaseBrowser().auth.getSession(); if (!data.session) { router.push('/auth/login'); return; }
      const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session.access_token}` };
      creationId.current ||= crypto.randomUUID();
      // Chantier, précision d'adresse privée et lots : une seule opération côté serveur (tout ou rien).
      const created = await fetch('/api/projects', { method: 'POST', headers, body: JSON.stringify({
        creation_id: creationId.current, title: form.title.trim(), description: form.description.trim(),
        project_type: form.type, usage_code: form.usage, scale_code: form.scale, surface_m2: form.surface ? Number(form.surface) : null,
        desired_start_date: form.date || null, desired_end_date: form.endDate || null, indicative_budget_millimes: moneyToMillimes(form.budget),
        governorate_id: place.governorateId, delegation_id: place.delegationId ?? null, locality_id: place.localityId ?? null,
        exact_address: [form.address.trim(), placePrecision(place)].filter(Boolean).join(', ') || null, trade_id: trade || null,
        lots: lots.map(lot => ({ trade_id: lot.tradeId, title: lot.title.trim(), scope: lot.scope.trim(), budget_millimes: moneyToMillimes(lot.budget) })),
      }) });
      const payload = await created.json().catch(() => ({}));
      if (!created.ok || !payload.data?.id) { setError(payload.error || 'Impossible de créer le projet.'); setSaving(false); return; }
      router.push(`/app/projects/${payload.data.id}`);
    } catch {
      setError('La connexion a été interrompue. Réessayez : aucun doublon ne sera créé.');
      setSaving(false);
    }
  }
  const budgetHint = form.budget && !fieldErrors.budget ? formatTnd(form.budget) || undefined : undefined;
  const tradeName = (id: string) => trades.find(item => item.id === id)?.name_fr ?? 'Plusieurs métiers ou à préciser';

  return <section className={creationScreen}>
    <CreationHeader title="Nouveau chantier" description="Deux réponses suffisent. Vous pourrez tout compléter ensuite." onBack={onCancel} backLabel="Changer de parcours" />
    <form noValidate onSubmit={event => void submit(event)} className={creationForm}>
      <div className="grid gap-6">
        <Field id="project-title" label="Quels travaux voulez-vous faire ?" error={fieldErrors.title}><input {...describe('project-title', fieldErrors.title)} className={controlClass(fieldErrors.title)} required maxLength={200} value={form.title} onChange={event => update('title', event.target.value)} placeholder="Ex. Refaire la salle de bain" /></Field>
        <LocationPicker id="project-place" place={place} error={fieldErrors.place} onChange={next => { setPlace(next); setError(''); setFieldErrors(({ place: _, ...rest }) => rest); }} />
        <MoreDetails title="Ajouter des précisions" text="Métier, budget, dates, adresse, surface…">
            <Field id="project-description" label="Description" optional hint="Le besoin global, les pièces concernées ou vos priorités."><textarea {...describe('project-description', undefined, 'x')} aria-label="Description" className={cn(controlClass(), 'min-h-32 resize-y')} value={form.description} onChange={event => update('description', event.target.value)} placeholder="Décrivez le besoin global, les pièces concernées ou vos priorités." /></Field>
            {lots.length === 0 ? <div><Field id="project-trade" label="Métier recherché" optional hint="Vous ne savez pas ? Laissez ce choix : vous pourrez préciser plus tard.">
              <select {...describe('project-trade', undefined, 'x')} aria-label="Métier recherché" className={controlClass()} value={trade} onChange={event => setTrade(event.target.value)}><option value="">Plusieurs métiers ou je ne sais pas</option>{trades.map(item => <option key={item.id} value={item.id}>{item.name_fr}</option>)}</select>
            </Field>
              <button type="button" className={lotLink} onClick={() => setLots([newLot(trade), newLot()])}><Plus size={15} aria-hidden="true" />Séparer les travaux en plusieurs lots</button></div> : <fieldset className="min-w-0 space-y-3" data-testid="project-lots">
              <legend className="text-sm font-semibold text-ink">Lots de travaux</legend>
              <p className="text-xs leading-relaxed text-ink/65">Un lot par métier. Seul le métier est nécessaire.</p>
              {lots.map((lot, index) => { const id = (field: string) => `lot-${lot.key}-${field}`; return <div key={lot.key} className="grid gap-4 rounded-xl border border-black/[0.08] p-4 sm:grid-cols-2">
                <div className="flex items-center justify-between sm:col-span-2"><p className="text-sm font-bold text-ink">Lot {index + 1}</p><button type="button" aria-label={`Retirer le lot ${index + 1}`} title="Retirer" className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-red-700 hover:bg-red-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-600" onClick={() => removeLot(lot.key)}><Trash2 size={16} aria-hidden="true" /></button></div>
                <Field id={id('tradeId')} label="Métier" error={fieldErrors[id('tradeId')]}><select {...describe(id('tradeId'), fieldErrors[id('tradeId')])} aria-label={`Métier du lot ${index + 1}`} className={controlClass(fieldErrors[id('tradeId')])} value={lot.tradeId} onChange={event => updateLot(lot.key, { tradeId: event.target.value })}><option value="">Choisir…</option>{trades.map(item => <option key={item.id} value={item.id}>{item.name_fr}</option>)}</select></Field>
                <Field id={id('title')} label="Nom du lot" optional><input id={id('title')} aria-label={`Nom du lot ${index + 1}`} className={controlClass()} maxLength={200} value={lot.title} onChange={event => updateLot(lot.key, { title: event.target.value })} placeholder={lot.tradeId ? tradeName(lot.tradeId) : 'Ex. Plomberie'} /></Field>
                <Field id={id('scope')} label="Travaux à faire" optional><textarea id={id('scope')} aria-label={`Travaux à faire du lot ${index + 1}`} rows={2} className={cn(controlClass(), 'resize-y')} value={lot.scope} onChange={event => updateLot(lot.key, { scope: event.target.value })} /></Field>
                <Field id={id('budget')} label="Budget (TND)" optional error={fieldErrors[id('budget')]}><input {...describe(id('budget'), fieldErrors[id('budget')])} aria-label={`Budget du lot ${index + 1} (TND)`} className={controlClass(fieldErrors[id('budget')])} type="number" inputMode="decimal" min="0" step="0.001" value={lot.budget} onChange={event => updateLot(lot.key, { budget: event.target.value })} /></Field>
              </div>; })}
              <button type="button" className={lotLink} onClick={() => setLots(current => [...current, newLot()])}><Plus size={15} aria-hidden="true" />Ajouter un lot</button>
            </fieldset>}
            <Field id="project-budget" label="Budget indicatif (TND)" optional error={fieldErrors.budget} hint={budgetHint}><input {...describe('project-budget', fieldErrors.budget, budgetHint)} aria-label="Budget indicatif (TND)" className={controlClass(fieldErrors.budget)} type="number" inputMode="decimal" min="0" step="0.001" value={form.budget} onChange={event => update('budget', event.target.value)} placeholder="150000" /></Field>
            <fieldset><legend className="text-sm font-semibold text-ink">Quand souhaitez-vous les travaux ?</legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">{([[false, 'Dès que possible', 'Les professionnels proposent leurs dates.'], [true, 'À des dates précises', 'Vous indiquez un début et, si vous voulez, une fin.']] as const).map(([value, label, text]) => <label key={label} className={cn('flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border p-3.5', dated === value ? 'border-vif bg-deck-open' : 'border-black/[0.08]')}><input type="radio" name="project-when" className="mt-0.5 h-4 w-4 shrink-0 accent-vif" checked={dated === value} onChange={() => { setDated(value); if (!value) { setForm(current => ({ ...current, date: '', endDate: '' })); setFieldErrors(({ endDate: _, ...rest }) => rest); setError(''); } }} /><span><span className="block text-sm font-semibold text-ink">{label}</span><span className="mt-0.5 block text-xs text-ink/65">{text}</span></span></label>)}</div>
            </fieldset>
            {dated && <div className="grid gap-5 sm:grid-cols-2"><Field id="project-start" label="Début souhaité"><input {...describe('project-start')} aria-label="Début souhaité" className={controlClass()} type="date" value={form.date} onChange={event => update('date', event.target.value)} /></Field>
            <Field id="project-end" label="Fin souhaitée" optional error={fieldErrors.endDate}><input {...describe('project-end', fieldErrors.endDate)} aria-label="Fin souhaitée" className={controlClass(fieldErrors.endDate)} type="date" min={form.date || undefined} value={form.endDate} onChange={event => update('endDate', event.target.value)} /></Field></div>}
            <Field id="project-address" label="Quartier ou adresse précise" optional hint="Information privée : réservée aux participants autorisés, jamais affichée sur l’annonce publique."><input {...describe('project-address', undefined, 'x')} aria-label="Quartier ou adresse précise" className={controlClass()} maxLength={300} autoComplete="street-address" value={form.address} onChange={event => update('address', event.target.value)} placeholder="Ex. Sahloul 3, près de la mosquée" /></Field>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="project-type" label="Type de travaux"><select id="project-type" aria-label="Type de travaux" className={controlClass()} value={form.type} onChange={event => update('type', event.target.value)}>{Object.entries(types).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
              <Field id="project-surface" label="Surface (m²)" optional error={fieldErrors.surface}><input {...describe('project-surface', fieldErrors.surface)} aria-label="Surface (m²)" className={controlClass(fieldErrors.surface)} type="number" inputMode="decimal" min="1" value={form.surface} onChange={event => update('surface', event.target.value)} placeholder="180" /></Field>
            </div>
            <ProjectProfileFields idPrefix="project" usage={form.usage} scale={form.scale} onChange={next => setForm(current => ({ ...current, usage: next.usageCode, scale: next.scaleCode }))} />
        </MoreDetails>
      </div>
      {error && <FormAlert>{error}</FormAlert>}
      <CreateAction busy={saving} />
    </form>
  </section>;
}
