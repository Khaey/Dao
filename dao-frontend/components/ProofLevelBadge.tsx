'use client';
import { StatusBadge } from './ui';
import { proofLevel, proofTone, PROOF_LEVEL_LABELS, type ProofInput } from '../../dao-backend/src/project-journey/proof-level';

/** #619 C4 — pastille « Déclaré / Photographié / Constaté / Accepté » (+ « contesté »), calculée depuis les sources existantes. */
export default function ProofLevelBadge(props: ProofInput) {
  const result = proofLevel(props);
  return <span className="inline-flex flex-wrap items-center gap-1.5" data-testid="proof-level">
    <StatusBadge tone={proofTone(result)}>{PROOF_LEVEL_LABELS[result.level]}</StatusBadge>
    {result.contested && <StatusBadge tone="problem">Contesté</StatusBadge>}
  </span>;
}
