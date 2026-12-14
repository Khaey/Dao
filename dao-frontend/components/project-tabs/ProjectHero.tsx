import type { ReactNode } from 'react';

/** Bandeau compact de la maquette validée : photo par défaut du type de chantier, titre suivi d'un point orange, une phrase. */
export default function ProjectHero({ photo, title, titleId, as: Heading = 'h2', children, aside, row = false, large = false }: { photo: string; title: string; titleId?: string; as?: 'h1' | 'h2'; children?: ReactNode; aside?: ReactNode; row?: boolean; large?: boolean }) {
  return <section data-testid="project-hero" aria-labelledby={titleId ?? 'project-hero-title'} className="relative overflow-hidden rounded-panel bg-ink text-white">
    <img src={photo} alt="" aria-hidden="true" loading="eager" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
    <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-r from-ink/90 via-ink/70 to-ink/35" />
    <div className={`relative flex gap-4 ${large ? 'px-[18px] py-[18px] sm:min-h-[230px] sm:px-12 sm:py-12' : 'px-5 py-8 sm:px-8 sm:py-11'} ${row ? 'items-center justify-between' : 'flex-col md:flex-row md:items-end md:justify-between'}`}>
      <div className="min-w-0 max-w-3xl">
        <Heading id={titleId ?? 'project-hero-title'} className={`break-words text-3xl font-bold tracking-tight ${large ? 'leading-[1.5] sm:text-5xl sm:leading-tight' : 'leading-tight sm:text-4xl'}`}>{title}<span aria-hidden="true" className="text-vif">.</span></Heading>
        {children && <div className={`${large ? 'mt-1.5 text-[14.5px] leading-normal sm:mt-2 sm:text-base sm:leading-relaxed' : 'mt-2 text-sm leading-relaxed sm:text-base'} text-white/85`}>{children}</div>}
      </div>
      {aside && <div className="shrink-0">{aside}</div>}
    </div>
  </section>;
}
