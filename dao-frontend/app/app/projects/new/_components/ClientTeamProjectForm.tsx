'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Copy, Lock, Plus, Trash2 } from 'lucide-react';
import { supabaseBrowser } from '../../../../../lib/supabase-browser';
import { paymentLabels, projectApi, stageLabels } from '../../../../../lib/collaboration';
import { useKeptInput } from '../../../../../lib/i18n/keep-input';
import { cn } from '../../../../../lib/utils';
import InvitationEmailButton from '../../../../../components/InvitationEmailButton';
import { primaryAction, secondaryAction } from '../../_components/ProjectUi';
import type { Place } from '../../../../../../dao-backend/src/territory/locate';
import { LocationPicker } from './LocationPicker';
import { controlClass, CreationHeader, describe, Field, focusField, FormAlert, MoreDetails, Panel, CreateAction, creationForm, creationScreen } from './CreationUi';

/*
 * Parcours Client « J'ai déjà mes artisans / entreprises » (#203).
 * Interface Client isolée de CollaborativeProjectForm (partagé avec l'Artisan, #161) :
 * même appel POST /api/projects (project_origin = client_existing_team), mêmes champs,
 * budgets en millimes, création atomique côté serveur. Seule la présentation change.
 */

type Trade = { id: string; name_fr: string };
type ArtisanDraft = { key: number; recipientName: string; email: string; tradeId: string; lotTitle: string; budget: string };
type TeamInvitation = { id: string; token: string; recipientName: string; email: string; lotTitle: string; requestId: string; link: string };
type FieldErrors = Record<string, string>;

const moneyToMillimes = (value: string) => value.trim() === '' ? null : Math.round(Number(value) * 1000);
const stageHints: Record<string, string> = { not_started: 'Les travaux n’ont pas encore démarré.', started: 'Les premiers travaux viennent de commencer.', in_progress: 'Le chantier est bien engagé.', completed: 'Les travaux sont achevés.' };
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ClientTeamProjectForm({ onCancel }: { onCancel: () => void }) {
  const [kept, keep] = useKeptInput<{ title: string; description: string; stage: string; payment: string; privateAccess: boolean; artisans: ArtisanDraft[]; creationId: string; place: Place | null }>('chantier-equipe');
  // Même identifiant à chaque essai : une réponse perdue ne crée pas un second chantier.
  const creationId = useRef(kept.creationId ?? '');
  const [title, setTitle] = useState(kept.title ?? ''); const [description, setDescription] = useState(kept.description ?? '');
  const [place, setPlace] = useState<Place | null>(kept.place ?? null);
  const [trades, setTrades] = useState<Trade[]>([]); const [referenceError, setReferenceError] = useState(false);
  const [stage, setStage] = useState(kept.stage ?? 'not_started'); const [payment, setPayment] = useState(kept.payment ?? 'not_set'); const [privateAccess, setPrivateAccess] = useState(kept.privateAccess ?? false);
  const [artisans, setArtisans] = useState<ArtisanDraft[]>(kept.artisans ?? [{ key: 1, recipientName: '', email: '', tradeId: '', lotTitle: '', budget: '' }]);
  const nextArtisanKey = useRef(Math.max(...artisans.map(item => item.key)) + 1);
  keep({ title, description, stage, payment, privateAccess, artisans, creationId: creationId.current, place });
  const [projectId, setProjectId] = useState(''); const [teamInvitations, setTeamInvitations] = useState<TeamInvitation[]>([]);
  const [error, setError] = useState(''); const [fieldErrors, setFieldErrors] = useState<FieldErrors>({}); const [saving, setSaving] = useState(false);
  const [copiedInvitationId, setCopiedInvitationId] = useState('');

  useEffect(() => { void supabaseBrowser().from('trades').select('id,name_fr').eq('active', true).order('name_fr').then(({ data, error: loadError }) => { setTrades(data ?? []); setReferenceError(Boolean(loadError)); }); }, []);

  const updateArtisan = (key: number, patch: Partial<ArtisanDraft>) => { setError(''); setArtisans(current => current.map(item => item.key === key ? { ...item, ...patch } : item)); setFieldErrors(current => { const next = { ...current }; for (const field of Object.keys(patch)) delete next[`${key}.${field}`]; return next; }); };
  const addArtisan = () => setArtisans(current => [...current, { key: nextArtisanKey.current++, recipientName: '', email: '', tradeId: '', lotTitle: '', budget: '' }]);
  const removeArtisan = (key: number) => setArtisans(current => current.length === 1 ? current : current.filter(item => item.key !== key));
  const clearField = (name: string) => { setError(''); setFieldErrors(current => { const next = { ...current }; delete next[name]; return next; }); };

  /** Mêmes messages que le formulaire partagé, avec en plus l'erreur placée sur le champ. */
  function validate(): { message: string; fields: FieldErrors } {
    const fields: FieldErrors = {}; let message = '';
    const set = (key: string, text: string) => { fields[key] = text; if (!message) message = text; };
    if (!title.trim()) set('team-title', 'Écrivez les travaux de ce chantier.');
    if (!place) set('team-place', 'Indiquez où est le chantier.');
    const emails = new Map<string, number>();
    artisans.forEach((artisan, index) => {
      const number = index + 1;
      if (!artisan.recipientName.trim()) set(`${artisan.key}.recipientName`, `Renseignez le nom de l’artisan ${number}.`);
      if (!artisan.email.trim()) set(`${artisan.key}.email`, `Renseignez l’email de l’artisan ${number}.`);
      else if (!emailPattern.test(artisan.email.trim())) set(`${artisan.key}.email`, `L’email de l’artisan ${number} n’est pas valide.`);
      if (!artisan.tradeId) set(`${artisan.key}.tradeId`, `Choisissez le métier de l’artisan ${number}.`);
      if (artisan.budget.trim() && (!Number.isFinite(Number(artisan.budget)) || Number(artisan.budget) < 0)) set(`${artisan.key}.budget`, `Le budget du lot ${number} est invalide.`);
      const normalized = artisan.email.trim().toLowerCase();
      if (normalized) { if (emails.has(normalized)) set(`${artisan.key}.email`, 'Chaque artisan doit avoir une adresse e-mail différente. Pour une entreprise multi-lots, invitez-la sur son lot principal puis ajoutez les autres lots après son acceptation.'); else emails.set(normalized, artisan.key); }
    });
    return { message, fields };
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    if (saving || projectId) return;
    const { message, fields } = validate(); setFieldErrors(fields);
    if (message || !place) { setError(message); const [key, field] = Object.keys(fields)[0].split('.'); focusField(field ? `artisan-${key}-${field}` : key); return; }
    setSaving(true); setError(''); setCopiedInvitationId('');
    try {
      creationId.current ||= crypto.randomUUID();
      const result = await projectApi<{ id: string; invitations: any[] }>('/api/projects', {
        project_origin: 'client_existing_team',
        creation_id: creationId.current,
        title: title.trim(),
        description: description.trim(),
        governorate_id: place.governorateId,
        project_stage: stage,
        payment_status: payment,
        team: artisans.map(item => ({
          recipient_name: item.recipientName.trim(),
          recipient_email: item.email.trim().toLowerCase(),
          trade_id: item.tradeId,
          lot_title: item.lotTitle.trim() || tradeName(item.tradeId),
          budget_millimes: moneyToMillimes(item.budget),
          can_view_private_details: privateAccess,
        })),
      });
      setProjectId(result.id);
      // Nouvel essai alors que chaque artisan a déjà répondu : plus aucun lien à montrer, on ouvre le chantier.
      if (!result.invitations?.length) { window.location.assign(`/app/projects/${result.id}?tab=team`); return; }
      setTeamInvitations((result.invitations ?? []).map(item => ({ id: item.id, token: item.token, recipientName: item.recipient_name, email: item.recipient_email, lotTitle: item.lot_title, requestId: item.request_id, link: `${window.location.origin}/invite/${item.token}` })));
    } catch (exception: any) {
      const offline = exception instanceof TypeError || /fetch|network/i.test(String(exception?.message));
      setError(offline ? 'La connexion a été interrompue. Réessayez : aucun doublon ne sera créé.' : exception.message || 'Création impossible pour le moment.');
    } finally { setSaving(false); }
  }

  const tradeName = (id: string) => trades.find(item => item.id === id)?.name_fr;

  if (teamInvitations.length > 0) return <section className="mx-auto max-w-3xl space-y-6">
    <CreationHeader backHref="/app/projects" title="Nouveau chantier avec mon équipe" description="Votre chantier est prêt. Transmettez maintenant chaque invitation à son destinataire." />
    <Panel title="Chantier et invitations prêts">
      <div className="flex items-start gap-3 rounded-xl border border-teal/20 bg-teal/[0.06] p-4"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-teal text-white"><Check size={17} aria-hidden="true" /></span><div className="min-w-0"><p role="status" className="font-semibold text-teal">{teamInvitations.length} artisan{teamInvitations.length > 1 ? 's' : ''} · {teamInvitations.length} lot{teamInvitations.length > 1 ? 's' : ''} principal{teamInvitations.length > 1 ? 'aux' : ''}</p><p className="mt-1 text-sm text-ink/70">Chaque artisan rejoindra automatiquement son lot principal après acceptation. Vous pourrez ensuite lui rattacher d’autres lots depuis le chantier.</p></div></div>
      <ul className="mt-5 space-y-4">{teamInvitations.map((item, index) => <li key={item.id} className="rounded-2xl border border-black/[0.08] p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0"><p className="text-xs font-bold uppercase tracking-wide text-teal">Artisan {index + 1}</p><h3 className="mt-1 break-words font-bold text-ink">{item.recipientName}</h3><p className="break-all text-sm text-ink/70">{item.email}</p><p className="mt-2 text-sm text-ink"><span className="text-ink/65">Lot principal :</span> <strong className="font-semibold">{item.lotTitle}</strong></p></div><div className="shrink-0 [&_button]:min-h-11"><InvitationEmailButton invitation={{ id: item.id, token: item.token, hasEmail: true }} /></div></div>
        <label className="mt-4 block text-xs font-semibold text-ink/70">Lien d’invitation<input aria-label={`Lien d’invitation de ${item.recipientName}`} value={item.link} readOnly onFocus={event => event.currentTarget.select()} className={cn(controlClass(), 'mt-1.5 font-mono text-xs')} /></label>
        <button type="button" className={cn(secondaryAction, 'mt-3')} onClick={async () => { try { await navigator.clipboard.writeText(item.link); setCopiedInvitationId(item.id); } catch { setError('Sélectionnez et copiez le lien ci-dessus.'); } }}>{copiedInvitationId === item.id ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}{copiedInvitationId === item.id ? 'Lien copié' : 'Copier le lien'}</button>
      </li>)}</ul>
      {error && <FormAlert>{error}</FormAlert>}
      <div className="mt-6 border-t border-black/[0.06] pt-5"><Link href={`/app/projects/${projectId}?tab=team`} className={cn(primaryAction, 'w-full sm:w-auto')}>Ouvrir le chantier<ArrowRight size={16} aria-hidden="true" /></Link></div>
    </Panel>
  </section>;

  // Un seul écran (Ahmed, 27/12/2026) : quels travaux, où, avec qui. Le reste est facultatif et replié.
  return <section className={creationScreen}>
    <CreationHeader title="Nouveau chantier avec mon équipe" description="Dites où et avec qui. Vous pourrez tout compléter ensuite." onBack={onCancel} backLabel="Changer de parcours" />
    {referenceError && <p role="status" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">La liste des métiers n’a pas pu être chargée. Rechargez la page pour réessayer.</p>}
    <form onSubmit={create} noValidate className={creationForm}>
      <div className="grid gap-6">
        <Field id="team-title" label="Quels travaux ?" error={fieldErrors['team-title']}><input {...describe('team-title', fieldErrors['team-title'])} className={controlClass(fieldErrors['team-title'])} required maxLength={200} value={title} placeholder="Ex. Rénovation de l’appartement Lac 2" onChange={event => { setTitle(event.target.value); clearField('team-title'); }} /></Field>
        <LocationPicker id="team-place" governorateOnly place={place} error={fieldErrors['team-place']} onChange={next => { setPlace(next); clearField('team-place'); }} />
        <div role="group" aria-labelledby="team-people">
          <h2 id="team-people" className="mb-3 text-sm font-semibold text-ink">Avec qui ?</h2>
          <ul className="space-y-4">{artisans.map((artisan, index) => { const err = (field: string) => fieldErrors[`${artisan.key}.${field}`]; const id = (field: string) => `artisan-${artisan.key}-${field}`; return <li key={artisan.key} className="rounded-2xl border border-black/[0.08] p-4 sm:p-5">
            <div className="mb-4 flex items-center justify-between gap-3"><div className="flex items-center gap-3"><span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-full bg-teal/10 text-sm font-bold text-teal">{index + 1}</span><p className="text-sm font-bold text-ink">Artisan {index + 1}</p></div>{artisans.length > 1 && <button type="button" className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-red-700 transition hover:bg-red-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-600" onClick={() => removeArtisan(artisan.key)}><Trash2 size={15} aria-hidden="true" />Retirer</button>}</div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id={id('recipientName')} label="Nom de l’artisan / entreprise" error={err('recipientName')}><input {...describe(id('recipientName'), err('recipientName'))} aria-label={`Nom de l’artisan ${index + 1}`} className={controlClass(err('recipientName'))} value={artisan.recipientName} onChange={event => updateArtisan(artisan.key, { recipientName: event.target.value })} maxLength={160} autoComplete="organization" required /></Field>
              <Field id={id('email')} label="Email" error={err('email')}><input {...describe(id('email'), err('email'))} aria-label={`Email de l’artisan ${index + 1}`} type="email" inputMode="email" autoComplete="email" className={controlClass(err('email'))} value={artisan.email} onChange={event => updateArtisan(artisan.key, { email: event.target.value })} required /></Field>
              <Field id={id('tradeId')} label="Métier" error={err('tradeId')}><select {...describe(id('tradeId'), err('tradeId'))} aria-label={`Métier de l’artisan ${index + 1}`} className={controlClass(err('tradeId'))} value={artisan.tradeId} onChange={event => updateArtisan(artisan.key, { tradeId: event.target.value })} required><option value="">Choisir un métier</option>{trades.map(item => <option key={item.id} value={item.id}>{item.name_fr}</option>)}</select></Field>
            </div>
            <MoreDetails title="Lot et budget" className="mt-4">
              <Field id={id('lotTitle')} label="Nom du lot" optional error={err('lotTitle')}><input {...describe(id('lotTitle'), err('lotTitle'))} aria-label={`Nom du lot de l’artisan ${index + 1}`} placeholder={tradeName(artisan.tradeId) ?? 'Ex. Plomberie sanitaire'} className={controlClass(err('lotTitle'))} value={artisan.lotTitle} onChange={event => updateArtisan(artisan.key, { lotTitle: event.target.value })} maxLength={200} /></Field>
              <Field id={id('budget')} label="Budget indicatif du lot (TND)" optional error={err('budget')}><input {...describe(id('budget'), err('budget'))} aria-label={`Budget du lot de l’artisan ${index + 1}`} type="number" inputMode="decimal" min="0" step="0.001" className={controlClass(err('budget'))} value={artisan.budget} onChange={event => updateArtisan(artisan.key, { budget: event.target.value })} /></Field>
            </MoreDetails>
          </li>; })}</ul>
          <button type="button" className={cn(secondaryAction, 'mt-4 w-full sm:w-auto')} onClick={addArtisan}><Plus size={16} aria-hidden="true" />Ajouter un autre artisan</button>
        </div>
        <MoreDetails title="Ajouter des précisions" text="Description, avancement, paiement, accès…">
            <Field id="team-description" label="Description courte" optional hint="Ce que vos artisans doivent savoir en ouvrant le chantier."><textarea {...describe('team-description', undefined, 'x')} aria-label="Description courte" className={cn(controlClass(), 'min-h-24 resize-y')} value={description} onChange={event => setDescription(event.target.value)} /></Field>
          <fieldset><legend className="text-sm font-semibold text-ink">Quel est l’avancement actuel du chantier ?</legend>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">{Object.entries(stageLabels).map(([value, label]) => <div key={value} className={cn('rounded-xl border transition', stage === value ? 'border-teal bg-teal/[0.06] ring-1 ring-teal/30' : 'border-black/10 bg-white hover:border-black/20')}>
              <label className="flex min-h-12 cursor-pointer items-center gap-3 px-4 pt-3 text-sm font-semibold text-ink"><input type="radio" name="stage" value={value} checked={stage === value} onChange={() => setStage(value)} aria-describedby={`stage-${value}-hint`} className="h-5 w-5 shrink-0 accent-teal" />{label}</label>
              <p id={`stage-${value}-hint`} className="px-4 pb-3 pl-12 text-xs text-ink/65">{stageHints[value]}</p>
            </div>)}</div>
          </fieldset>
          <Field id="team-payment" label="Situation du paiement — optionnel" hint="Déclaratif : aucun paiement n’est déclenché."><select {...describe('team-payment', undefined, 'x')} aria-label="Situation du paiement — optionnel" className={controlClass()} value={payment} onChange={event => setPayment(event.target.value)}>{Object.entries(paymentLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
          <label className="flex min-h-11 items-start gap-3 rounded-xl bg-sand/80 px-4 py-3 text-sm text-ink"><input type="checkbox" checked={privateAccess} onChange={event => setPrivateAccess(event.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-teal" /><span className="flex items-start gap-1.5"><Lock size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-ink/55" />Autoriser les professionnels invités à accéder aux coordonnées privées du chantier après acceptation</span></label>
        </MoreDetails>
      </div>
      {error && <FormAlert>{error}</FormAlert>}
      <CreateAction busy={saving} />
    </form>
  </section>;
}
