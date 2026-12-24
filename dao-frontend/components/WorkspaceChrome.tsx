import Link from 'next/link';
import { lotIcon } from './ui/lot-icon';

/** Grand bandeau photo des espaces Client et Artisan (style « grandes photos ») : photo nette, chiffres clés, titre dans un cartouche blanc. `compact` : pages intérieures d'un chantier, photo moins haute. */
export function WorkspaceHeader({ photo, title, titleId, as: Heading = 'h1', compact = false, stats = [], badge, actions, children }: { photo: string; title: string; titleId: string; as?: 'h1' | 'h2'; compact?: boolean; stats?: Array<{ value: React.ReactNode; label: string }>; badge?: React.ReactNode; actions?: React.ReactNode; children?: React.ReactNode }) {
  return <section data-testid="workspace-hero" data-vivid aria-labelledby={titleId} className={`relative ${compact ? '' : 'pb-7 lg:pb-9'}`}>
    <div className={`relative overflow-hidden rounded-3xl bg-ink lg:rounded-[30px] ${compact ? 'h-[150px] lg:h-[230px]' : 'h-[240px] lg:h-[320px]'}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={photo} alt="" loading="eager" decoding="async" className="h-full w-full object-cover" />
      {stats.length > 0 && <dl className="absolute inset-x-3 top-3 flex gap-2 lg:inset-x-auto lg:right-6 lg:top-6 lg:gap-2.5">{stats.map(stat => <div key={stat.label} className={`flex min-w-0 flex-1 flex-col-reverse only:min-w-[104px] only:flex-none justify-end rounded-2xl bg-white/95 py-2 text-ink shadow-[0_10px_24px_-12px_rgba(20,33,31,.45)] ${stats.length > 3 ? 'px-1.5 min-[420px]:px-3' : 'px-3'} lg:min-w-[104px] lg:px-5 lg:py-3`}>
        <dt className={`whitespace-nowrap font-medium lg:text-sm ${stats.length > 3 ? 'text-[11px] min-[420px]:text-xs' : 'text-xs'}`}>{stat.label}</dt><dd className="text-[22px] font-extrabold leading-tight tabular-nums text-teal lg:text-[30px]">{stat.value}</dd></div>)}</dl>}
      {badge && <div className="absolute right-3 top-3 rounded-full bg-white/95 p-1.5 shadow-[0_10px_24px_-12px_rgba(20,33,31,.45)] lg:right-6 lg:top-6 lg:p-2">{badge}</div>}
    </div>
    <div className={`relative mx-3 rounded-3xl bg-white shadow-[0_24px_50px_-24px_rgba(20,33,31,.4)] lg:mx-7 lg:inline-block lg:max-w-[720px] lg:px-8 ${compact ? '-mt-[64px] px-5 py-4 lg:-mt-[84px] lg:py-5' : '-mt-[84px] p-5 lg:-mt-[92px] lg:py-6'}`}>
      <Heading id={titleId} className={`break-words font-extrabold leading-[1.05] tracking-[-0.025em] text-ink ${compact ? 'text-[24px] lg:text-[36px]' : 'text-[28px] lg:text-[46px]'}`}>{title}<span aria-hidden="true" className="text-vif">.</span></Heading>
      {children && <div className={`mt-1.5 text-[14.5px] leading-snug text-ink/65 ${compact ? 'line-clamp-2 min-[701px]:line-clamp-none lg:mt-2 lg:text-[15.5px]' : 'lg:mt-2.5 lg:text-[17px]'}`}>{children}</div>}
      {actions && <div className="mt-3.5 flex flex-wrap gap-2">{actions}</div>}
    </div>
  </section>;
}

/** Action du bandeau : orange vif pour la principale, contour pour les autres. */
export function HeaderLink({ href, main = false, children }: { href: string; main?: boolean; children: React.ReactNode }) {
  return <Link href={href} className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 py-1.5 text-sm font-bold transition [&>svg]:shrink-0 ${main ? 'bg-vif text-white hover:bg-teal' : 'border border-line text-ink hover:border-vif'}`}>{children}</Link>;
}

/** Vue ou section : active en encre, dans une barre blanche commune. */
export const segmentBar = 'flex gap-1 overflow-x-auto rounded-2xl border border-line bg-white p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden';
export const segmentClass = (active: boolean) => `inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3.5 text-sm font-semibold transition focus:outline-none focus-visible:ring-4 focus-visible:ring-teal/25 ${active ? 'bg-ink text-white' : 'text-ink/75 hover:bg-sand hover:text-ink'}`;

const tradeTones: Record<string, string> = { '#D97706': 'bg-[#FFF0C9] text-[#7A5200]', '#2563EB': 'bg-[#DCE9FF] text-[#1D4ED8]', '#14211F': 'bg-[#D8F2E5] text-[#17653F]', '#C1400B': 'bg-[#FFE1CF] text-[#A8410A]', '#7C3AED': 'bg-[#EBDFFF] text-[#6025C0]' };
/** Métier en pastille de couleur, avec l'icône du corps d'état. */
export function TradePill({ name }: { name: string }) {
  const [Icon, color] = lotIcon(name);
  return <span className={`inline-flex items-center gap-1.5 rounded-[9px] px-2.5 py-1 text-[13px] font-semibold ${tradeTones[color] ?? 'bg-sand text-ink'}`}><Icon aria-hidden="true" size={15} />{name}</span>;
}

export type Step = { label: string; tone: 'done' | 'won' | 'lost' | 'todo' };
const stepBar = { done: 'bg-vif', won: 'bg-[#2E9E6B]', lost: 'bg-[#B9AFA2]', todo: 'bg-[#EFE6DA]' };
const stepDot = { done: 'border-vif bg-white', won: 'border-[#2E9E6B] bg-[#2E9E6B]', lost: 'border-[#B9AFA2] bg-[#B9AFA2]', todo: 'border-[#EFE6DA] bg-white' };
/** Étapes d'une offre : le dernier point atteint porte son état réel, en toutes lettres. */
export function OfferSteps({ steps }: { steps: Step[] }) {
  const current = steps.reduce((last, step, index) => step.tone === 'todo' ? last : index, 0);
  return <ol aria-label="Étapes de l’offre" className="flex w-full min-w-[230px]">{steps.map((step, index) => <li key={index} aria-current={index === current ? 'step' : undefined} className={`relative min-w-0 flex-1 pl-2 pt-6 last:flex-[1.35] text-right text-xs font-semibold leading-tight ${step.tone === 'todo' ? 'text-ink/60' : 'text-ink'}`}>
    <span aria-hidden="true" className={`absolute inset-x-0 top-[6px] h-[5px] ${index === 0 ? 'rounded-l-full' : ''} ${stepBar[step.tone]}`} />
    <span aria-hidden="true" className={`absolute right-0 top-0 h-[17px] w-[17px] rounded-full border-4 ${stepDot[step.tone]}`} />{step.label}</li>)}</ol>;
}
