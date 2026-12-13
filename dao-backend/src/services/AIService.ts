import { DomainError } from '../lib/errors.js';

/** Stable, non-breaking discriminator for historical LOT-SCOPE-TEXT proposals.
 * This is intentionally NOT the BTP creation assistant, works selection,
 * validated takeoff or price projection.
 */
export const LEGACY_AI_SCOPE_CONTRACT_VERSION = 1 as const;
export type LegacyAiScopeContract = {
  proposalKind: 'lot_scope_text';
  contractVersion: 1;
  base_request_version_id?: string | null;
};
function scopeProposal<T extends Record<string, unknown> | null>(proposal: T) {
  return proposal == null ? proposal : {
    ...proposal, proposalKind: 'lot_scope_text' as const,
    contractVersion: LEGACY_AI_SCOPE_CONTRACT_VERSION,
  };
}

export class AIService {
  constructor(private readonly db: any) {}

  async generate(input: Record<string, unknown>) {
    if (!input.project_id || !input.request_id) {
      throw new DomainError('Project and request are required', 'BAD_REQUEST');
    }
    const { data, error } = await this.db.rpc('generate_ai_proposal', {
      p_project_id: input.project_id,
      p_request_id: input.request_id,
      p_source_description: input.source_description ?? null,
    });
    if (error) throw error;
    return scopeProposal(data);
  }

  async proposals(projectId: string) {
    const { data, error } = await this.db
      .from('ai_proposals')
      .select('id,run_id,request_id,trade_id,proposed_scope,status,created_at,base_request_version_id,ai_runs!inner(project_id)')
      .eq('ai_runs.project_id', projectId)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data ?? []).map((proposal: Record<string, unknown>) => scopeProposal(proposal));
  }

  async accept(proposalId: string) {
    const { data, error } = await this.db.rpc('accept_ai_proposal', { p_proposal_id: proposalId });
    if (error) throw error;
    return data;
  }

  async reject(proposalId: string) {
    const { data, error } = await this.db.rpc('reject_ai_proposal', { p_proposal_id: proposalId });
    if (error) throw error;
    return scopeProposal(data);
  }
}
