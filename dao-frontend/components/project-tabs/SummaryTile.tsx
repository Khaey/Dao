import type { ReactNode } from 'react';

export type TileBand = 'orange' | 'ink' | 'amber' | 'green';
const bands: Record<TileBand, string> = { orange: 'border-t-vif', ink: 'border-t-ink', amber: 'border-t-deck-amber', green: 'border-t-deck-green' };

/** Tuile de synthèse du thème Deck (maquette 5) : bandeau haut de 4 px, cercle décoratif, icône ronde, grand chiffre, libellé. */
export default function SummaryTile({ icon, value, label, hint, testId, band = 'orange', compact = false }: { icon: ReactNode; value: string; label: string; hint?: string | null; testId?: string; band?: TileBand; compact?: boolean }) {
  return <div className={`relative flex min-w-0 items-center gap-2.5 overflow-hidden rounded-tile border border-t-4 border-deck-line bg-deck-card px-2.5 py-3 min-[701px]:gap-3.5 min-[701px]:px-[18px] min-[701px]:py-4 ${bands[band]}`}>
    <span aria-hidden="true" className="pointer-events-none absolute -right-[30px] -top-[30px] h-[90px] w-[90px] rounded-full border border-deck-arc/35" />
    <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FFE3CF] text-vif min-[701px]:h-[42px] min-[701px]:w-[42px]">{icon}</span>
    <div className="min-w-0"><p className={`text-[17px] font-bold leading-tight tabular-nums [overflow-wrap:anywhere] min-[701px]:whitespace-nowrap min-[701px]:[overflow-wrap:normal] text-ink ${compact ? 'min-[701px]:text-[17px]' : 'min-[701px]:text-[22px] xl:text-[26px]'}`} data-testid={testId}>{value}</p><p className="mt-0.5 text-[11.5px] leading-snug text-[#5E584F] min-[701px]:text-[12.5px]">{label}</p>{hint && <p className="text-xs leading-normal text-[#5E584F] min-[701px]:text-[12.5px]">{hint}</p>}</div>
  </div>;
}
