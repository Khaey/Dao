import type { ReactNode } from 'react';

export type TileBand = 'orange' | 'ink' | 'amber' | 'green' | 'red' | 'neutral';
// Tuiles claires, une couleur par sujet : même palette que le tableau de bord (style « grandes photos », jamais de carré noir).
const bands: Record<TileBand, [string, string]> = { orange: ['bg-[#FFE7D8]', 'text-[#A8410A]'], ink: ['bg-[#DCE9FF]', 'text-[#1D4ED8]'], amber: ['bg-[#FFF0C9]', 'text-[#7A5200]'], green: ['bg-[#D8F2E5]', 'text-[#17653F]'], red: ['bg-[#FFE1DF]', 'text-[#B3261E]'], neutral: ['bg-sand', 'text-ink'] };

/** Tuile de synthèse d'un chantier : fond clair coloré, icône dans un carré blanc, grand chiffre, libellé. */
export default function SummaryTile({ icon, value, label, mobileLabel, hint, testId, band = 'orange', compact = false }: { icon: ReactNode; value: string; label: string; mobileLabel?: string; hint?: string | null; testId?: string; band?: TileBand; compact?: boolean }) {
  // Dans les tuiles étroites, autoriser les retours entre groupes de milliers et avant la devise.
  const displayValue = compact ? value.replace(/[\u00a0\u202f]/g, ' ') : value;
  const [tone, accent] = bands[band];
  return <div className={`flex min-w-0 flex-col items-start gap-1 rounded-2xl py-3 lg:rounded-3xl min-[701px]:flex-row min-[701px]:items-center ${compact ? 'px-1 min-[701px]:px-2 min-[701px]:gap-2 xl:px-3' : 'px-2 min-[701px]:gap-3.5 min-[701px]:px-[18px]'} min-[701px]:py-5 ${tone}`}>
    <span aria-hidden="true" className={`hidden h-[42px] w-[42px] shrink-0 items-center justify-center rounded-2xl bg-white ${accent} ${compact ? 'xl:flex' : 'min-[701px]:flex'}`}>{icon}</span>
    <div className="min-w-0"><p className={`font-extrabold leading-tight tabular-nums ${accent} ${compact ? 'text-[12px] min-[420px]:text-[14px] min-[701px]:text-[17px] [overflow-wrap:anywhere]' : 'text-[14px] [overflow-wrap:anywhere] min-[701px]:whitespace-nowrap min-[701px]:[overflow-wrap:normal] min-[701px]:text-[22px] xl:text-[26px]'}`} data-testid={testId}>{displayValue}</p><p className="mt-0.5 text-[10.5px] leading-snug text-ink/75 min-[701px]:text-[12.5px]">
      {mobileLabel ? <>
        <span className="sr-only min-[701px]:not-sr-only">{label}</span>
        <span aria-hidden="true" className="min-[701px]:hidden">{mobileLabel}</span>
      </> : label}
    </p>{hint && <p className="hidden text-xs min-[701px]:block leading-normal text-ink/75 min-[701px]:text-[12.5px]">{hint}</p>}</div>
  </div>;
}
