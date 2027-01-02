import type { ReactNode } from 'react';

/** Rangée de chiffres clés : toujours quatre tuiles de même taille, sur une ligne, quel que soit l'écran. Bandeaux de la maquette, dans l'ordre : orange, encre, ambre, vert. */
export const summaryGrid = 'grid grid-cols-4 gap-1.5 min-[701px]:gap-[14px] [&>*:nth-child(2)]:[--band:#14211F] [&>*:nth-child(3)]:[--band:#E8A317] [&>*:nth-child(4)]:[--band:#2E9E6B]';

/** Tuile de chiffre clé de la maquette. Sans icône (tableau de bord, synthèse) : grand chiffre orange. Avec icône (pages d'un chantier, suivi) : bandeau haut de couleur, cercle décoratif, chiffre encre. Rouge si `alert`. Sur mobile l'unité TND passe dans le libellé. */
export default function SummaryTile({ icon, value, label, mobileLabel, hint, testId, alert = false, mobileReadable = false }: { icon?: ReactNode; value: string; label: string; mobileLabel?: string; hint?: string | null; testId?: string; alert?: boolean; mobileReadable?: boolean }) {
  const money = /^(.*\d)\s*TND$/.exec(value);
  const figure = money ? money[1] : value;
  const shortLabel = `${mobileLabel ?? label}${money ? ' (TND)' : ''}`;
  // Un montant très long, une fourchette ou un texte réduit sa taille et passe à la ligne au lieu de déborder.
  const long = figure.length > 10;
  const singleWord = long && !/\s/.test(figure);
  const textValue = mobileReadable && !money && figure !== '—';
  const size = textValue ? 'text-[15px] min-[701px]:text-[22px] min-[1400px]:text-[27px]' : long ? `${singleWord ? `${mobileReadable ? 'text-[12px]' : 'text-[10px]'} tracking-tight min-[701px]:tracking-normal` : mobileReadable ? 'text-[15px]' : 'text-[12px]'} min-[701px]:text-[17px] min-[1400px]:text-[19px]` : `${figure.length > 7 ? (mobileReadable ? 'text-[19px]' : 'text-[14.5px]') : 'text-[20px]'} ${icon ? 'min-[701px]:text-[22px] min-[1400px]:text-[27px]' : 'min-[701px]:text-[28px] min-[1400px]:text-[36px]'}`;
  return <div className={`relative flex min-w-0 flex-col items-center justify-start overflow-hidden border border-deck-line bg-deck-card ${mobileReadable ? 'px-2 py-3' : 'px-1 py-2.5'} text-center min-[701px]:flex-row min-[701px]:gap-3 min-[701px]:px-3.5 min-[701px]:py-3 min-[701px]:text-left xl:px-[18px] ${icon ? 'rounded-tile border-t-4 !border-t-[color:var(--band,#F26B1D)]' : 'rounded-panel'}`}>
    {icon && <><span aria-hidden="true" className="pointer-events-none absolute -right-[30px] -top-[30px] hidden h-[90px] w-[90px] rounded-full border border-deck-arc/35 min-[701px]:block" />
    <span aria-hidden="true" className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FFE3CF] text-vif xl:flex">{icon}</span></>}
    <div className="relative min-w-0 max-w-full">
      <p className={`flex min-h-6 items-center justify-center font-bold leading-none tabular-nums min-[701px]:block min-[701px]:min-h-0 min-[701px]:leading-tight ${size} ${alert ? 'text-red-700' : icon ? 'text-ink' : 'text-vif'}`} data-testid={testId}><span className={textValue ? 'min-w-0 whitespace-normal [overflow-wrap:anywhere]' : long ? 'min-w-0 [overflow-wrap:anywhere]' : 'whitespace-nowrap'}>{figure}</span>{money && <small className="sr-only min-[701px]:not-sr-only min-[701px]:!ml-1 min-[701px]:text-sm min-[701px]:font-bold"> TND</small>}</p>
      <p className={`mt-1 ${mobileReadable ? 'text-[13px]' : 'text-[11px]'} first-letter:uppercase leading-[1.25] text-[#5E584F] min-[701px]:mt-0 min-[701px]:text-[13.5px] min-[701px]:leading-snug`}>{shortLabel === label ? label : <><span className="hidden min-[701px]:inline">{label}</span><span className="min-[701px]:hidden">{shortLabel}</span></>}</p>
      {hint && <p className="hidden text-[12px] leading-snug text-[#5E584F] min-[701px]:block">{hint}</p>}
    </div>
  </div>;
}
