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

const types = [['maison', 'Maison'], ['appart', 'Appartement'], ['autre', 'Autre bâtiment']] as const;
const natures = [['construction', 'Construction'], ['renovation', 'Rénovation']] as const;
const subjects = { maison: 'd’une maison', appart: 'd’un appartement', autre: 'd’un bâtiment' } as const;
const items = {
  construction: ['Études et préparation', 'Structure et enveloppe', 'Réseaux et finitions'],
  renovation: ['État existant et préparation', 'Travaux à définir', 'Équipements et finitions'],
} as const;

export function SimTeaser() {
  const [type, setType] = useState<(typeof types)[number][0]>('maison');
  const [nature, setNature] = useState<(typeof natures)[number][0]>('construction');
  const chip = (on: boolean) => `rounded-lg border px-3.5 py-2.5 text-[13px] font-semibold ${focus} ${on ? 'border-ink bg-ink text-white' : 'border-line bg-transparent text-ink hover:border-ink/40'}`;
  return (
    <div className="grid gap-5 rounded-xl border border-line bg-[#fffdf9] p-5 sm:p-8 md:grid-cols-2">
      <div>
        <h3 className="text-2xl font-semibold">Commençons simplement.</h3>
        <p className="mt-3 text-sm text-ink/65">Choisissez le type de projet.</p>
        <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Type de projet">
          {types.map(([key, label]) => <button key={key} type="button" aria-pressed={type === key} onClick={() => setType(key)} className={chip(type === key)}>{label}</button>)}
        </div>
        <div className="mt-2.5 flex flex-wrap gap-2" role="group" aria-label="Nature des travaux">
          {natures.map(([key, label]) => <button key={key} type="button" aria-pressed={nature === key} onClick={() => setNature(key)} className={chip(nature === key)}>{label}</button>)}
        </div>
        <Link href="/simulateur" className={`mt-5 inline-flex items-center justify-center rounded-xl bg-teal px-6 py-3.5 text-sm font-semibold text-white hover:bg-tealdark ${focus}`}>Ouvrir le simulateur <span aria-hidden="true" className="ml-3">→</span></Link>
        <p className="mt-3 text-xs text-ink/55">Gratuit, sans compte. Vous précisez votre projet dans le simulateur.</p>
      </div>
      <div aria-live="polite" className="flex flex-col justify-center rounded-xl bg-[#edf0e7] p-5">
        <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.18em]"><span aria-hidden="true" className="h-[7px] w-[7px] rounded-full bg-vif" />Aperçu illustratif</p>
        <h3 className="mt-2.5 text-xl font-semibold">{nature === 'construction' ? 'Construction' : 'Rénovation'} {subjects[type]}</h3>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-7">{items[nature].map(item => <li key={item}>{item}</li>)}</ul>
        <p className="text-xs leading-5 text-ink/60">Le périmètre se précise dans le simulateur.</p>
      </div>
    </div>
  );
}
