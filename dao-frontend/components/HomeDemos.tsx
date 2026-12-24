'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

// Démonstrations de l'accueil public (#619 accueil) : contenus illustratifs, aucune donnée réelle.
const focus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal';

const stages = [
  { tab: 'Préparer', image: '/simulateur/idee.webp', alt: 'Plans de construction', caption: 'Un projet clair dès le départ', label: 'Préparation', title: 'Préparer ma maison', desc: 'Exemple de périmètre · données fictives', rows: [['Études et préparation', 'À préciser', true], ['Gros œuvre', 'À confirmer', true], ['Électricité', 'À confirmer', true]] },
  { tab: 'Comparer', image: '/simulateur/analyse.webp', alt: 'Équipe sur un chantier, vue du dessus', caption: 'Comparer les offres sur un même lot', label: 'Offres', title: 'Lot · Menuiseries', desc: 'Exemple de comparaison · données fictives', rows: [['Offre A', 'À comparer', true], ['Offre B', 'À comparer', true], ['Décision', 'En attente', true]] },
  { tab: 'Suivre', image: '/simulateur/hero.webp', alt: 'Maison contemporaine et terrasse ensoleillée', caption: 'Du projet à la réalisation', label: 'Suivi', title: 'Ma maison · Suivi des travaux', desc: 'Exemple de chantier · données fictives', rows: [['Maçonnerie', 'Déclaré terminé', false], ['Électricité', 'En cours', false], ['Menuiseries', 'À confirmer', true]] },
] as const;

export function HeroStages() {
  const [current, setCurrent] = useState(2);
  const [auto, setAuto] = useState(true);
  useEffect(() => {
    if (!auto || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = setInterval(() => setCurrent(value => (value + 1) % stages.length), 6500);
    return () => clearInterval(timer);
  }, [auto]);
  const stage = stages[current];
  return (
    <div className="min-w-0">
      <div className="relative h-[260px] overflow-hidden rounded-xl bg-[#d9d3c8] sm:h-[480px] lg:h-[540px]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={stage.image} alt={stage.alt} className="absolute inset-0 h-full w-full object-cover" />
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#0f262714] via-transparent via-35% to-[#0a1a1b40]" />
        <p className="absolute left-3 top-3 z-10 flex items-center gap-2 rounded-lg bg-[#fffdf9ea] px-3 py-2 text-xs font-semibold sm:left-4 sm:top-4"><span aria-hidden="true" className="h-[7px] w-[7px] rounded-full bg-vif" />{stage.caption}</p>
        <div key={current} aria-live="polite" className="absolute bottom-3 left-3 right-3 z-10 rounded-xl bg-deck-card p-3 text-ink shadow-[0_14px_40px_rgba(21,43,41,.25)] sm:bottom-4 sm:left-4 sm:right-auto sm:w-[min(340px,calc(100%-2rem))] sm:p-4">
          <div className="flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-wider text-ink/60"><span>D.A.O. · {stage.label}</span><span className="rounded-full bg-[#f1e7d9] px-2.5 py-1 text-[10px] normal-case tracking-normal">Démonstration</span></div>
          <p className="mt-1.5 text-base font-semibold sm:mt-2.5 sm:text-lg">{stage.title}</p>
          <p className="mb-2 hidden text-xs text-ink/60 sm:block">{stage.desc}</p>
          {stage.rows.map(([name, state, pending]) => (
            <div key={name} className="hidden items-center justify-between gap-2 border-t border-line py-2 text-[13px] sm:flex"><span>{name}</span><b className={`text-xs ${pending ? 'text-teal' : 'text-[#1f8a5b]'}`}>{state}</b></div>
          ))}
        </div>
        <p aria-hidden="true" className="absolute bottom-5 right-4 z-10 hidden text-[10px] tracking-[.1em] text-white [text-shadow:0_1px_5px_#000b] sm:block">PHOTO ILLUSTRATIVE</p>
      </div>
      <div className="mt-1.5 grid grid-cols-3 gap-2 sm:mt-2.5" role="group" aria-label="Découvrir le parcours">
        {stages.map((item, index) => (
          <button key={item.tab} type="button" aria-pressed={index === current} onClick={() => { setAuto(false); setCurrent(index); }} className={`border-b-2 px-1 py-2 text-left text-[13px] sm:py-3 sm:text-sm font-semibold ${focus} ${index === current ? 'border-teal text-teal' : 'border-[#d9d3c8] text-ink/60 hover:text-ink'}`}>
            <span className="mr-1.5 text-[10px]">0{index + 1}</span>{item.tab}
          </button>
        ))}
      </div>
    </div>
  );
}

const projects = [['construction', 'Construire ma maison'], ['renovation', 'Rénover mon logement'], ['building', 'Construire un bâtiment'], ['other', 'Autre construction']] as const;

/** Première question du simulateur, posée dès l'accueil. */
export function StartProject() {
  const [kind, setKind] = useState<(typeof projects)[number][0]>('construction');
  return (
    <div className="mt-5 rounded-tile border border-line bg-deck-card p-4 sm:mt-7 sm:p-5">
      <p id="titre-projet" className="text-base font-semibold">Que voulez-vous faire ?</p>
      <div className="mt-3 grid grid-cols-2 gap-2" role="group" aria-labelledby="titre-projet">
        {projects.map(([key, label]) => <button key={key} type="button" aria-pressed={kind === key} onClick={() => setKind(key)} className={`min-h-11 rounded-control border px-3 py-2 text-left text-[13px] font-semibold leading-tight sm:text-sm ${focus} ${kind === key ? 'border-vif bg-deck-open' : 'border-line hover:border-ink/40'}`}>{label}</button>)}
      </div>
      <div className="mt-3 flex flex-col gap-x-4 gap-y-2 sm:flex-row sm:items-center">
        <Link href={`/simulateur?projet=${kind}`} className={`inline-flex min-h-12 items-center justify-center whitespace-nowrap rounded-control bg-vif px-6 py-3 text-sm font-semibold text-white hover:bg-teal ${focus}`}>Simuler mon projet <span aria-hidden="true" className="ml-3">→</span></Link>
        <p className="text-center text-xs text-ink/65 sm:text-left">Prix et durée en 2 minutes, sans compte.</p>
      </div>
    </div>
  );
}
