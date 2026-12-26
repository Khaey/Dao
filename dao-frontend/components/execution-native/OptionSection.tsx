'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

/** Option du suivi (Ahmed, 25/12/2026) : une ligne repliée, ouverte d'elle-même seulement si elle sert déjà. */
export default function OptionSection({ title, help, used, children }: { title: string; help: ReactNode; used: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(used);
  // S'ouvre quand l'option commence à servir ; ne se referme jamais toute seule pendant une saisie.
  useEffect(() => { if (used) setOpen(true); }, [used]);
  return <details open={open} onToggle={event => setOpen(event.currentTarget.open)} className="group rounded-panel border border-deck-line bg-deck-card">
    <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-panel px-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal [&::-webkit-details-marker]:hidden">
      <h3 className="min-w-0 flex-1 text-sm font-bold text-ink">{title}</h3>
      {!used && <span className="text-xs text-ink/60 group-open:hidden">facultatif</span>}
      <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-ink/60 transition group-open:rotate-180" />
    </summary>
    <div className="space-y-3 px-4 pb-4"><p className="text-xs text-black/60">{help}</p>{children}</div>
  </details>;
}
