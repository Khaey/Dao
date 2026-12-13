'use client';
// #619 C4/S3 — client de la galerie des preuves (lecture seule ; droits et niveaux calculés en base).
import { supabaseBrowser } from '../../lib/supabase-browser';

export type ProofLevel = 'declared' | 'photographed' | 'observed' | 'accepted';
export type ProofItem = {
  id: string; created_at: string; kind: 'journal' | 'inspection' | 'reserve'; source_id: string; award_item_id: string;
  lot_title: string; document_id: string; name: string; mime_type: string; level: ProofLevel; contested: boolean;
};
export type ProofsPage = { items: ProofItem[]; summary: Record<ProofLevel | 'contested', number> | null };

export const PROOF_LABELS: Record<ProofLevel, string> = { declared: 'Déclaré', photographed: 'Photographié', observed: 'Constaté', accepted: 'Accepté' };
export const PROOF_TONES = { declared: 'neutral', photographed: 'waiting', observed: 'action', accepted: 'success' } as const;
export const PROOF_KIND_LABELS: Record<ProofItem['kind'], string> = { journal: 'Carnet', inspection: 'Contrôle', reserve: 'Réserve' };

export async function fetchProofs(projectId: string, filters: { lotId?: string; level?: string; before?: ProofItem | null }): Promise<ProofsPage> {
  const { data: session } = await supabaseBrowser().auth.getSession();
  if (!session.session) throw new Error('Session expirée.');
  const q = new URLSearchParams({ project_id: projectId, limit: '24' });
  if (filters.lotId) q.set('lot_id', filters.lotId);
  if (filters.level) q.set('level', filters.level);
  if (filters.before) { q.set('before_created_at', filters.before.created_at); q.set('before_id', filters.before.id); }
  const response = await fetch('/api/projects/proofs?' + q, { headers: { Authorization: 'Bearer ' + session.session.access_token } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.error ?? 'Preuves indisponibles.');
  return body.data as ProofsPage;
}
