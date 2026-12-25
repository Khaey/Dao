import type { ReactNode } from 'react';
import { StatusBadge, type StatusTone } from './ui';
import { verificationPieces, type PieceState } from '../lib/professionals';

const states: Record<PieceState, { label: string; tone: StatusTone }> = {
  approved: { label: 'Approuvée', tone: 'success' },
  ready: { label: 'À contrôler', tone: 'waiting' },
  rejected: { label: 'Refusée', tone: 'problem' },
  missing: { label: 'Manquante', tone: 'problem' },
};
/** Pièces demandées pour « Vérifié par D.A.O. » : même liste pour l'Admin et pour le professionnel. */
export default function VerificationPieces({ dossier, action }: { dossier: { files?: any[]; badge_required?: string[] }; action?: (purpose: string) => ReactNode }) {
  const row = action ? 'basis-full sm:basis-0' : '';
  return <ul aria-label="Pièces pour le badge" className="divide-y divide-deck-line rounded-field border border-deck-line">
    {verificationPieces(dossier).map(piece => <li key={piece.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
      <span className={`min-w-0 flex-1 text-sm ${row}`}><span className="block font-semibold text-ink">{piece.label}</span><span className="block text-xs text-black/55">{piece.required ? 'Obligatoire' : 'Demandée, sans bloquer le badge'}</span></span>
      <StatusBadge vivid tone={!piece.required && piece.state === 'missing' ? 'waiting' : states[piece.state].tone}>{states[piece.state].label}</StatusBadge>
      {action && ['missing', 'rejected'].includes(piece.state) ? action(piece.purposes[0]) : null}
    </li>)}
  </ul>;
}
