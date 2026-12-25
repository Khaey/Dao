'use client';

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Building2, CalendarDays, Info, MapPin, PenLine, Plus, Search, Trash2, Users, Wallet, Wand2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '../../../../lib/supabase-browser';
import { fetchMySettings } from '../../../../lib/settings';
import CollaborativeProjectForm from '../../../../components/CollaborativeProjectForm';
import { cn } from '../../../../lib/utils';
import { projectScaleLabel, projectUsageLabel } from '../../../../../dao-backend/src/project-profile/contract';
import { ProjectProfileFields } from '../../../../components/project-profile/ProjectProfile';
import { ErrorPanel } from '../_components/ProjectUi';
import ClientTeamProjectForm from './_components/ClientTeamProjectForm';
import { controlClass, CreationHeader, describe, Field, FormAlert, formatDay, formatTnd, Panel, StepActions, Stepper, SummaryBlock } from './_components/CreationUi';

type Territory = { id: string; name_fr: string; governorate_id?: string; delegation_id?: string };
type Trade = { id: string; name_fr: string };
type LotDraft = { key: number; tradeId: string; title: string; scope: string; budget: string };
type FieldErrors = Record<string, string>;
const moneyToMillimes = (value: string) => value ? Math.round(Number(value) * 1000) : null;
const types = { construction: 'Construction', renovation: 'Rénovation', repair: 'Réparation', extension: 'Extension', other: 'Autre' };

export default function NewProject() {
  const [ready, setReady] = useState(false);
  const [contractor, setContractor] = useState(false);
  const [client, setClient] = useState(false);
  const [mode, setMode] = useState<'marketplace' | 'existing' | ''>('');
  // #577 — entrée « Avec l'assistant » pilotable dans Settings (client.project_assistant, activée par défaut).
  // La base refuse de toute façon un nouveau brouillon d'assistant si la capacité est coupée.
  const [assistantEnabled, setAssistantEnabled] = useState(true);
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
      }
    }
    setReady(true);
  })(); }, []);
  if (!ready) return <div aria-busy="true" className="mx-auto max-w-3xl space-y-6"><span className="sr-only">Chargement…</span><div className="h-5 w-28 animate-pulse rounded bg-ink/[0.07]" /><div className="h-9 w-2/3 animate-pulse rounded bg-ink/[0.08]" /><div className="grid gap-4 sm:grid-cols-2">{[0, 1].map(item => <div key={item} className="h-56 animate-pulse rounded-2xl border border-black/[0.04] bg-white" />)}</div></div>;
  if (contractor) return <CollaborativeProjectForm contractor />;
  if (!client) return <div className="mx-auto max-w-3xl"><ErrorPanel title="Création indisponible" message="Un compte client ou artisan est nécessaire pour créer un chantier." backHref="/app/projects" /></div>;
  if (mode === 'marketplace') return <MarketplaceProjectForm onCancel={() => setMode('')} />;
  if (mode === 'existing') return <ClientTeamProjectForm onCancel={() => setMode('')} />;
  const choices = [
    { id: 'marketplace' as const, icon: Search, title: 'Je cherche des professionnels', text: 'Préparer un DAO pour recevoir des offres.', steps: ['Décrivez le chantier et sa localisation', 'Choisissez le métier recherché', 'D.A.O. relit le dossier avant publication'] },
    { id: 'existing' as const, icon: Users, title: 'J’ai déjà mes artisans / entreprises', text: 'Inviter mon équipe et suivre mes travaux.', steps: ['Décrivez le chantier et son avancement', 'Un lot principal par artisan', 'Chaque artisan reçoit son lien d’invitation'] },
  ];
  return <section className="mx-auto max-w-4xl space-y-4">
    <CreationHeader backHref="/app/projects" title="Nouveau chantier" description="Comment souhaitez-vous démarrer ? Vous pourrez compléter le chantier à tout moment après sa création." />
    <div className={cn('grid gap-4', assistantEnabled && 'md:grid-cols-2')}>
      {assistantEnabled && <Link href="/app/projects/new/assistant" data-testid="entry-assistant" className="group flex flex-col gap-3 rounded-2xl border border-teal/30 bg-teal/5 p-5 transition hover:border-teal/60 hover:bg-teal/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal sm:p-6">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal text-white"><Wand2 size={20} aria-hidden="true" /></span>
        <span className="block text-lg font-bold leading-snug text-ink">Avec l’assistant</span>
        <span className="block text-sm text-ink/70">Quelques questions simples, une à la fois, ou votre description libre : l’assistant propose les lots et ouvrages, vous corrigez, puis vous créez le chantier.</span>
        <span aria-hidden="true" className="mt-auto inline-flex items-center gap-1.5 pt-2 text-sm font-semibold text-teal">Commencer avec l’assistant<ArrowRight size={15} className="transition group-hover:translate-x-0.5 motion-reduce:transition-none" /></span>
      </Link>}
      <a href="#creer-manuellement" data-testid="entry-manual" className="group flex flex-col gap-3 rounded-2xl border border-black/[0.08] bg-white p-5 transition hover:border-teal/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal sm:p-6">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal/10 text-teal"><PenLine size={20} aria-hidden="true" /></span>
        <span className="block text-lg font-bold leading-snug text-ink">Créer manuellement</span>
        <span className="block text-sm text-ink/70">Vous saisissez vous-même le chantier, ses lots, sous-lots facultatifs et ouvrages. Toujours disponible.</span>
        <span aria-hidden="true" className="mt-auto inline-flex items-center gap-1.5 pt-2 text-sm font-semibold text-teal">Choisir ci-dessous<ArrowRight size={15} className="rotate-90" /></span>
      </a>
    </div>
    <h2 id="creer-manuellement" className="scroll-mt-24 text-lg font-bold text-ink">Créer manuellement</h2>
    <div className="grid gap-4 md:grid-cols-2">{choices.map(choice => { const Icon = choice.icon; return <button key={choice.id} type="button" onClick={() => setMode(choice.id)} className="group flex h-full flex-col rounded-2xl border border-black/[0.08] bg-white p-5 text-left shadow-[0_1px_2px_rgba(23,32,42,0.04)] transition hover:-translate-y-0.5 hover:border-teal/50 hover:shadow-[0_12px_30px_rgba(23,32,42,0.08)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:p-6">
      <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal/10 text-teal"><Icon size={20} aria-hidden="true" /></span>
      <span className="mt-4 block text-lg font-bold leading-snug text-ink">{choice.title}</span>
      <span className="mt-1.5 block text-sm text-ink/70">{choice.text}</span>
      <span className="mt-5 block border-t border-black/[0.06] pt-4">{choice.steps.map((step, index) => <span key={step} className="mt-2 flex items-start gap-2.5 text-sm text-ink/80 first:mt-0"><span aria-hidden="true" className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sand text-[11px] font-bold text-ink/70">{index + 1}</span>{step}</span>)}</span>
      <span aria-hidden="true" className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-teal">Commencer<ArrowRight size={15} className="transition group-hover:translate-x-0.5 motion-reduce:transition-none" /></span>
    </button>; })}</div>
  </section>;
}

const lotLink = 'mt-1.5 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-teal hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal';
const marketplaceSteps = ['Projet', 'Localisation', 'Budget', 'Vérification'];
const stepTitles = ['Décrivez le projet', 'Situez le chantier', 'Budget et calendrier', 'Vérifiez les informations'];
const stepDescriptions = ['Un titre clair aide les professionnels à comprendre votre besoin.', 'La localisation publique sera limitée au territoire. L’adresse exacte se complète ensuite dans le projet privé.', 'Le budget est indicatif et exprimé en dinars tunisiens. Vous pourrez le préciser lot par lot.', 'Relisez votre dossier. Vous pourrez tout modifier et ajouter des documents ensuite.'];

function MarketplaceProjectForm({ onCancel }: { onCancel: () => void }) {
  const router = useRouter(); const panelRef = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(1);
  const [form, setForm] = useState({ title: '', description: '', type: 'renovation', usage: 'unspecified', scale: 'unspecified', surface: '', budget: '', date: '', endDate: '', governorate: '', delegation: '', locality: '', address: '' });
  const [governorates, setGovernorates] = useState<Territory[]>([]); const [delegations, setDelegations] = useState<Territory[]>([]); const [localities, setLocalities] = useState<Territory[]>([]);
  const [territoryError, setTerritoryError] = useState(false);
  const [error, setError] = useState(''); const [fieldErrors, setFieldErrors] = useState<FieldErrors>({}); const [saving, setSaving] = useState(false);
  // Règle d'Ahmed (25/12/2026) : lots saisis = ceux-là ; aucun lot saisi = D.A.O. crée le premier depuis le projet.
  const [trades, setTrades] = useState<Trade[]>([]); const [trade, setTrade] = useState('');
  const [lots, setLots] = useState<LotDraft[]>([]); const nextLotKey = useRef(1);
  const newLot = (tradeId = ''): LotDraft => ({ key: nextLotKey.current++, tradeId, title: '', scope: '', budget: '' });
  const updateLot = (key: number, patch: Partial<LotDraft>) => { setError(''); setLots(current => current.map(lot => lot.key === key ? { ...lot, ...patch } : lot)); setFieldErrors(current => { const next = { ...current }; for (const field of Object.keys(patch)) delete next[`lot-${key}-${field}`]; return next; }); };
  const removeLot = (key: number) => { setError(''); setLots(current => current.filter(lot => lot.key !== key)); };
  // Un seul identifiant par formulaire : une nouvelle tentative retrouve le chantier déjà créé, sans doublon.
  const creationId = useRef('');
  const update = (key: keyof typeof form, value: string) => { setForm(current => ({ ...current, [key]: value, ...(key === 'governorate' ? { delegation: '', locality: '' } : {}), ...(key === 'delegation' ? { locality: '' } : {}) })); setFieldErrors(current => { const next = { ...current }; delete next[key]; if (key === 'date') delete next.endDate; return next; }); };
  useEffect(() => { void (async () => { const { data, error: loadError } = await supabaseBrowser().from('governorates').select('id,name_fr').order('name_fr'); setGovernorates(data ?? []); setTerritoryError(Boolean(loadError)); })(); }, []);
  useEffect(() => { void (async () => { const { data } = await supabaseBrowser().from('trades').select('id,name_fr').eq('active', true).order('name_fr'); setTrades(data ?? []); })(); }, []);
  useEffect(() => { if (!form.governorate) { setDelegations([]); return; } void (async () => { const { data } = await supabaseBrowser().from('delegations').select('id,name_fr,governorate_id').eq('governorate_id', form.governorate).order('name_fr'); setDelegations(data ?? []); })(); }, [form.governorate]);
  useEffect(() => { if (!form.delegation) { setLocalities([]); return; } void (async () => { const { data } = await supabaseBrowser().from('localities').select('id,name_fr,delegation_id').eq('delegation_id', form.delegation).order('name_fr'); setLocalities(data ?? []); })(); }, [form.delegation]);
  const firstStepRender = useRef(true);
  // On step change (not on first display), bring the new step to the top so mobile users see its title.
  useEffect(() => { if (firstStepRender.current) { firstStepRender.current = false; return; } panelRef.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }, [step]);
  const selected = useMemo(() => ({ governorate: governorates.find(item => item.id === form.governorate)?.name_fr, delegation: delegations.find(item => item.id === form.delegation)?.name_fr, locality: localities.find(item => item.id === form.locality)?.name_fr }), [delegations, form.delegation, form.governorate, form.locality, governorates, localities]);
  const fieldIds: Record<string, string> = { title: 'project-title', surface: 'project-surface', governorate: 'project-governorate', budget: 'project-budget', endDate: 'project-end' };

  /** Validates every step up to `nextStep - 1`; the summary message keeps the wording used before (E2E). */
  function validate(nextStep: number) {
    setError(''); const fields: FieldErrors = {}; let message = '';
    const set = (key: string, text: string, summary = text) => { fields[key] = text; if (!message) message = summary; };
    if (nextStep >= 2 && !form.title.trim()) set('title', 'Indiquez un titre pour le projet.', 'Ajoutez un titre pour votre projet.');
    if (nextStep >= 2 && form.surface && !(Number(form.surface) > 0)) set('surface', 'La surface doit être supérieure à 0.');
    if (nextStep >= 2) lots.forEach((lot, index) => {
      if (!lot.tradeId) set(`lot-${lot.key}-tradeId`, `Choisissez le métier du lot ${index + 1}.`);
      if (lot.budget && !(Number(lot.budget) >= 0)) set(`lot-${lot.key}-budget`, `Le budget du lot ${index + 1} doit être un montant positif.`);
    });
    if (nextStep >= 3 && !form.governorate) set('governorate', 'Choisissez le gouvernorat du chantier.', 'Choisissez au moins un gouvernorat.');
    if (nextStep >= 4 && form.budget && !(Number(form.budget) >= 0)) set('budget', 'Le budget doit être un montant positif.');
    if (form.date && form.endDate && form.endDate < form.date) set('endDate', 'Choisissez une date de fin égale ou postérieure au début.', 'La date de fin doit être postérieure ou égale à la date de début.');
    setFieldErrors(fields);
    if (message) { setError(message); const first = Object.keys(fields)[0]; window.setTimeout(() => document.getElementById(fieldIds[first] ?? first)?.focus(), 0); return false; }
    return true;
  }
  function next() { if (validate(step + 1)) setStep(value => Math.min(4, value + 1)); }
  function previous() { setError(''); setFieldErrors({}); setStep(value => value - 1); }
  async function submit(event: FormEvent) {
    event.preventDefault(); if (saving || !validate(4)) return;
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
        governorate_id: form.governorate, delegation_id: form.delegation || null, locality_id: form.locality || null,
        exact_address: form.address.trim() || null, trade_id: trade || null,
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
  const location = [selected.governorate, selected.delegation, selected.locality].filter(Boolean).join(' · ');
  const tradeName = (id: string) => trades.find(item => item.id === id)?.name_fr ?? 'Plusieurs métiers ou à préciser';
  const icons = [Building2, MapPin, Wallet, Info];
  const StepIcon = icons[step - 1];

  return <section className="mx-auto max-w-3xl space-y-6">
    <CreationHeader title="Préparons votre chantier" description="Quelques étapes simples pour créer un dossier clair, prêt à recevoir des offres." onBack={step === 1 ? onCancel : undefined} backLabel="Changer de parcours" />
    <Stepper steps={marketplaceSteps} current={step - 1} />
    <div ref={panelRef} className="scroll-mt-24">
      <form noValidate onSubmit={event => { if (step < 4) { event.preventDefault(); next(); return; } void submit(event); }}>
        <Panel title={stepTitles[step - 1]} description={step === 4 ? stepDescriptions[3] : undefined}>
          {step !== 4 && <div className="mb-5 flex items-start gap-3 rounded-xl bg-sand/80 p-4 text-sm text-ink/75"><StepIcon size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-teal" /><p>{stepDescriptions[step - 1]}</p></div>}
          {step === 1 && <div className="grid gap-5">
            <Field id="project-title" label="Titre du projet" error={fieldErrors.title}><input {...describe('project-title', fieldErrors.title)} aria-label="Titre du projet" className={controlClass(fieldErrors.title)} required maxLength={200} value={form.title} onChange={event => update('title', event.target.value)} placeholder="Ex. Maison S+3 à Sahloul" /></Field>
            <Field id="project-description" label="Description" optional hint="Le besoin global, les pièces concernées ou vos priorités."><textarea {...describe('project-description', undefined, 'x')} aria-label="Description" className={cn(controlClass(), 'min-h-32 resize-y')} value={form.description} onChange={event => update('description', event.target.value)} placeholder="Décrivez le besoin global, les pièces concernées ou vos priorités." /></Field>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="project-type" label="Type de projet"><select id="project-type" aria-label="Type de projet" className={controlClass()} value={form.type} onChange={event => update('type', event.target.value)}>{Object.entries(types).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
              <Field id="project-surface" label="Surface (m²)" optional error={fieldErrors.surface}><input {...describe('project-surface', fieldErrors.surface)} aria-label="Surface (m²)" className={controlClass(fieldErrors.surface)} type="number" inputMode="decimal" min="1" value={form.surface} onChange={event => update('surface', event.target.value)} placeholder="180" /></Field>
            </div>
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
            <ProjectProfileFields idPrefix="project" usage={form.usage} scale={form.scale} onChange={next => setForm(current => ({ ...current, usage: next.usageCode, scale: next.scaleCode }))} />
          </div>}
          {step === 2 && <>
            {territoryError && <p role="status" className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">La liste des gouvernorats n’a pas pu être chargée. Rechargez la page pour réessayer.</p>}
            <div className="grid gap-5 sm:grid-cols-3">
              <Field id="project-governorate" label="Gouvernorat" error={fieldErrors.governorate}><select {...describe('project-governorate', fieldErrors.governorate)} aria-label="Gouvernorat" required className={controlClass(fieldErrors.governorate)} value={form.governorate} onChange={event => update('governorate', event.target.value)}><option value="">Choisir…</option>{governorates.map(item => <option key={item.id} value={item.id}>{item.name_fr}</option>)}</select></Field>
              <Field id="project-delegation" label="Délégation" optional hint={!form.governorate ? 'Choisissez d’abord le gouvernorat.' : undefined}><select {...describe('project-delegation', undefined, !form.governorate ? 'x' : undefined)} aria-label="Délégation" className={controlClass()} disabled={!form.governorate} value={form.delegation} onChange={event => update('delegation', event.target.value)}><option value="">Choisir…</option>{delegations.map(item => <option key={item.id} value={item.id}>{item.name_fr}</option>)}</select></Field>
              <Field id="project-locality" label="Localité" optional hint={!form.delegation ? 'Choisissez d’abord la délégation.' : undefined}><select {...describe('project-locality', undefined, !form.delegation ? 'x' : undefined)} aria-label="Localité" className={controlClass()} disabled={!form.delegation} value={form.locality} onChange={event => update('locality', event.target.value)}><option value="">Choisir…</option>{localities.map(item => <option key={item.id} value={item.id}>{item.name_fr}</option>)}</select></Field>
            </div>
            <div className="mt-5"><Field id="project-address" label="Quartier ou adresse précise" optional hint="Votre quartier n’est pas dans la liste (ex. Sahloul 3) ? Indiquez-le ici. Information privée : réservée aux participants autorisés, jamais affichée sur l’annonce publique."><input {...describe('project-address', undefined, 'x')} aria-label="Quartier ou adresse précise" className={controlClass()} maxLength={300} autoComplete="street-address" value={form.address} onChange={event => update('address', event.target.value)} placeholder="Ex. Sahloul 3, près de la mosquée" /></Field></div>
          </>}
          {step === 3 && <div className="grid gap-5 sm:grid-cols-3">
            <Field id="project-budget" label="Budget indicatif (TND)" optional error={fieldErrors.budget} hint={budgetHint}><input {...describe('project-budget', fieldErrors.budget, budgetHint)} aria-label="Budget indicatif (TND)" className={controlClass(fieldErrors.budget)} type="number" inputMode="decimal" min="0" step="0.001" value={form.budget} onChange={event => update('budget', event.target.value)} placeholder="150000" /></Field>
            <Field id="project-start" label="Début souhaité" hint="Nécessaire avant la revue du DAO."><input {...describe('project-start', undefined, 'x')} aria-label="Début souhaité" className={controlClass()} type="date" value={form.date} onChange={event => update('date', event.target.value)} /></Field>
            <Field id="project-end" label="Fin souhaitée" error={fieldErrors.endDate} hint="Nécessaire avant la revue du DAO."><input {...describe('project-end', fieldErrors.endDate, 'x')} aria-label="Fin souhaitée" className={controlClass(fieldErrors.endDate)} type="date" min={form.date || undefined} value={form.endDate} onChange={event => update('endDate', event.target.value)} /></Field>
          </div>}
          {step === 4 && <div className="grid gap-3 sm:grid-cols-2">
            <SummaryBlock title="Projet" onEdit={() => setStep(1)} editLabel="Modifier le projet"><p className="break-words font-semibold">{form.title}</p><p className="mt-0.5 text-ink/70">{types[form.type as keyof typeof types]}{form.surface ? ` · ${form.surface} m²` : ''}{form.usage !== 'unspecified' ? ` · ${projectUsageLabel(form.usage)}` : ''}{form.scale !== 'unspecified' ? ` · ${projectScaleLabel(form.scale)}` : ''}</p></SummaryBlock>
            <SummaryBlock title="Travaux" onEdit={() => setStep(1)} editLabel="Modifier les travaux">{lots.length ? <ul className="space-y-0.5">{lots.map(lot => <li key={lot.key} className="break-words font-semibold">{lot.title.trim() || tradeName(lot.tradeId)}{lot.budget ? ` · ${formatTnd(lot.budget)}` : ''}</li>)}</ul> : <p className="font-semibold">{tradeName(trade)}</p>}</SummaryBlock>
            <SummaryBlock title="Localisation" onEdit={() => setStep(2)} editLabel="Modifier la localisation"><p className="flex items-start gap-1.5 font-semibold"><MapPin size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-ink/55" />{location || 'À préciser'}</p>{form.address.trim() && <p className="mt-1 text-sm text-black/60">Précision privée : {form.address.trim()}</p>}</SummaryBlock>
            <SummaryBlock title="Budget" onEdit={() => setStep(3)} editLabel="Modifier le budget"><p className="font-semibold tabular-nums">{form.budget ? formatTnd(form.budget) : 'À préciser'}</p></SummaryBlock>
            <SummaryBlock title="Calendrier" onEdit={() => setStep(3)} editLabel="Modifier le calendrier"><p className="flex items-start gap-1.5 font-semibold"><CalendarDays size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-ink/55" />{form.date ? formatDay(form.date) : 'À préciser'}{form.endDate ? ` → ${formatDay(form.endDate)}` : ''}</p>{(!form.date || !form.endDate) && <p className="mt-1 text-xs text-amber-800">Les deux dates seront nécessaires avant la revue du DAO.</p>}</SummaryBlock>
            {form.description && <SummaryBlock title="Description" onEdit={() => setStep(1)} editLabel="Modifier la description"><p className="whitespace-pre-wrap text-ink/80">{form.description}</p></SummaryBlock>}
          </div>}
          {error && <FormAlert>{error}</FormAlert>}
          <StepActions onPrevious={step > 1 ? previous : undefined} previousDisabled={saving} primaryLabel={step < 4 ? 'Continuer' : saving ? 'Création…' : 'Créer le projet'} busy={saving} />
        </Panel>
      </form>
    </div>
  </section>;
}
