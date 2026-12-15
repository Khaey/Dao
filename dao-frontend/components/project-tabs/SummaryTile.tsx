import type { ReactNode } from 'react';

/** Pastille de synthèse de la maquette validée (#619) : icône ronde orange pâle, grand chiffre, libellé, indice facultatif. */
export default function SummaryTile({ icon, value, label, hint, testId }: { icon: ReactNode; value: string; label: string; hint?: string | null; testId?: string }) {
  return <div className="flex min-w-0 items-center gap-2.5 rounded-panel border border-[#e7ded2] bg-[#fbf8f4] px-3 py-3 min-[701px]:gap-[14px] min-[701px]:px-[18px] min-[701px]:py-4">
    <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-vif/15 text-vif min-[701px]:h-11 min-[701px]:w-11">{icon}</span>
    <div className="min-w-0"><p className="text-[22px] font-bold leading-[1.1] tabular-nums text-ink min-[701px]:text-[30px]" data-testid={testId}>{value}</p><p className="text-xs leading-normal text-[#6b6f6e] min-[701px]:text-[13px]">{label}</p>{hint && <p className="text-xs leading-normal text-[#6b6f6e] min-[701px]:text-[13px]">{hint}</p>}</div>
  </div>;
}
