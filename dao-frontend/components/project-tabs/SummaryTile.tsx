import type { ReactNode } from 'react';

export type TileBand = 'orange' | 'ink' | 'amber' | 'green';
const bands: Record<TileBand, string> = { orange: 'border-t-vif', ink: 'border-t-ink', amber: 'border-t-deck-amber', green: 'border-t-deck-green' };

/** Tuile de synthèse du thème Deck (maquette 5) : bandeau haut de 4 px, cercle décoratif, icône ronde, grand chiffre, libellé. */
export default function SummaryTile({ icon, value, label, mobileLabel, hint, testId, band = 'orange', compact = false }: { icon: ReactNode; value: string; label: string; mobileLabel?: string; hint?: string | null; testId?: string; band?: TileBand; compact?: boolean }) {
  // Dans les tuiles étroites, autoriser les retours entre groupes de milliers et avant la devise.
  const displayValue = compact ? value.replace(/[\u00a0\u202f]/g, ' ') : value;
  return <div className={`relative flex min-w-0 flex-col items-start gap-1 overflow-hidden rounded-tile border border-t-4 border-deck-line bg-deck-card py-2 min-[701px]:flex-row min-[701px]:items-center ${compact ? 'px-1 min-[701px]:px-2 min-[701px]:gap-2 xl:px-3' : 'px-2 min-[701px]:gap-3.5 min-[701px]:px-[18px]'} min-[701px]:py-4 ${bands[band]}`}>
    <span aria-hidden="true" className="pointer-events-none absolute -right-[30px] -top-[30px] h-[90px] w-[90px] rounded-full border border-deck-arc/35" />
    <span aria-hidden="true" className={`hidden h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-[#FFE3CF] text-vif ${compact ? 'xl:flex' : 'min-[701px]:flex'}`}>{icon}</span>
    <div className="min-w-0"><p className={`font-bold leading-tight tabular-nums text-ink ${compact ? 'text-[12px] min-[420px]:text-[14px] min-[701px]:text-[17px] [overflow-wrap:anywhere]' : 'text-[14px] [overflow-wrap:anywhere] min-[701px]:whitespace-nowrap min-[701px]:[overflow-wrap:normal] min-[701px]:text-[22px] xl:text-[26px]'}`} data-testid={testId}>{displayValue}</p><p className="mt-0.5 text-[10.5px] leading-snug text-[#5E584F] min-[701px]:text-[12.5px]">
      {mobileLabel ? <>
        <span className="sr-only min-[701px]:not-sr-only">{label}</span>
        <span aria-hidden="true" className="min-[701px]:hidden">{mobileLabel}</span>
      </> : label}
    </p>{hint && <p className="hidden text-xs min-[701px]:block leading-normal text-[#5E584F] min-[701px]:text-[12.5px]">{hint}</p>}</div>
  </div>;
}
