'use client';
import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

export function CopyLine({ name, value, copy }: { name: string; value: string; copy: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  async function run() {
    try { await navigator.clipboard.writeText(copy); setState('done'); } catch { setState('failed'); }
    window.setTimeout(() => setState('idle'), 2500);
  }
  return <div className="flex items-center justify-between gap-3 py-1.5"><div className="min-w-0"><dt className="text-xs text-ink/60">{name}</dt><dd className="break-words font-semibold tabular-nums text-ink">{value}</dd></div>
    <button type="button" onClick={() => void run()} aria-label={`Copier : ${name}`} className="inline-flex min-h-10 shrink-0 items-center gap-1.5 text-sm font-semibold text-teal hover:underline">{state === 'done' ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}<span aria-live="polite">{state === 'done' ? 'Copié' : state === 'failed' ? 'Copie impossible' : 'Copier'}</span></button></div>;
}
