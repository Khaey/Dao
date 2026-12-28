'use client';
// Éléments partagés des écrans Versements (#850) et Demandes de paiement (#880).
import { useState } from 'react';
import { cn } from '../../lib/utils';
import { Button, ToolButton } from '../ui';

export type Run = (body: Record<string, unknown>, done: string) => Promise<boolean>;
export const field = 'mt-1 min-h-11 w-full rounded-field border border-deck-line bg-transparent px-3 py-2.5 text-sm text-ink focus:border-teal focus:outline-none focus:ring-4 focus:ring-teal/10';
export const label = 'block text-xs font-semibold text-ink/75';
export const Primary = ({ className, ...props }: React.ComponentProps<typeof Button>) => <Button className={cn('gap-2 rounded-field bg-vif font-bold hover:bg-teal', className)} {...props} />;
export const day = (value: string | null) => value ? new Date(value).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';

export function ReasonForm({ title, submit, busy, onSubmit, onCancel }: { title: string; submit: string; busy: boolean; onSubmit: (reason: string) => Promise<void>; onCancel: () => void }) {
  const [reason, setReason] = useState('');
  const ok = reason.trim().length >= 5;
  return <form className="space-y-2" onSubmit={e => { e.preventDefault(); if (ok && !busy) void onSubmit(reason.trim()); }}>
    <label className={label}>{title}<textarea className={cn(field, 'min-h-20')} maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} required /></label>
    <p className="text-xs text-ink/60">5 caractères au minimum. Le motif reste dans l’historique.</p>
    <div className="flex flex-wrap gap-2"><Primary type="submit" disabled={busy || !ok}>{submit}</Primary><ToolButton disabled={busy} onClick={onCancel}>Annuler</ToolButton></div>
  </form>;
}
