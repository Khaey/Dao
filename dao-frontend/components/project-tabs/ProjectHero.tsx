import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import WorkspaceHelp from './WorkspaceHelp';

/** Action secondaire posée sur un bandeau photo. */
export const heroAction = 'inline-flex min-h-10 items-center gap-1.5 rounded-field bg-white px-3.5 text-sm font-semibold text-ink shadow-sm transition hover:text-teal';

type HeroBackProps = { href?: string; onClick?: () => void; label: string; /** Grand écran : le fil d'Ariane suffit. */ mobileOnly?: boolean };

/** Flèche de retour du bandeau : un lien, ou un bouton quand le retour ne change pas de page. */
export function HeroBack({ href, onClick, label, mobileOnly }: HeroBackProps) {
  const look = 'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-field bg-white/15 text-white transition hover:bg-white/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white';
  const icon = <ArrowLeft aria-hidden="true" size={20} />;
  const control = href ? <Link href={href} aria-label={label} title={label} data-print-hide className={look}>{icon}</Link>
    : <button type="button" onClick={onClick} aria-label={label} title={label} data-print-hide className={look}>{icon}</button>;
  // Sur mobile, cette flèche tient lieu de fil d'Ariane.
  return mobileOnly ? <nav aria-label="Fil d’Ariane" className="shrink-0 lg:hidden">{control}</nav> : control;
}

/** Bandeau compact de la maquette validée : photo par défaut du type de chantier, titre suivi d'un point orange, une phrase. */
export default function ProjectHero({ photo, title, titleId, as: Heading = 'h2', children, aside, row = false, large = false, dense = false, slim = false, back, mobileHelp = false }: { photo: string; title: string; titleId?: string; as?: 'h1' | 'h2'; children?: ReactNode; aside?: ReactNode; row?: boolean; large?: boolean; dense?: boolean; slim?: boolean; mobileHelp?: boolean; /** Retour posé dans le bandeau : aucune ligne au-dessus ne doit le décaler vers le bas. */ back?: HeroBackProps }) {
  // `slim` : écrans de gestion, une seule bande pour laisser la place au tableau.
  if (slim) return <section data-testid="project-hero" aria-labelledby={titleId ?? 'project-hero-title'} className="relative overflow-hidden rounded-panel bg-ink text-white">
    <img src={photo} alt="" aria-hidden="true" loading="eager" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
    <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-r from-ink/90 via-ink/65 to-ink/25" />
    <div className="relative flex flex-wrap items-center justify-between gap-3 px-4 py-3 lg:px-7 lg:py-4">
      {back && <HeroBack {...back} />}
      <div className="min-w-0 flex-[1_1_190px]"><Heading id={titleId ?? 'project-hero-title'} className="break-words text-[22px] font-extrabold leading-tight tracking-tight lg:text-[30px]">{title}<span aria-hidden="true" className="text-vif">.</span></Heading>
        {children && <div className="mt-0.5 text-[13px] leading-snug text-white/85 lg:text-[15px]">{children}</div>}</div>
      {(aside || mobileHelp) && <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">{mobileHelp && <WorkspaceHelp />}{aside}</div>}
    </div>
  </section>;
  return <section data-testid="project-hero" aria-labelledby={titleId ?? 'project-hero-title'} className={`relative overflow-hidden rounded-panel bg-ink text-white ${large ? '' : '-mb-3 min-[701px]:-mb-2.5'}`}>
    <img src={photo} alt="" aria-hidden="true" loading="eager" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
    <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-r from-ink/90 via-ink/70 to-ink/35" />
    <div className={`relative flex gap-4 ${dense ? 'px-3.5 py-3 min-[701px]:px-[22px] min-[701px]:py-[22px] lg:px-11 lg:py-7' : large ? 'px-3.5 py-3 min-[701px]:px-[22px] min-[701px]:py-[22px] lg:px-7 lg:py-5 lg:gap-6' : 'px-[18px] py-[18px] min-[701px]:px-[22px] min-[701px]:py-[22px] lg:min-h-[190px] lg:px-11 lg:py-9 lg:gap-6'} ${row ? (large ? 'items-center justify-between' : 'flex-col items-start justify-between min-[761px]:flex-row min-[761px]:items-center') : 'flex-col md:flex-row md:items-end md:justify-between'}`}>
      <div className="flex min-w-0 max-w-3xl items-start gap-2.5">{back && <HeroBack {...back} />}<div className="min-w-0">
        <Heading id={titleId ?? 'project-hero-title'} className={`break-words font-extrabold tracking-tight ${dense ? 'text-[20px] leading-[1.25] min-[701px]:text-[30px]' : ''} ${large ? 'line-clamp-2 text-[18px] min-[701px]:line-clamp-none' : ''} ${large ? 'leading-[1.25] min-[701px]:leading-[1.5] min-[701px]:text-[30px] lg:text-[40px] lg:leading-[1.15] lg:tracking-[-0.02em]' : 'text-[28px] leading-[1.5] min-[701px]:text-[28px] lg:text-[46px] lg:tracking-[-0.02em]'}`}>{title}<span aria-hidden="true" className="text-vif">.</span></Heading>
        {children && <div className={`${large ? 'mt-1.5 text-[14.5px] leading-normal lg:mt-1.5 lg:max-w-[760px] lg:text-[17px] lg:leading-[1.45]' : 'mt-1.5 line-clamp-2 text-[14.5px] leading-normal min-[701px]:line-clamp-none lg:mt-3 lg:max-w-[720px] lg:text-[19px] lg:leading-[1.5]'} text-white/85`}>{children}</div>}
      </div></div>
      {(aside || mobileHelp) && <div className="flex shrink-0 flex-wrap items-center gap-2">{mobileHelp && <WorkspaceHelp />}{aside}</div>}
    </div>
  </section>;
}

/** Anneau d'avancement de la maquette : 96 px sur PC, 62 px sur mobile, trait de 8 px (5 px sur mobile). */
export function ProgressRing({ percent }: { percent: number }) {
  return <div className="flex h-[62px] w-[62px] items-center justify-center rounded-full text-base font-extrabold tabular-nums min-[701px]:h-[72px] min-[701px]:w-[72px] min-[701px]:text-lg lg:h-24 lg:w-24 lg:text-[23px]" style={{ background: `conic-gradient(#f26b1d ${percent}%, rgba(255,255,255,.2) 0)` }} role="img" aria-label={`Avancement global ${percent} %`}><span className="flex h-[calc(100%-10px)] w-[calc(100%-10px)] items-center justify-center rounded-full bg-[#1a2523] lg:h-[calc(100%-16px)] lg:w-[calc(100%-16px)]">{percent} %</span></div>;
}
