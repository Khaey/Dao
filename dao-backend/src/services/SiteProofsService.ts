import { DomainError } from '../lib/errors.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const PROOF_GALLERY_LEVELS = ['photographed', 'observed', 'accepted'] as const;

function uuid(value: unknown, name: string, optional = false) {
  if (optional && (value === null || value === undefined || value === '')) return null;
  if (typeof value !== 'string' || !UUID.test(value)) throw new DomainError(name + ' must be a UUID', 'BAD_REQUEST');
  return value.toLowerCase();
}

/** Lecture seule de la galerie des preuves (#619 C4/S3). Droits et niveaux sont calculés en SQL. */
export class SiteProofsService {
  constructor(private readonly db: { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: any; error: any }> }) {}

  async gallery(input: { projectId: unknown; lotId?: unknown; level?: unknown; beforeCreatedAt?: unknown; beforeId?: unknown; limit?: unknown }) {
    const level = input.level === null || input.level === undefined || input.level === '' ? null : String(input.level);
    if (level !== null && !(PROOF_GALLERY_LEVELS as readonly string[]).includes(level)) {
      throw new DomainError('level is not a proof level', 'BAD_REQUEST');
    }
    const beforeId = uuid(input.beforeId, 'before_id', true);
    const beforeAt = input.beforeCreatedAt === null || input.beforeCreatedAt === undefined || input.beforeCreatedAt === ''
      ? null : String(input.beforeCreatedAt);
    if (beforeAt !== null && Number.isNaN(Date.parse(beforeAt))) throw new DomainError('before_created_at invalid', 'BAD_REQUEST');
    if ((beforeAt === null) !== (beforeId === null)) throw new DomainError('complete cursor required', 'BAD_REQUEST');
    const limit = input.limit === null || input.limit === undefined || input.limit === '' ? null : Number(input.limit);
    if (limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 60)) throw new DomainError('limit must be 1-60', 'BAD_REQUEST');
    const { data, error } = await this.db.rpc('site_proofs_gallery_v1', {
      p_project_id: uuid(input.projectId, 'project_id'),
      p_award_item_id: uuid(input.lotId, 'lot_id', true),
      p_level: level,
      p_before_created_at: beforeAt,
      p_before_id: beforeId,
      p_limit: limit,
    });
    if (error) throw error;
    if (!data) throw new DomainError('Proofs unavailable', 'UNAVAILABLE');
    return data;
  }
}
