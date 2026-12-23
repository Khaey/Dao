import type { ReactNode } from 'react';

/** Bandeau compact de la maquette validée : photo par défaut du type de chantier, titre suivi d'un point orange, une phrase. */
export default function ProjectHero({ photo, title, titleId, as: Heading = 'h2', children, aside, row = false, large = false, dense = false }: { photo: string; title: string; titleId?: string; as?: 'h1' | 'h2'; children?: ReactNode; aside?: ReactNode; row?: boolean; large?: boolean; dense?: boolean }) {
  return <section data-testid="project-hero" aria-labelledby={titleId ?? 'project-hero-title'} className={`relative overflow-hidden rounded-panel bg-ink text-white ${large ? '' : '-mb-3 min-[701px]:-mb-2.5'}`}>
    <img src={photo} alt="" aria-hidden="true" loading="eager" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
    <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-r from-ink/90 via-ink/70 to-ink/35" />
    <div className={`relative flex gap-4 ${dense ? 'px-3.5 py-3 min-[701px]:px-[22px] min-[701px]:py-[22px] lg:px-11 lg:py-7' : large ? 'px-3.5 py-3 min-[701px]:px-[22px] min-[701px]:py-[22px] lg:min-h-[230px] lg:px-[52px] lg:py-12 lg:gap-6' : 'px-[18px] py-[18px] min-[701px]:px-[22px] min-[701px]:py-[22px] lg:min-h-[190px] lg:px-11 lg:py-9 lg:gap-6'} ${row ? (large ? 'items-center justify-between' : 'flex-col items-start justify-between min-[761px]:flex-row min-[761px]:items-center') : 'flex-col md:flex-row md:items-end md:justify-between'}`}>
      <div className="min-w-0 max-w-3xl">
        <Heading id={titleId ?? 'project-hero-title'} className={`break-words font-extrabold tracking-tight ${dense ? 'text-[20px] leading-[1.25] min-[701px]:text-[30px]' : ''} ${large ? 'line-clamp-2 text-[18px] min-[701px]:line-clamp-none' : ''} ${large ? 'leading-[1.25] min-[701px]:leading-[1.5] min-[701px]:text-[30px] lg:text-[56px] lg:tracking-[-0.02em]' : 'text-[28px] leading-[1.5] min-[701px]:text-[28px] lg:text-[46px] lg:tracking-[-0.02em]'}`}>{title}<span aria-hidden="true" className="text-vif">.</span></Heading>
        {children && <div className={`${large ? 'mt-1.5 text-[14.5px] leading-normal lg:mt-3 lg:max-w-[720px] lg:text-[19px] lg:leading-[1.5]' : 'mt-1.5 line-clamp-2 text-[14.5px] leading-normal min-[701px]:line-clamp-none lg:mt-3 lg:max-w-[720px] lg:text-[19px] lg:leading-[1.5]'} text-white/85`}>{children}</div>}
      </div>
      {aside && <div className="shrink-0">{aside}</div>}
    </div>
  </section>;
}

/** Anneau d'avancement de la maquette : 128 px sur PC, 62 px sur mobile, trait de 10 px (5 px sur mobile). */
export function ProgressRing({ percent, light = false }: { percent: number; light?: boolean }) {
  return <div className="flex h-[62px] w-[62px] items-center justify-center rounded-full text-base font-extrabold tabular-nums min-[701px]:h-[72px] min-[701px]:w-[72px] min-[701px]:text-lg lg:h-32 lg:w-32 lg:text-[30px]" style={{ background: `conic-gradient(#f26b1d ${percent}%, ${light ? '#f0e6da' : 'rgba(255,255,255,.2)'} 0)` }} role="img" aria-label={`Avancement global ${percent} %`}><span className={`flex h-[calc(100%-10px)] w-[calc(100%-10px)] items-center justify-center rounded-full ${light ? 'bg-white text-ink' : 'bg-[#1a2523]'} lg:h-[calc(100%-20px)] lg:w-[calc(100%-20px)]`}>{percent} %</span></div>;
}
