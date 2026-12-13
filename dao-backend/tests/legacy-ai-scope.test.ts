import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AIService } from '../src/services/AIService.js';

const sql = readFileSync('supabase/migrations/20261213110000_legacy_ai_lot_scope_guard_v1.sql', 'utf8');

test('#635 SQL: legacy acceptance checks draft lineage and rejects stale versions (no project-work write)', () => {
  assert.match(sql, /base_request_version_id\s+uuid/);
  assert.match(sql, /v_prop\.base_request_version_id<>v_old\.id/);
  assert.match(sql, /current draft lot version required/);
  assert.match(sql, /current draft lot version required/);
  assert.match(sql, /for update/i);
  assert.doesNotMatch(sql, /\b(insert into|update|delete from)\s+public\.project_work_items\b/i);
  assert.doesNotMatch(sql, /\b(insert into|update|delete from)\s+public\.btp_price_/i);
  assert.match(sql, /proposal_kind','lot_scope_text'/);
  assert.match(sql, /'mock','dao-mvp-mock-v1'/);
  assert.match(sql, /stale legacy proposal; regenerate/);
});

test('#635 SQL: existing mock history remains intact and no assistant draft is written by legacy', () => {
  assert.doesNotMatch(sql, /\btruncate\b|\bdrop table\b|\bdelete from public\.ai_proposals/i);
  assert.doesNotMatch(sql, /\b(insert into|update|delete from)\s+public\.project_assistant_drafts\b/i);
  assert.match(sql, /security definer set search_path=''/);
  assert.doesNotMatch(sql, /grant execute .* to anon/i);
});

test('#635: legacy service routes only to existing scope proposal RPC, not assistant/catalog engine', async () => {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const db = {
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      return { data: { id: 'legacy-id', status: 'proposed' }, error: null };
    },
  };
  const ai = new AIService(db);
  const generated = await ai.generate({ project_id: 'P', request_id: 'R', source_description: 'Scope only' });
  assert.equal(generated?.proposalKind, 'lot_scope_text');
  assert.equal(generated?.contractVersion, 1);
  const accepted = await ai.accept('legacy-id');
  assert.equal(accepted?.proposalKind, undefined, 'accept returns canonical request version, not a proposal');
  const rejected = await ai.reject('other-id');
  assert.equal(rejected?.proposalKind, 'lot_scope_text');
  assert.deepEqual(calls.map(x => x.name), [
    'generate_ai_proposal','accept_ai_proposal','reject_ai_proposal',
  ]);
  assert.deepEqual(calls[0].args, {
    p_project_id: 'P', p_request_id: 'R', p_source_description: 'Scope only',
  });
  assert.equal(calls.some(x => /takeoff|estimate|project_work_item|price/.test(x.name)), false);
});
