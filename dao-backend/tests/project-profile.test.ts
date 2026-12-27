import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PROJECT_SCALES, PROJECT_USAGES, isProjectScale, isProjectUsage, projectScaleLabel, projectUsageLabel, simulatorProfile } from '../src/project-profile/contract.js';
import { ProjectService } from '../src/services/ProjectService.js';
import { createProjectAssistantHandler } from '../src/server/projectAssistantHandler.js';

// #619 S2 — contrat unique des usages et échelles (partagé avec #614).
test('project profile contract: closed codes, French labels, same lists as the database checks', () => {
  assert.deepEqual(PROJECT_USAGES.map(u => u.code), ['unspecified', 'housing_individual', 'housing_collective', 'health', 'education', 'industry', 'retail', 'office', 'logistics', 'hospitality', 'infrastructure', 'other']);
  assert.deepEqual(PROJECT_SCALES.map(s => s.code), ['unspecified', 'small_works', 'dwelling', 'building', 'multi_building']);
  assert.equal(projectUsageLabel('housing_collective'), 'Logement collectif');
  assert.equal(projectScaleLabel('multi_building'), 'Programme multi-bâtiments');
  assert.equal(projectUsageLabel('castle'), 'Non précisé');
  assert.ok(isProjectUsage('health') && !isProjectUsage('house') && !isProjectUsage(null));
  assert.ok(isProjectScale('building') && !isProjectScale('huge'));
  const migration = readFileSync(new URL('../../supabase/migrations/20261213161500_project_usage_scale_v1.sql', import.meta.url), 'utf8');
  const sqlList = (pattern: RegExp) => [...migration.match(pattern)![1].matchAll(/'([a-z_]+)'/g)].map(m => m[1]);
  assert.deepEqual(sqlList(/usage_code in \(([^)]*)\)/), PROJECT_USAGES.map(u => u.code));
  assert.deepEqual(sqlList(/scale_code in \(([^)]*)\)/), PROJECT_SCALES.map(s => s.code));
});

test('project profile: simulator answers give a housing profile without inventing anything else', () => {
  assert.deepEqual(simulatorProfile({ kind: 'construction' }), { usageCode: 'housing_individual', scaleCode: 'dwelling' });
  assert.deepEqual(simulatorProfile({ kind: 'renovation', dwelling: 'apartment', rooms: ['bathroom'] }), { usageCode: 'unspecified', scaleCode: 'small_works' });
  // « Appartement » n'atteste pas un immeuble collectif : jamais d'inférence automatique (#614).
  assert.equal(simulatorProfile({ kind: 'renovation', dwelling: 'apartment', rooms: ['whole'] }).usageCode, 'unspecified');
  assert.deepEqual(simulatorProfile({ kind: 'renovation', dwelling: 'house', rooms: ['whole'] }), { usageCode: 'housing_individual', scaleCode: 'dwelling' });
  assert.deepEqual(simulatorProfile({ kind: 'renovation', dwelling: null, rooms: [] }), { usageCode: 'unspecified', scaleCode: 'unspecified' });
  // Audit #08 : un hangar est un bâtiment, une grande extension un logement ; piscine et clôture restent de petites interventions.
  const other = (kind: 'hangar' | 'extension' | 'pool' | 'fence', size = 0, extLevels = 1) => simulatorProfile({ kind: 'other', other: kind, extLevels, sizes: { [kind]: size } }).scaleCode;
  assert.deepEqual([other('hangar', 5000), other('hangar'), other('hangar', 40)], ['building', 'building', 'small_works']);
  assert.deepEqual([other('extension', 20), other('extension', 30, 2), other('pool', 100), other('fence', 300)], ['small_works', 'dwelling', 'small_works', 'small_works']);
});

test('project profile: draft update forwards usage and scale, keeps the other value, refuses unknown codes', async () => {
  const calls: any[] = [];
  const db: any = {
    rpc: async (name: string, args: any) => { calls.push([name, args]); return { data: { ok: true }, error: null }; },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { usage_code: 'office', scale_code: 'building' }, error: null }),
      order: () => ({ limit: () => ({ maybeSingle: async () => ({ data: { governorate_id: 'g' }, error: null }) }) }) }) }) }),
  };
  const service = new ProjectService(db);
  await service.updateDraft({ project_id: 'p', title: 'T', governorate_id: 'g', delegation_id: null, locality_id: null });
  assert.deepEqual(calls.map(c => c[0]), ['update_project_draft']);
  await service.updateDraft({ project_id: 'p', title: 'T', governorate_id: 'g', delegation_id: null, locality_id: null, usage_code: 'health' });
  assert.deepEqual(calls.at(-1), ['set_project_profile_v1', { p_project_id: 'p', p_usage: 'health', p_scale: 'building' }]);
  await assert.rejects(service.setProfile('p', 'castle', 'building'), /inconnu/);
});

test('project profile: assistant handler accepts only known codes for the draft profile', async () => {
  const seen: any[] = [];
  const service: any = { profile: async (...args: unknown[]) => { seen.push(args); return {}; } };
  const handler = createProjectAssistantHandler(service, async h => h === 'Bearer ok' ? { id: 'u1' } : null);
  const post = (body: unknown) => handler(new Request('https://dao.test/api', { method: 'POST', headers: { authorization: 'Bearer ok' }, body: JSON.stringify(body) }));
  const draftId = '00000000-0000-4000-8000-000000000001';
  assert.equal((await post({ action: 'profile', draftId, usageCode: 'castle', scaleCode: 'building' })).status, 400);
  assert.equal((await post({ action: 'profile', draftId, usageCode: 'health', scaleCode: 'building', extra: 1 })).status, 400);
  assert.equal((await post({ action: 'profile', draftId, usageCode: 'health', scaleCode: 'building' })).status, 200);
  assert.deepEqual(seen, [['u1', draftId, 'health', 'building']]);
});
