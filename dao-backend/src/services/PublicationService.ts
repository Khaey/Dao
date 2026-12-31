/** The database remains the final arbiter: this is a friendly validation layer. */
export const PUBLICATION_DEADLINE_MESSAGE =
  'La date limite des offres doit être postérieure à la date de publication. Choisissez une date future ou laissez ce champ vide.';

export const DIRECT_LOT_PUBLICATION_MESSAGE =
  'Un lot confié directement à un artisan ou avec une invitation en attente ne peut pas être publié. Retirez-le de la sélection.';

function directLotPublication(): Error & { code: string } {
  return Object.assign(new Error(DIRECT_LOT_PUBLICATION_MESSAGE), { code: 'BAD_REQUEST' });
}

function badDeadline(): Error & { code: string } {
  return Object.assign(new Error(PUBLICATION_DEADLINE_MESSAGE), { code: 'BAD_REQUEST' });
}

export class PublicationService {
  constructor(private readonly db: any) {}

  async publish(input: Record<string, unknown>) {
    let deadline: string | null = null;
    const supplied = input.submission_deadline;
    if (supplied != null && supplied !== '') {
      // Only timestamp strings with an explicit timezone are accepted by this API.
      // datetime-local is converted to UTC by the browser before submission.
      if (typeof supplied !== 'string'
        || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(supplied)) {
        throw badDeadline();
      }
      const parsed = Date.parse(supplied);
      if (!Number.isFinite(parsed) || parsed <= Date.now()) throw badDeadline();
      deadline = new Date(parsed).toISOString();
    }
    // Friendly, fail-closed API preflight for lots with an explicit existing
    // relationship. This is NOT a substitute for an atomic database guard:
    // the publication RPC and invitation/assignment commands must share the
    // project lock in the next #1114 schema tranche. No old lot is reclassified.
    if (typeof input.project_id === 'string' && Array.isArray(input.request_ids)
        && input.request_ids.length > 0 && input.request_ids.every(id => typeof id === 'string')) {
      const [requests, invitations] = await Promise.all([
        this.db.from('project_requests').select('id,contractor_member_id')
          .eq('project_id', input.project_id).in('id', input.request_ids),
        this.db.from('project_invitations').select('principal_request_id')
          .eq('project_id', input.project_id).eq('expected_role', 'contractor')
          .eq('status', 'pending').gt('expires_at', new Date().toISOString())
          .in('principal_request_id', input.request_ids),
      ]);
      if (requests.error) throw requests.error;
      if (invitations.error) throw invitations.error;
      if (requests.data?.some((row: { contractor_member_id: string | null }) => row.contractor_member_id !== null)
          || invitations.data?.length) throw directLotPublication();
    }

    const { data, error } = await this.db.rpc('publish_project', {
      p_project_id: input.project_id,
      p_visibility: input.visibility,
      p_request_ids: input.request_ids ?? null,
      p_contractor_ids: input.contractor_ids ?? null,
      p_submission_deadline: deadline,
    });
    if (error) {
      // Publication might cross its deadline during the RPC. Only translate
      // this exact DB constraint, never suppress an unrelated constraint.
      if (error.code === '23514' && /\bpublications_check\b/.test(String(error.message ?? ''))) {
        throw badDeadline();
      }
      throw error;
    }
    return data;
  }

  async get(id: string) {
    const { data, error } = await this.db.from('publications').select('*').eq('id', id).single();
    if (error) throw error;
    return data;
  }

  async close(id: string) {
    const { data, error } = await this.db.from('publications')
      .update({ status: 'closed', closed_at: new Date().toISOString() }).eq('id', id).select().single();
    if (error) throw error;
    return data;
  }
}
