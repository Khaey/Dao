import type { ReactNode } from 'react';
import Link from 'next/link';
import LanguageSwitch from '../i18n/LanguageSwitch';

const focus = 'rounded-md hover:text-teal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal';
/** En-tête des pages ouvertes à tous, même identité que l'accueil. */
export default function PublicShell({ children }: { children: ReactNode }) {
  return <div className="min-h-screen bg-sand text-ink">
    <header className="border-b border-line"><div className="mx-auto flex max-w-[1390px] items-center justify-between gap-4 px-5 py-4 md:px-10 lg:px-14">
      <Link href="/" aria-label="D.A.O, accueil" className={`text-2xl font-extrabold tracking-tight ${focus}`}>D.A.O<span className="text-vif" aria-hidden="true">.</span></Link>
      <nav aria-label="Navigation principale" className="hidden gap-7 text-sm font-medium text-ink/80 md:flex">
        <Link className={focus} href="/#comment-ca-marche">Comment ça marche</Link>
        <Link className={`font-bold text-teal ${focus}`} href="/professionnels">Professionnels</Link>
        <Link className={focus} href="/simulateur">Simulateur</Link>
      </nav>
      <div className="flex items-center gap-3 whitespace-nowrap text-sm font-semibold sm:gap-5">
        <Link className={`py-2 ${focus}`} href="/auth/login">Se connecter</Link>
        <Link className={`hidden py-2 sm:inline ${focus}`} href="/auth/register">Créer mon compte</Link>
        <LanguageSwitch compact className={`py-2 ${focus}`} />
      </div>
    </div></header>
    <main className="mx-auto max-w-[1390px] space-y-4 px-4 py-4 md:px-10 lg:px-14">{children}</main>
    <footer className="mx-auto flex max-w-[1390px] flex-wrap gap-x-5 gap-y-2 px-5 py-6 text-sm text-ink/60 md:px-10 lg:px-14">
      <Link className={focus} href="/mentions-legales">Mentions légales</Link><Link className={focus} href="/confidentialite">Confidentialité</Link>
    </footer>
  </div>;
}
