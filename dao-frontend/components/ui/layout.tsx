'use client';
// #619 F1 — Briques de page communes, aux jetons de l'identité du deck (#612).
// Cartes pour la synthèse (StatCard), barre de filtres compacte (FilterBar : pas de bouton pleine
// largeur, tout sur une ligne qui se replie), panneau latéral de détail (SidePanel) et pastille d'état.
import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';

export function PageHeader({ eyebrow, title, description, actions, aside }: { eyebrow?: string; title: string; description?: ReactNode; actions?: ReactNode; aside?: ReactNode }) {
  return <header className="flex flex-wrap items-end justify-between gap-4">
    <div className="min-w-0 space-y-1">
      {eyebrow && <p className="text-xs font-bold uppercase tracking-[0.16em] text-teal">{eyebrow}</p>}
      <h1 className="text-3xl font-bold tracking-tight text-ink">{title}</h1>
      {description && <p className="max-w-2xl text-sm text-black/55">{description}</p>}
    </div>
    {(actions || aside) && <div className="flex flex-wrap items-center gap-2">{aside}{actions}</div>}
  </header>;
}

/** `compact` : sous 640 px, seulement le chiffre et un libellé court, pour tenir à plusieurs sur une ligne. */
export function StatCard({ label, shortLabel, value, hint, tone = 'neutral', progress, compact = false }: { label: string; shortLabel?: string; value: ReactNode; hint?: ReactNode; tone?: 'neutral' | 'action' | 'waiting' | 'success' | 'problem'; progress?: number; compact?: boolean }) {
  const bar = { neutral: 'bg-ink', action: 'bg-vif', waiting: 'bg-deck-amber', success: 'bg-deck-green', problem: 'bg-red-600' }[tone];
  return <div className={cn('relative min-w-0 overflow-hidden rounded-tile border border-deck-line bg-deck-card', compact ? 'flex flex-col px-1.5 pb-2 pt-2.5 sm:block sm:p-4' : 'p-4')}>
    <span aria-hidden="true" className={cn('absolute inset-x-0 top-0 h-1', bar)} />
    <span aria-hidden="true" className="pointer-events-none absolute -right-[30px] -top-[30px] h-[90px] w-[90px] rounded-full border border-deck-arc/35" />
    <p className={compact ? 'order-2 mt-0.5 text-[10.5px] leading-snug text-[#5E584F] sm:mt-0 sm:text-xs sm:font-semibold sm:uppercase sm:tracking-wide sm:text-black/50' : 'text-xs font-semibold uppercase tracking-wide text-black/50'}>{compact && shortLabel ? <><span className="sr-only sm:not-sr-only">{label}</span><span aria-hidden="true" className="sm:hidden">{shortLabel}</span></> : label}</p>
    <p className={cn('font-bold tabular-nums text-ink', compact ? 'text-[12px] leading-tight [overflow-wrap:anywhere] sm:mt-1 sm:text-2xl' : 'mt-1 text-2xl')}>{compact && typeof value === 'string' ? value.replace(/[\u00a0\u202f]/g, ' ') : value}</p>
    {hint && <p className={cn('mt-1 text-xs text-black/55', compact && 'hidden sm:block')}>{hint}</p>}
    {progress != null && <div className="mt-3 h-2 overflow-hidden rounded-full bg-black/[0.07]" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}>
      <span className="block h-full rounded-full bg-vif" style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} />
    </div>}
  </div>;
}

/** Barre de filtres : la recherche prend la place libre, les autres contrôles restent compacts sur la même ligne. */
export function FilterBar({ search, filters, actions, label = 'Filtres' }: { search?: ReactNode; filters?: ReactNode; actions?: ReactNode; label?: string }) {
  return <div role="search" aria-label={label} className="flex flex-wrap items-end gap-2">
    {search && <div className="min-w-[12rem] flex-[1_1_16rem]">{search}</div>}
    {filters && <div className="flex flex-wrap items-end gap-2">{filters}</div>}
    {actions && <div className="ml-auto flex max-w-full shrink-0 flex-wrap items-center gap-2">{actions}</div>}
  </div>;
}

/** Bouton secondaire compact (jamais pleine largeur), pour les barres de filtres et d'outils. */
export function ToolButton({ className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={cn('inline-flex min-h-10 shrink-0 items-center gap-2 rounded-field border border-deck-line bg-transparent px-3 text-sm font-semibold text-ink transition hover:bg-sand focus:outline-none focus:ring-4 focus:ring-teal/15 disabled:opacity-50', className)} {...props} />;
}

const statusTones = {
  neutral: 'bg-black/[0.06] text-ink/75', action: 'bg-teal/10 text-teal', waiting: 'bg-amber-50 text-amber-800',
  success: 'bg-emerald-50 text-emerald-800', problem: 'bg-red-50 text-red-700',
} as const;
export type StatusTone = keyof typeof statusTones;
const vividTones: Record<StatusTone, string> = {
  neutral: 'bg-[#E9E3DA] text-[#555]', action: 'bg-vif text-white', waiting: 'bg-[#FFF0C9] text-[#7a5a00]',
  success: 'bg-[#1f7a4d] text-white', problem: 'bg-red-700 text-white',
};
/** Pastille d'état : un point et un libellé, jamais la couleur seule. */
export function StatusBadge({ tone = 'neutral', vivid = false, children }: { tone?: StatusTone; /** Pastille pleine de la maquette 5 (tableaux `deck`). */ vivid?: boolean; children: ReactNode }) {
  return <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap px-2.5 py-0.5 text-xs font-semibold', vivid ? cn('rounded-pill', vividTones[tone]) : cn('rounded-full', statusTones[tone]))}>
    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />{children}
  </span>;
}

/** Panneau de détail à droite (plein écran sur mobile). Échap et le bouton Fermer le referment. */
export function SidePanel({ open, title, onClose, children, footer, label }: { open: boolean; title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; label: string }) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); previous?.focus?.(); };
  }, [open, onClose]);
  if (!open) return null;
  return <div className="fixed inset-0 z-50 !mt-0 flex justify-end bg-ink/30" onClick={onClose}>
    <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label} onClick={e => e.stopPropagation()}
      className="flex h-full w-full max-w-xl flex-col bg-deck-card shadow-2xl outline-none sm:rounded-l-panel">
      <div className="flex items-start justify-between gap-3 border-b border-black/10 p-5">
        <div className="min-w-0">{title}</div>
        <button type="button" onClick={onClose} aria-label="Fermer" className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-control border border-black/10 hover:bg-sand"><X size={18} aria-hidden /></button>
      </div>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">{children}</div>
      {footer && <div className="border-t border-black/10 p-4">{footer}</div>}
    </div>
  </div>;
}
