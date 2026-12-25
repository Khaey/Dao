import type { ReactNode } from 'react';
import { StatusBadge, type StatusTone } from './ui';
import { currentInsurance, frenchDay, insuranceEnd, verificationPieces, type PieceState } from '../lib/professionals';

const states: Record<PieceState, { label: string; tone: StatusTone }> = {
  approved: { label: 'Approuvée', tone: 'success' },
  ready: { label: 'À contrôler', tone: 'waiting' },
  rejected: { label: 'Refusée', tone: 'problem' },
  missing: { label: 'Manquante', tone: 'problem' },
};
/** Pièces demandées pour « Vérifié par D.A.O. » : même liste pour l'Admin et pour le professionnel. */
export default function VerificationPieces({ dossier, action }: { dossier: { files?: any[]; badge_required?: string[]; insurance_reminder_days?: number }; action?: (purpose: string, replace?: boolean) => ReactNode }) {
  const row = action ? 'basis-full sm:basis-0' : '';
  const insurance = currentInsurance(dossier.files);
  const end = insurance?.valid_until ? insuranceEnd(insurance.valid_until, dossier.insurance_reminder_days) : null;
  return <ul aria-label="Pièces pour le badge" className="divide-y divide-deck-line rounded-field border border-deck-line">
    {verificationPieces(dossier).map(piece => { const dated = piece.key === 'insurance' ? end : null; const state = piece.state === 'missing' && !piece.required ? { label: 'Manquante', tone: 'waiting' as const } : states[piece.state]; return <li key={piece.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
      <span className={`min-w-0 flex-1 text-sm ${row}`}><span className="block font-semibold text-ink">{piece.label}</span><span className="block text-xs text-black/55">{piece.required ? 'Obligatoire' : 'Demandée, sans bloquer le badge'}{dated && ` · Valable jusqu’au ${frenchDay(insurance.valid_until)}`}</span></span>
      {dated ? <StatusBadge vivid tone={dated.tone}>{dated.label}</StatusBadge> : action && piece.state === 'missing' ? null : <StatusBadge vivid tone={state.tone}>{state.label}</StatusBadge>}
      {action && ['missing', 'rejected'].includes(piece.state) ? action(piece.purposes[0]) : action && dated?.soon ? action('insurance', true) : null}
    </li>; })}
  </ul>;
}
