import Link from 'next/link';
import type { ReactNode } from 'react';
import { legal, legalComplete } from '../lib/legal';

const focus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal';
const pages = [['/mentions-legales', 'Mentions légales'], ['/conditions', 'Conditions d’utilisation'], ['/confidentialite', 'Confidentialité']] as const;

export function Fill({ value }: { value: string | null }) {
  return value ? <>{value}</> : <mark className="rounded bg-amber-100 px-1 text-amber-900">à compléter avant l’ouverture</mark>;
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return <section className="border-t border-line py-7"><h2 className="text-xl font-bold tracking-tight">{title}</h2><div className="mt-3 space-y-3 leading-7 text-ink/75 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5">{children}</div></section>;
}

export default function LegalPage({ path, title, intro, children }: { path: string; title: string; intro: string; children: ReactNode }) {
  return <div className="min-h-screen bg-sand text-ink">
    <header className="border-b border-line">
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-5 py-4">
        <Link href="/" aria-label="D.A.O, accueil" className={`rounded-md text-2xl font-extrabold tracking-tight ${focus}`}>D.A.O<span className="text-vif" aria-hidden="true">.</span></Link>
        <Link href="/" className={`inline-flex min-h-11 items-center rounded-md text-sm font-semibold hover:text-teal ${focus}`}>Retour à l’accueil</Link>
      </div>
    </header>
    <main className="mx-auto max-w-3xl px-5 py-10" data-legal={legalComplete ? 'complet' : 'incomplet'}>
      <h1 className="text-4xl font-bold leading-[1.1] tracking-tight sm:text-5xl">{title}</h1>
      <p className="mt-4 text-lg leading-8 text-ink/70">{intro}</p>
      <p className="mb-8 mt-3 text-sm text-ink/60">{legal.approvedOn ? `Version du ${legal.approvedOn}.` : 'Projet de texte, à valider avant l’ouverture de dao.tn.'}</p>
      {children}
      <nav aria-label="Pages légales" className="flex flex-wrap gap-x-6 border-t border-line pt-5 text-sm font-semibold">
        {pages.filter(([href]) => href !== path).map(([href, label]) => <Link key={href} href={href} className={`inline-flex min-h-11 items-center rounded-md hover:text-teal ${focus}`}>{label}</Link>)}
      </nav>
    </main>
  </div>;
}
