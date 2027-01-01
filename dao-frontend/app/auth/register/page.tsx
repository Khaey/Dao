'use client';

import { FormEvent, useEffect, useState } from 'react';
import LanguageSwitch from '../../../components/i18n/LanguageSwitch';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabaseBrowser } from '../../../lib/supabase-browser';
import { Button, Input } from '../../../components/ui';
import { invitationReturn, projectApi } from '../../../lib/collaboration';
import { useOpenServices } from '../../../lib/open-services';
import { ENGINEERING_ACTIVITIES, toggleActivity, type EngineeringActivity } from '../../../lib/engineering-work';
import { SUPPLIER_ACTIVITIES, readSupplierOpen, type SupplierActivity } from '../../../lib/supplier';
import { isLinkToken, keepLink } from '../../../lib/supply';
import { signUpErrorMessage, type SignUpAnswers } from '../../../lib/account-setup';
import { readPendingSimulation } from '../../../components/simulator/storage';
import { professionalSelectionReturn } from '../../../lib/session-return';

type InvitationRegistration = {
  expected_role: 'client' | 'contractor';
  recipient_email: string | null;
  recipient_name: string | null;
};

const focus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal';
// Toute l'inscription tient dans la fenêtre sans défiler. Sous `lg`, la photo prend la hauteur restante ;
// sur PC, `short` resserre encore sur un écran peu haut.
const labelClass = 'mb-1 block text-sm font-semibold leading-5 text-ink lg:mb-1.5 lg:short:mb-1';
const fieldClass = 'min-h-11 py-2 placeholder:text-ellipsis short:min-h-10';

const accountChoices = [
  { value: 'client', title: 'Client', text: 'Particulier ou promoteur' },
  { value: 'contractor', title: 'Artisan / Entreprise', text: 'Je réalise des travaux' },
  { value: 'engineering', title: 'Architecte / Bureau d’études', text: 'Je prépare les plans, je contrôle les travaux, ou les deux' },
  { value: 'supplier', title: 'Fournisseur / Loueur', text: 'Je vends, je loue du matériel, ou les deux' },
] as const;

export default function Register() {
  const router = useRouter();
  const [returnTo, setReturnTo] = useState<string | null>(null);
  const [invitation, setInvitation] = useState<InvitationRegistration | null>(null);
  const [checkingInvitation, setCheckingInvitation] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [accountType, setAccountType] = useState<SignUpAnswers['account_type'] | ''>('');
  const [activities, setActivities] = useState<EngineeringActivity[]>(['studies', 'control']);
  // Compte Fournisseur / Loueur (#1088) : proposé seulement quand l'Admin l'a ouvert.
  const [supplierOpen, setSupplierOpen] = useState(false);
  const [supplierOpenChecked, setSupplierOpenChecked] = useState(false);
  const [sales, setSales] = useState<SupplierActivity[]>(['sale', 'rent']);
  const [businessName, setBusinessName] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [fromSimulation, setFromSimulation] = useState(false);
  const [awaiting, setAwaiting] = useState(false);
  const [resent, setResent] = useState('');
  const [fromMission, setFromMission] = useState(false);
  const [fromSupply, setFromSupply] = useState(false);
  const [supplyLink, setSupplyLink] = useState('');
  const engineeringOpen = useOpenServices().engineering;

  useEffect(() => { void readSupplierOpen().then(open => { setSupplierOpen(open); setSupplierOpenChecked(true); }); }, []);
  useEffect(() => {
    const search = window.location.search;
    const professionalTarget = professionalSelectionReturn(search);
    const target = invitationReturn(search) ?? professionalTarget;
    setReturnTo(target);
    if (professionalTarget) setAccountType('client');
    // Simulateur public (#601) : compte Client, coordonnées déjà saisies reprises si présentes.
    const pending = new URLSearchParams(window.location.search).get('simulation') ? readPendingSimulation() : null;
    if (!target && pending) {
      setFromSimulation(true);
      setAccountType('client');
      if (pending.contact?.name) setName(pending.contact.name);
      if (pending.contact?.email) setEmail(pending.contact.email);
      if (pending.contact?.phone) setPhone(pending.contact.phone);
    }
    // Mission proposée par e-mail (#1014) : elle attend cette adresse précise, dans un compte Architecte / Bureau d'études.
    const missionEmail = new URLSearchParams(window.location.hash.slice(1)).get('mission')?.trim() ?? '';
    if (!target && /^[^\s@]+@[^\s@]+$/.test(missionEmail)) {
      setFromMission(true);
      setAccountType('engineering');
      setEmail(missionEmail);
    }
    // Demande de prix (#1088) : son adresse, si elle a été invitée par e-mail, ou le lien reçu, gardé jusqu'à la création du compte.
    const supplierLink = new URLSearchParams(window.location.hash.slice(1)).get('fournisseur')?.trim() ?? '';
    if (!target && supplierLink) {
      if (/^[^\s@]+@[^\s@]+$/.test(supplierLink)) setEmail(supplierLink);
      else if (isLinkToken(supplierLink)) { keepLink(supplierLink); setSupplyLink(supplierLink); }
      setAccountType('supplier'); setFromSupply(true);
    }
    if (!target || professionalTarget) {
      setCheckingInvitation(false);
      return;
    }
    const token = target.slice('/invite/'.length);
    void projectApi<InvitationRegistration | null>('/api/projects/invitations/registration-context', { token }, true)
      .then(summary => {
        if (!summary) return;
        setInvitation(summary);
        setAccountType(summary.expected_role);
        if (summary.recipient_email) setEmail(summary.recipient_email);
        if (summary.recipient_name) setName(summary.recipient_name);
      })
      .catch(() => {
        // The invitation page remains the authority. If its preview is no
        // longer available, registration falls back to the ordinary flow.
      })
      .finally(() => setCheckingInvitation(false));
  }, []);

  const guided = Boolean(invitation);
  const effectiveBusinessName = accountType === 'contractor'
    ? (guided ? name.trim() : businessName.trim())
    : accountType === 'engineering' || accountType === 'supplier' ? businessName.trim() : '';

  const supplierInviteBlocked = fromSupply && accountType === 'supplier' && (!supplierOpenChecked || !supplierOpen);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!accountType) {
      setError('Choisissez un type de compte pour continuer.');
      return;
    }
    if (accountType === 'supplier' && !supplierOpenChecked) {
      setError('Vérification des inscriptions Fournisseur / Loueur en cours. Réessayez dans un instant.');
      return;
    }
    if (accountType === 'supplier' && !supplierOpen) {
      setError('Les inscriptions Fournisseur / Loueur ne sont pas ouvertes pour le moment. Gardez ce lien et réessayez plus tard.');
      return;
    }
    if (accountType === 'contractor' && !effectiveBusinessName) {
      setError(guided ? 'Renseignez votre nom pour continuer.' : 'Le nom de l’activité ou de l’entreprise est obligatoire.');
      return;
    }
    if (accountType === 'engineering' && !activities.length) {
      setError('Cochez au moins une activité : plans et études, ou contrôle des travaux.');
      return;
    }
    if (accountType === 'supplier' && (!effectiveBusinessName || !sales.length)) {
      setError(effectiveBusinessName ? 'Cochez au moins une activité : vente ou location.' : 'Le nom du magasin ou du dépôt est obligatoire.');
      return;
    }
    setError(''); setSaving(true);
    const supabase = supabaseBrowser();
    const answers: SignUpAnswers = {
      display_name: name,
      phone_e164: guided ? null : (phone || null),
      account_type: accountType,
      business_name: effectiveBusinessName || null,
      ...(accountType === 'engineering' ? { activities } : accountType === 'supplier' ? { activities: sales } : {}),
    };
    const { data, error: signUpError } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { ...answers, ...(supplyLink ? { supply_link: supplyLink } : {}) }, emailRedirectTo: confirmationUrl() },
    });
    if (signUpError) {
      setError(signUpErrorMessage(signUpError));
      setSaving(false);
      return;
    }
    if (data.session) {
      const profileResponse = await fetch('/api/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + data.session.access_token },
        body: JSON.stringify(answers),
      });
      const profileResult = await profileResponse.json().catch(() => ({}));
      if (!profileResponse.ok) {
        setError(profileResult.error || 'Impossible de finaliser la création du compte.');
        setSaving(false);
        return;
      }
      router.push(returnTo || ({ client: '/app/projects', contractor: '/app/artisan', engineering: '/app', supplier: '/app' }[accountType]));
    } else {
      setAwaiting(true);
      setSaving(false);
    }
  }

  function confirmationUrl() {
    return `${window.location.origin}/auth/login?confirmation=1${returnTo ? `&${returnParameter}=${encodeURIComponent(returnTo)}` : ''}`;
  }

  async function resend() {
    setSaving(true); setResent('');
    const { error: resendError } = await supabaseBrowser().auth.resend({ type: 'signup', email, options: { emailRedirectTo: confirmationUrl() } });
    setResent(resendError ? 'L’envoi a échoué. Patientez une minute, puis réessayez.' : 'Un nouveau lien vient d’être envoyé.');
    setSaving(false);
  }

  const choices = accountChoices.filter(choice => choice.value === 'supplier' ? supplierOpen : choice.value !== 'engineering' || engineeringOpen || fromMission);
  const withActivities = (value: string) => value === 'engineering' || value === 'supplier';
  const expectedLabel = accountType === 'contractor' ? 'Artisan / Entreprise' : 'Client';
  const emailLocked = fromMission || (fromSupply && !supplyLink) || Boolean(invitation?.recipient_email);
  const returnParameter = returnTo?.startsWith('/invite/') ? 'returnTo' : 'retour';
  const loginHref = returnTo ? `/auth/login?${returnParameter}=${encodeURIComponent(returnTo)}` : '/auth/login';

  return <main className="flex min-h-dvh flex-col bg-sand text-ink">
    <header className="sticky top-0 z-20 border-b border-line bg-sand/95 backdrop-blur">
      <div className="flex items-center justify-between gap-4 px-5 py-2 short:py-1 md:px-8 lg:py-4 lg:short:py-3">
        <Link href="/" aria-label="D.A.O, accueil" className={`rounded-md text-2xl font-extrabold tracking-tight ${focus}`}>D.A.O<span className="text-vif" aria-hidden="true">.</span></Link>
        <div className="flex items-center gap-3 whitespace-nowrap sm:gap-4">
          <Link href={loginHref} className={`rounded-md py-2 text-sm font-semibold hover:text-teal ${focus}`}>Connexion</Link>
          <LanguageSwitch compact className={`rounded-md py-2 text-sm font-semibold hover:text-teal ${focus}`} />
        </div>
      </div>
    </header>

    <div className="flex w-full flex-1 flex-col lg:grid lg:grid-cols-2">
      {/* Photo bord à bord : le texte reste en haut pour ne jamais couvrir l'équipe de chantier. */}
      <section aria-label="Votre futur espace de chantier" className="relative aspect-video w-full flex-none overflow-hidden bg-ink text-white lg:aspect-auto lg:min-h-12 lg:flex-1">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/simulateur/chantier.webp" alt="" className="absolute inset-0 h-full w-full object-contain lg:object-cover lg:object-[55%_78%]" />
        <div aria-hidden="true" className="absolute inset-0 hidden bg-gradient-to-b from-[#101b1ae6] via-[#101b1a80] via-35% to-transparent to-60% lg:block" />
        <div className="absolute inset-x-8 top-10 hidden lg:block lg:short:top-7">
          <p className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[.18em] text-[#ffb27b]"><span aria-hidden="true" className="h-[7px] w-[7px] rounded-full bg-vif" />Votre espace de chantier</p>
          <p className="mt-3 max-w-xl text-5xl font-bold leading-[1.05] tracking-tight [text-shadow:0_1px_8px_#0008]">Votre projet commence ici.</p>
          <p className="mt-3 max-w-sm text-base leading-7 text-white/90">Préparez vos travaux, comparez les offres et suivez le chantier au même endroit.</p>
        </div>
      </section>

      <section aria-labelledby="register-title" className="flex items-center justify-center px-5 pb-3 pt-2 short:pb-2 short:pt-1.5 sm:px-10 lg:py-3 lg:short:py-1.5">
        <div className={`w-full max-w-[460px] ${supplierOpen ? 'lg:max-w-[580px]' : 'lg:max-w-[540px]'}`}>
          <Link href="/" className={`hidden min-h-8 items-center lg:inline-flex lg:short:min-h-7 gap-2 rounded-md text-sm text-ink/65 hover:text-ink ${focus}`}><span aria-hidden="true">←</span>Retour à l’accueil</Link>
          <p className="sr-only">Inscription</p>
          <h1 id="register-title" className="text-2xl font-bold leading-[1.1] tracking-tight short:text-xl lg:mt-1 lg:text-4xl lg:short:mt-0 lg:short:text-3xl">{awaiting ? 'Confirmez votre adresse' : 'Créer votre espace'}</h1>
          {awaiting && <div className="mt-6 space-y-5">
            <p role="status" className="rounded-xl border border-teal/30 bg-teal/5 p-4 leading-7 text-ink/80">Nous avons envoyé un lien à <b className="break-words">{email}</b>. Ouvrez-le pour activer votre espace.</p>
            <p className="text-sm leading-6 text-ink/65">Rien reçu ? Regardez vos indésirables. Si vous avez déjà un compte avec cette adresse, connectez-vous.</p>
            <Button type="button" className="min-h-12 w-full text-base" disabled={saving} onClick={() => void resend()}>{saving ? 'Envoi…' : 'Renvoyer le lien'}</Button>
            {resent && <p role="status" className="text-sm text-ink/80">{resent}</p>}
          </div>}
          {fromSimulation && <p className="mt-4 rounded-xl border border-teal/30 bg-teal/5 p-3 text-sm text-ink/80">Votre simulation sera reprise en brouillon de chantier dès votre compte créé.</p>}
          {awaiting ? null : checkingInvitation ? <p className="mt-8 text-sm text-ink/55" role="status">Préparation de votre inscription…</p> : <form onSubmit={submit} className="mt-2 space-y-2 short:space-y-1.5 lg:mt-3 lg:space-y-3 lg:short:mt-1.5 lg:short:space-y-2 pb-24 lg:pb-0">
            <div>
              <label htmlFor="dao-register-name" className={labelClass}>Nom complet</label>
              <Input id="dao-register-name" name="name" autoComplete="name" placeholder="Nom complet" value={name} onChange={event => setName(event.target.value)} required maxLength={160} className={fieldClass} />
            </div>
            {guided ? <div className="rounded-xl border border-teal/30 bg-teal/5 p-4" aria-label="Type de compte défini par l’invitation">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink/45">Type de compte</p>
              <p className="mt-1 font-semibold">{expectedLabel}</p>
              <p className="mt-1 text-sm text-ink/55">Ce type est défini par l’invitation et ne peut pas être modifié.</p>
            </div> : <fieldset className="grid grid-cols-[2fr_3fr] gap-2 short:gap-1.5 sm:grid-cols-2 lg:gap-2.5">
              <legend className="mb-1 text-sm font-semibold text-ink lg:mb-1.5 lg:short:mb-1">Type de compte <span className="text-red-600">(obligatoire)</span></legend>
              {choices.map(({ value, title, text }) => (
                <div key={value} className={`rounded-xl border bg-[#fffdf9] transition-colors focus-within:outline focus-within:outline-2 focus-within:outline-teal ${withActivities(value) ? supplierOpen ? 'col-span-2 lg:col-span-1' : 'col-span-2' : ''} ${accountType === value ? 'border-teal bg-teal/5' : 'border-line hover:border-teal/50'}`}>
                  <label className={`flex cursor-pointer items-start gap-2 px-2.5 pt-2 short:pt-1.5 lg:gap-2.5 lg:px-3 ${withActivities(value) && accountType === value ? '' : 'pb-2 short:pb-1.5'}`}>
                    <input className="mt-1 short:mt-0.5 lg:short:mt-1 accent-teal" type="radio" name="account_type" value={value} checked={accountType === value} onChange={() => setAccountType(value)} required />
                    <span><span className={`block text-sm font-semibold leading-6 short:leading-5 lg:leading-6 ${supplierOpen ? 'lg:tracking-tight' : 'lg:text-base'}`}>{title}</span>{!(withActivities(value) && accountType === value) && <span className="sr-only text-[13px] leading-[1.35] text-ink/60 sm:not-sr-only sm:block">{text}</span>}</span>
                  </label>
                  {value === 'engineering' && accountType === value && <div role="group" aria-label="Vos activités" className="flex flex-wrap gap-x-2.5 sm:gap-x-5 pb-1.5 short:pb-0.5 lg:pb-0.5 pl-[30px] pr-1 sm:pr-2.5 lg:pl-[35px]">
                    {ENGINEERING_ACTIVITIES.map(activity => <label key={activity.id} className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 sm:gap-2 text-[13px] lg:min-h-[22px] font-medium">
                      <input type="checkbox" checked={activities.includes(activity.id)} onChange={() => setActivities(now => toggleActivity(now, activity.id))} className="h-4 w-4 accent-teal" />{activity.label}</label>)}
                  </div>}
                  {value === 'supplier' && accountType === value && <div role="group" aria-label="Vos activités" className="flex flex-wrap gap-x-5 pb-1.5 short:pb-0.5 pl-[30px] lg:pl-[35px]">
                    {SUPPLIER_ACTIVITIES.map(activity => <label key={activity.id} className="inline-flex min-h-8 cursor-pointer items-center gap-2 text-[13px] font-medium lg:min-h-[22px]">
                      <input type="checkbox" checked={sales.includes(activity.id)} onChange={() => setSales(now => now.includes(activity.id) ? now.filter(item => item !== activity.id) : [...now, activity.id])} className="h-4 w-4 accent-teal" />{activity.label}</label>)}
                  </div>}
                </div>
              ))}
            </fieldset>}
            <div className="grid grid-cols-2 gap-x-2 gap-y-2 short:gap-y-1.5 lg:gap-x-3 lg:gap-y-3 lg:short:gap-y-2">
              {!guided && accountType === 'contractor' && <div className="col-span-2 lg:col-span-1">
                <label htmlFor="dao-register-business" className={labelClass}>Nom de l’activité ou de l’entreprise</label>
                <Input id="dao-register-business" name="organization" autoComplete="organization" placeholder="Nom de l’activité / entreprise" value={businessName} onChange={event => setBusinessName(event.target.value)} required maxLength={160} className={fieldClass} />
              </div>}
              {!guided && accountType === 'supplier' && <div className="col-span-2 lg:col-span-1">
                <label htmlFor="dao-register-shop" className={labelClass}>Nom du magasin ou du dépôt</label>
                <Input id="dao-register-shop" name="organization" autoComplete="organization" placeholder="Nom du magasin ou du dépôt" value={businessName} onChange={event => setBusinessName(event.target.value)} required maxLength={160} className={fieldClass} />
              </div>}
              {!guided && accountType === 'engineering' && <div className="col-span-2 lg:col-span-1">
                <label htmlFor="dao-register-practice" className={labelClass}>Cabinet ou bureau <span className="font-normal text-ink/55">(facultatif)</span></label>
                <Input id="dao-register-practice" name="organization" autoComplete="organization" placeholder="Nom du cabinet ou du bureau" value={businessName} onChange={event => setBusinessName(event.target.value)} maxLength={160} className={fieldClass} />
              </div>}
              <div className={guided || accountType === 'contractor' || withActivities(accountType) ? 'col-span-2 lg:col-span-1' : 'col-span-2'}>
                <label htmlFor="dao-register-email" className={labelClass}>Adresse e-mail</label>
                <Input id="dao-register-email" name="email" type="email" autoComplete="email" placeholder="Email" value={email} onChange={event => setEmail(event.target.value)} readOnly={emailLocked} required className={fieldClass} />
                {emailLocked && <p className="mt-2 text-xs text-ink/50">L’adresse est définie par l’invitation.</p>}
              </div>
              {!guided && <div>
                <label htmlFor="dao-register-phone" className={labelClass}>Téléphone <span className="font-normal text-ink/55">(facultatif)</span></label>
                <Input id="dao-register-phone" name="tel" type="tel" inputMode="tel" autoComplete="tel" placeholder="+216 ou +indicatif" value={phone} onChange={event => setPhone(event.target.value)} className={fieldClass} />
              </div>}
              <div className={guided ? 'col-span-2 lg:col-span-1' : ''}>
                <div className="flex items-baseline justify-between gap-1">
                  <label htmlFor="dao-register-password" className={labelClass}>Mot de passe</label>
                  <span id="dao-register-password-hint" className="whitespace-nowrap text-xs text-ink/60"><span className="sm:hidden">8 car. min.</span><span className="hidden sm:inline">8 caractères min.</span></span>
                </div>
                <Input id="dao-register-password" name="new-password" type="password" aria-describedby="dao-register-password-hint" autoComplete="new-password" placeholder="Mot de passe" minLength={8} value={password} onChange={event => setPassword(event.target.value)} required className={fieldClass} />
              </div>
            </div>
            {guided && <p className="text-xs text-ink/50">Votre nom est prérempli par l’invitant et reste modifiable avant validation.</p>}
            {supplierInviteBlocked && supplierOpenChecked && <p role="status" className="rounded-field border border-deck-amber bg-deck-open px-4 py-3 text-sm text-ink">Les inscriptions Fournisseur / Loueur ne sont pas ouvertes pour le moment. Gardez ce lien et réessayez plus tard.</p>}
            {error && <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</p>}
            <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-sand/95 px-5 pt-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] backdrop-blur lg:static lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none"><Button className="mx-auto min-h-11 w-full max-w-[460px] text-base short:min-h-10" disabled={saving || supplierInviteBlocked || !accountType || !name.trim() || !email.trim() || password.length < 8 || (accountType === 'contractor' && !effectiveBusinessName) || (accountType === 'engineering' && !activities.length) || (accountType === 'supplier' && (!effectiveBusinessName || !sales.length))}>{saving ? 'Création…' : 'Créer mon compte'}</Button></div>
            <p className="pr-14 text-[11px] leading-[1.35] text-ink/60 sm:text-xs lg:pr-0">En créant votre compte, vous acceptez les <Link className={`font-semibold text-teal hover:underline ${focus}`} href="/conditions">conditions d’utilisation</Link>. La page <Link className={`font-semibold text-teal hover:underline ${focus}`} href="/confidentialite">Confidentialité</Link> explique l’usage de vos données.</p>
          </form>}
          <p className="mt-1.5 pr-14 text-sm text-ink/65 lg:mt-3 lg:pr-0 lg:text-center lg:short:mt-1.5">Déjà inscrit ? <Link className={`font-bold text-teal hover:underline ${focus}`} href={loginHref}>Se connecter</Link></p>
        </div>
      </section>
    </div>
  </main>;
}
