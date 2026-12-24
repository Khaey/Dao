import type { ReactNode } from 'react';

export type TileBand = 'orange' | 'ink' | 'amber' | 'green' | 'red' | 'neutral';
// Tuiles claires, une couleur par sujet (style « grandes photos », jamais de carré noir).
const bands: Record<TileBand, [string, string]> = { orange: ['bg-[#FFE7D8]', 'text-[#A8410A]'], ink: ['bg-[#DCE9FF]', 'text-[#1D4ED8]'], amber: ['bg-[#FFF0C9]', 'text-[#7A5200]'], green: ['bg-[#D8F2E5]', 'text-[#17653F]'], red: ['bg-[#FFE1DF]', 'text-[#B3261E]'], neutral: ['bg-sand', 'text-ink'] };

/** Rangée de chiffres clés : toujours quatre tuiles de même taille, sur une ligne, quel que soit l'écran. */
export const summaryGrid = 'grid grid-cols-4 gap-1.5 min-[701px]:gap-[14px]';

/** Tuile de chiffre clé, la même partout : grand chiffre, libellé dessous, icône sur grand écran. Sur mobile l'unité TND passe dans le libellé. */
export default function SummaryTile({ icon, value, label, mobileLabel, hint, testId, band = 'orange' }: { icon: ReactNode; value: string; label: string; mobileLabel?: string; hint?: string | null; testId?: string; band?: TileBand }) {
  const [tone, accent] = bands[band];
  const money = /^(.*\d)\s*TND$/.exec(value);
  const figure = money ? money[1] : value;
  const shortLabel = `${mobileLabel ?? label}${money ? ' (TND)' : ''}`;
  // Un montant très long, une fourchette ou un texte réduit sa taille et passe à la ligne au lieu de déborder.
  const long = figure.length > 10;
  const size = long ? 'text-[12px] min-[701px]:text-[17px] min-[1400px]:text-[19px]' : `${figure.length > 7 ? 'text-[14.5px]' : 'text-[18px]'} min-[701px]:text-[24px] min-[1400px]:text-[30px]`;
  return <div className={`flex min-h-[82px] min-w-0 flex-col items-center justify-start rounded-2xl px-1 py-3 text-center min-[701px]:min-h-[104px] min-[701px]:flex-row min-[701px]:gap-3.5 min-[701px]:px-3.5 min-[701px]:text-left lg:rounded-3xl xl:px-[18px] ${tone}`}>
    <span aria-hidden="true" className={`hidden h-[46px] w-[46px] shrink-0 items-center justify-center rounded-2xl bg-white xl:flex ${accent}`}>{icon}</span>
    <div className="min-w-0 max-w-full">
      <p className={`flex min-h-6 items-center justify-center font-extrabold leading-none tabular-nums min-[701px]:block min-[701px]:min-h-0 min-[701px]:leading-tight ${size} ${accent}`} data-testid={testId}><span className={long ? '' : 'whitespace-nowrap'}>{figure}</span>{money && <small className="sr-only min-[701px]:not-sr-only min-[701px]:!ml-1 min-[701px]:text-sm min-[701px]:font-bold"> TND</small>}</p>
      <p className="mt-1 text-[11px] first-letter:uppercase leading-[1.25] text-ink/80 min-[701px]:mt-0.5 min-[701px]:text-[13.5px] min-[701px]:leading-snug">{shortLabel === label ? label : <><span className="hidden min-[701px]:inline">{label}</span><span className="min-[701px]:hidden">{shortLabel}</span></>}</p>
      {hint && <p className="hidden text-[12.5px] leading-snug text-ink/65 min-[701px]:block">{hint}</p>}
    </div>
  </div>;
}
