import { cn } from '../../lib/utils';

export function Button({ className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button className={cn('inline-flex min-h-10 items-center justify-center rounded-control bg-teal px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-tealdark focus:outline-none focus:ring-4 focus:ring-teal/20 disabled:cursor-not-allowed disabled:opacity-50', className)} {...props} />;
}

export function Input({ className, pattern, inputMode, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  const legacyTunisianPhone = pattern === '\\+216[0-9]{8}';
  return <input className={cn('w-full rounded-field border border-deck-line bg-transparent px-3.5 py-3 text-sm outline-none transition placeholder:text-black/35 focus:border-teal focus:ring-4 focus:ring-teal/10', className)} pattern={legacyTunisianPhone ? undefined : pattern} inputMode={legacyTunisianPhone ? 'tel' : inputMode} {...props} />;
}

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-panel border border-deck-line bg-deck-card p-5', className)} {...props} />;
}

// One status palette: teal = action, amber = waiting, green = done, red = problem, neutral = information.
// `vivid` : pastilles pleines de la maquette 5, pour les tableaux `deck`.
export function Badge({ children, tone = 'neutral', vivid = false }: { children: React.ReactNode; tone?: 'neutral' | 'teal' | 'clay' | 'red' | 'waiting' | 'success'; vivid?: boolean }) {
  const full = { neutral: 'bg-[#E9E3DA] text-[#555]', teal: 'bg-vif text-white', clay: 'bg-[#FDDCC4] text-[#8a3b07]', red: 'bg-red-700 text-white', waiting: 'bg-[#FFF0C9] text-[#7a5a00]', success: 'bg-[#1f7a4d] text-white' };
  const tones = { neutral: 'bg-sand text-ink', teal: 'bg-teal/10 text-teal', clay: 'bg-clay/10 text-clay', red: 'bg-red-50 text-red-700', waiting: 'bg-amber-50 text-amber-800', success: 'bg-emerald-50 text-emerald-800' };
  return <span className={cn('inline-flex items-center rounded-control px-2 py-0.5 text-xs font-semibold', vivid ? full[tone] : tones[tone])}>{children}</span>;
}

export function Switch({ checked, label, disabled, onChange }: { checked: boolean; label: string; disabled?: boolean; onChange: () => void }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={onChange}
    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition focus:outline-none focus-visible:ring-4 focus-visible:ring-teal/25 disabled:opacity-50 ${checked ? 'bg-teal' : 'bg-black/20'}`}>
    <span aria-hidden="true" className={`inline-block h-5 w-5 rounded-full bg-white shadow transition ${checked ? 'translate-x-6' : 'translate-x-1'}`} />
  </button>;
}

export function SectionHeading({ eyebrow, title, description, action }: { eyebrow?: string; title: string; description?: string; action?: React.ReactNode }) {
  return <div className="flex flex-wrap items-end justify-between gap-3"><div>{eyebrow && <p className="text-xs font-bold uppercase tracking-[0.16em] text-teal">{eyebrow}</p>}<h2 className="mt-1 text-xl font-bold tracking-tight text-ink">{title}</h2>{description && <p className="mt-1 max-w-2xl text-sm text-black/55">{description}</p>}</div>{action}</div>;
}

// #619 F1 — composants de gestion communs (une seule implémentation, jetons du deck).
export * from './data-table';
export * from './layout';
export * from './confirm';
