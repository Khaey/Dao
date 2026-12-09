'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { savePendingSimulation } from '../../../components/simulator/storage';

const focus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal';

// Lien du rapport PDF (#601) : la référence est gardée dans le navigateur, puis la simulation
// est reprise après inscription ou connexion avec l'adresse e-mail qui a reçu le rapport.
export default function ResumeSimulation() {
  const [reference, setReference] = useState<string | null>(null);
  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get('ref')?.toUpperCase() ?? '';
    if (/^SIM-\d{6}-[A-Z0-9]{5}$/.test(ref)) { savePendingSimulation({ reference: ref, contact: null }); setReference(ref); }
    else setReference('');
  }, []);
  return <main className="flex min-h-screen items-center justify-center bg-sand px-5 text-ink">
    <div className="w-full max-w-lg rounded-panel border border-ink/10 bg-white p-8">
      <Link href="/" className={`rounded-md text-xl font-bold ${focus}`}>D.A.O<span className="text-clay" aria-hidden="true">.</span></Link>
      {reference === null ? <p role="status" className="mt-6 text-ink/60">Préparation…</p> : reference ? <>
        <h1 className="mt-6 text-2xl font-bold">Reprendre ma simulation</h1>
        <p className="mt-3 text-ink/70">Simulation <b>{reference}</b>. Créez votre espace client ou connectez-vous <b>avec l’adresse e-mail qui a reçu le rapport</b> : votre projet est repris en brouillon de chantier, sans ressaisie.</p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <Link href="/auth/register?simulation=1" className={`rounded-xl bg-teal px-6 py-3 text-center font-semibold text-white hover:bg-tealdark ${focus}`}>Créer mon espace client</Link>
          <Link href="/auth/login?retour=%2Fapp%2Fprojects%2Fnew%2Fassistant" className={`rounded-xl border-2 border-ink px-6 py-3 text-center font-semibold ${focus}`}>J’ai déjà un compte</Link>
        </div></> : <>
        <h1 className="mt-6 text-2xl font-bold">Lien incomplet</h1>
        <p className="mt-3 text-ink/70">Ce lien ne contient pas de référence de simulation valide. Vous pouvez refaire une simulation en quelques minutes.</p>
        <Link href="/simulateur" className={`mt-6 inline-flex rounded-xl bg-teal px-6 py-3 font-semibold text-white ${focus}`}>Simuler mon projet</Link></>}
    </div></main>;
}
