'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Eye, EyeOff } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import { supabaseBrowser } from '../../../lib/supabase-browser';
import { Button, Input } from '../../../components/ui';
import LanguageSwitch from '../../../components/i18n/LanguageSwitch';
import { invitationReturn } from '../../../lib/collaboration';
import { isStaffOnly } from '../../../lib/roles';
import { ensureAccount } from '../../../lib/account-setup';
import { appReturnPath } from '../../../lib/session-return';

const focus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal';

// Supabase Auth returns English technical messages; show a clear French message instead.
// Credential failures stay generic on purpose (no hint whether the account exists).
function loginErrorMessage(error: { code?: string; status?: number; name?: string; message?: string }) {
  const code = error.code ?? '';
  const message = (error.message ?? '').toLowerCase();
  if (code === 'invalid_credentials' || message.includes('invalid login credentials')) return 'Adresse e-mail ou mot de passe incorrect.';
  if (code === 'email_not_confirmed' || message.includes('email not confirmed')) return 'Votre adresse e-mail n’est pas encore confirmée. Ouvrez le lien reçu par e-mail, puis reconnectez-vous.';
  if (code.startsWith('over_') || error.status === 429 || message.includes('rate limit')) return 'Trop de tentatives de connexion. Patientez quelques minutes avant de réessayer.';
  if (code === 'user_banned') return 'Ce compte est suspendu. Contactez D.A.O pour en savoir plus.';
  if (error.name === 'AuthRetryableFetchError' || error.status === 0 || (error.status ?? 0) >= 500 || message.includes('fetch')) return 'Connexion impossible pour le moment. Vérifiez votre réseau, puis réessayez.';
  return 'La connexion a échoué. Vérifiez vos informations, puis réessayez.';
}

export default function Login() {
  const [returnTo, setReturnTo] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [confirmation, setConfirmation] = useState<'done' | 'failed' | null>(null);
  const r = useRouter();
  useEffect(() => {
    const search = window.location.search;
    const target = invitationReturn(search) ?? appReturnPath(search);
    setReturnTo(target);
    const params = new URLSearchParams(search);
    setExpired(params.get('raison') === 'session');
    // Retour du lien de confirmation d'inscription. Ouvert dans le même navigateur, il connecte directement.
    if (params.has('error_code') || window.location.hash.includes('error_code=')) { setConfirmation('failed'); return; }
    if (!params.has('confirmation')) return;
    setConfirmation('done');
    if (!params.has('code')) return;
    const supabase = supabaseBrowser();
    void supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (session) await enter(session.user, session.access_token, target);
    }).catch(() => { /* La connexion par mot de passe reste possible. */ });
  }, []);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // L'ouverture de l'espace peut elle aussi attendre un serveur saturé : le bouton doit redevenir utilisable.
  const opening = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (opening.current) clearTimeout(opening.current); }, []);

  async function enter(user: User, accessToken: string, target: string | null) {
    const roles = await ensureAccount(supabaseBrowser(), user, accessToken);
    if (opening.current) clearTimeout(opening.current);
    opening.current = setTimeout(() => {
      setError('Votre espace met trop de temps à s’ouvrir. Réessayez.');
      setSubmitting(false);
    }, 15_000);
    r.push(target ?? (isStaffOnly(roles) ? '/app/dao' : '/app'));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setSubmitting(true);
    try {
      const supabase = supabaseBrowser();
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        setError(loginErrorMessage(error));
        setSubmitting(false);
        return;
      }
      await enter(data.user, data.session.access_token, returnTo);
    } catch (exception: any) {
      setError(loginErrorMessage(exception ?? {}));
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-dvh flex-col bg-sand text-ink">
      <header className="sticky top-0 z-20 border-b border-line bg-sand/95 backdrop-blur">
        <div className="flex items-center justify-between gap-4 px-5 py-4 md:px-8">
          <Link href="/" aria-label="D.A.O, accueil" className={`rounded-md text-2xl font-extrabold tracking-tight ${focus}`}>D.A.O<span className="text-vif" aria-hidden="true">.</span></Link>
          <div className="flex items-center gap-3 whitespace-nowrap sm:gap-4">
            <Link href="/" className={`rounded-md py-2 text-sm text-ink/65 hover:text-ink sm:hidden ${focus}`}>← Accueil</Link>
            <Link href={returnTo ? `/auth/register?returnTo=${encodeURIComponent(returnTo)}` : '/auth/register'} className={`rounded-md py-2 text-sm font-semibold hover:text-teal ${focus}`}>Créer mon compte</Link>
            <LanguageSwitch compact className={`rounded-md py-2 text-sm font-semibold hover:text-teal ${focus}`} />
          </div>
        </div>
      </header>

      <div className="w-full lg:grid lg:flex-1 lg:grid-cols-2">
        <section aria-label="Votre espace de chantier" className="relative h-28 overflow-hidden bg-ink text-white sm:h-52 lg:h-auto">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/simulateur/hero.webp" alt="" className="absolute inset-0 h-full w-full object-cover" />
          <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-b from-[#101b1a99] via-[#101b1a1a] via-35% to-[#101b1ae6]" />
          <div className="absolute inset-x-5 bottom-4 hidden sm:block lg:inset-x-8 lg:bottom-10">
            <p className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[.18em] text-[#ffb27b] lg:text-[11px]"><span aria-hidden="true" className="h-[7px] w-[7px] rounded-full bg-vif" />Votre espace de chantier</p>
            <p className="mt-2 max-w-xl text-3xl font-bold leading-[1.05] tracking-tight [text-shadow:0_1px_8px_#0008] lg:mt-4 lg:text-6xl">Votre projet vous attend.</p>
            <p className="mt-4 hidden max-w-sm text-base leading-7 text-white/90 lg:block">Retrouvez vos chantiers, vos interlocuteurs et vos décisions, au même endroit.</p>
          </div>
        </section>

        <section aria-labelledby="login-title" className="flex items-center justify-center px-6 py-5 sm:px-10 sm:py-8 lg:py-6 lg:short:py-3">
          <div className="w-full max-w-[420px]">
            <Link href="/" className={`hidden min-h-11 items-center gap-2 rounded-md text-sm text-ink/65 sm:inline-flex hover:text-ink ${focus}`}><span aria-hidden="true">←</span>Retour à l’accueil</Link>
            <p className="sm:mt-5 flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[.18em]"><span aria-hidden="true" className="h-[7px] w-[7px] rounded-full bg-vif" />Connexion sécurisée</p>
            <h1 id="login-title" className="mt-2 text-3xl font-bold leading-[1.1] tracking-tight sm:mt-4 sm:text-[2.75rem]">Heureux de vous retrouver.</h1>
            <p className="mb-5 mt-3 hidden leading-7 text-ink/65 sm:mb-7 sm:block">Connectez-vous pour retrouver votre espace de travail.</p>

            <form onSubmit={submit} className="mt-5 space-y-4 sm:mt-0 sm:space-y-5">
              {confirmation === 'done' && <p role="status" className="rounded-xl border border-teal/30 bg-teal/5 px-4 py-3 text-sm text-ink/80">Votre adresse e-mail est confirmée. Connectez-vous pour ouvrir votre espace.</p>}
              {confirmation === 'failed' && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Ce lien n’est plus valable. Si votre adresse est déjà confirmée, connectez-vous ; sinon, recommencez l’inscription pour recevoir un nouveau lien.</p>}
              {expired && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Votre session a expiré. Reconnectez-vous : vous reviendrez à la page que vous consultiez.</p>}
              <div>
                <label htmlFor="dao-login-email" className="mb-2 block text-sm font-semibold text-ink">Adresse e-mail</label>
                <Input id="dao-login-email" type="email" autoComplete="email" placeholder="Votre email" value={email} onChange={e => setEmail(e.target.value)} required className="min-h-12" />
              </div>
              <div>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <label htmlFor="dao-login-password" className="text-sm font-semibold text-ink">Mot de passe</label>
                  <Link className={`-my-3.5 inline-flex min-h-11 items-center rounded-sm px-1 text-xs font-semibold text-teal hover:underline ${focus}`} href="/auth/forgot-password">Mot de passe oublié ?</Link>
                </div>
                <div className="relative">
                  <Input id="dao-login-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="Mot de passe" value={password} onChange={e => setPassword(e.target.value)} required className="min-h-12 pr-14" />
                  <button type="button" onClick={() => setShowPassword(value => !value)} aria-controls="dao-login-password" aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'} title={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'} className={`absolute right-1 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-ink/55 transition hover:bg-ink/5 hover:text-ink ${focus}`}>
                    {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                  </button>
                </div>
              </div>
              {error && <p role="alert" aria-live="polite" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
              <div className="pr-14 sm:pr-0"><Button className="min-h-12 w-full text-base" disabled={submitting} aria-busy={submitting || undefined}>{submitting ? 'Connexion…' : <>Se connecter <span aria-hidden="true" className="ml-2">→</span></>}</Button></div>
            </form>

            <p className="mt-7 px-14 text-center text-sm text-ink/65 sm:px-0">
              Pas encore de compte ?{' '}
              <Link className={`font-bold text-teal hover:underline ${focus}`} href={returnTo ? `/auth/register?returnTo=${encodeURIComponent(returnTo)}` : '/auth/register'}>
                Créer un compte
              </Link>
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
