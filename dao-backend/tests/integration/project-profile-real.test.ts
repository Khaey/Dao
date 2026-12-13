import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

// #619 S2 — usage et échelle du chantier, avec de vrais JWT sur la pile jetable.
test('project profile: usage and scale are closed, owner-only while draft, and frozen once submitted', async () => {
  const url = process.env.DAO_SUPABASE_URL!, key = process.env.DAO_SUPABASE_PUBLISHABLE_KEY!, secret = process.env.DAO_SUPABASE_SECRET_KEY!;
  assert.equal(url, 'http://127.0.0.1:54321', 'Only disposable Supabase is authorized'); assert.ok(key); assert.ok(secret);
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, secret, opts);
  const password = 'Pf619!' + randomUUID(); const users: Record<string, { id: string; db: any }> = {};
  for (const [name, role] of Object.entries({ owner: 'client', stranger: 'client', pro: 'contractor', manager: 'dao_reviewer' })) {
    const email = `pf619-${name}-${randomUUID()}@example.invalid`;
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true }); assert.ifError(created.error);
    const id = created.data.user!.id;
    assert.ifError((await admin.from('profiles').insert({ user_id: id, display_name: 'Synth ' + name })).error);
    assert.ifError((await admin.from('user_roles').insert({ user_id: id, role })).error);
    const db = createClient(url, key, opts); assert.ifError((await db.auth.signInWithPassword({ email, password })).error);
    users[name] = { id, db };
  }
  const gov = await admin.from('governorates').select('id').limit(1).single(); assert.ifError(gov.error);
  const project = await users.owner.db.rpc('create_project_draft', { p_project_type: 'construction', p_surface_m2: null, p_desired_start_date: null, p_indicative_budget_millimes: null, p_governorate_id: gov.data.id });
  assert.ifError(project.error); const projectId = project.data.id as string;
  const read = async () => (await admin.from('projects').select('usage_code,scale_code').eq('id', projectId).single()).data!;
  const version = async () => (await admin.from('project_versions').select('usage_code,scale_code').eq('project_id', projectId).order('version_no', { ascending: false }).limit(1).single()).data!;

  assert.deepEqual(await read(), { usage_code: 'unspecified', scale_code: 'unspecified' });
  const set = (who: string, usage: string, scale: string) => users[who].db.rpc('set_project_profile_v1', { p_project_id: projectId, p_usage: usage, p_scale: scale });
  assert.ifError((await set('owner', 'health', 'building')).error);
  assert.deepEqual(await read(), { usage_code: 'health', scale_code: 'building' });
  assert.deepEqual(await version(), { usage_code: 'health', scale_code: 'building' });
  assert.equal((await set('owner', 'castle', 'building')).error?.code, '22023');
  assert.equal((await set('owner', 'health', 'huge')).error?.code, '22023');
  for (const who of ['stranger', 'pro', 'manager']) assert.equal((await set(who, 'office', 'dwelling')).error?.code, '42501', who);
  assert.equal((await users.owner.db.from('projects').update({ usage_code: 'office' }).eq('id', projectId)).error !== null || (await read()).usage_code === 'health', true);
  assert.ok((await admin.from('projects').update({ usage_code: 'castle' }).eq('id', projectId)).error, 'database check refuses unknown codes');
  const anon = createClient(url, key, opts);
  assert.ok((await anon.rpc('set_project_profile_v1', { p_project_id: projectId, p_usage: 'office', p_scale: 'dwelling' })).error);

  // Brouillon d'assistant : même contrat, propriétaire seulement.
  const draft = await admin.from('project_assistant_drafts').insert({ owner_id: users.owner.id, project_type: 'construction', description: 'Villa test', title: 'Villa test',
    proposal: { items: [] }, referential: { provider: 'test', catalogVersion: 'test' } }).select('id').single(); assert.ifError(draft.error);
  assert.ifError((await users.owner.db.rpc('set_project_assistant_draft_profile_v1', { p_draft_id: draft.data.id, p_usage: 'housing_individual', p_scale: 'dwelling' })).error);
  assert.equal((await users.stranger.db.rpc('set_project_assistant_draft_profile_v1', { p_draft_id: draft.data.id, p_usage: 'office', p_scale: 'dwelling' })).error?.code, 'P0002');
  assert.equal((await users.owner.db.rpc('set_project_assistant_draft_profile_v1', { p_draft_id: draft.data.id, p_usage: 'castle', p_scale: 'dwelling' })).error?.code, '22023');
  const d = await admin.from('project_assistant_drafts').select('usage_code,scale_code').eq('id', draft.data.id).single();
  assert.deepEqual(d.data, { usage_code: 'housing_individual', scale_code: 'dwelling' });

  // Une fois la version soumise, le profil de cette version est figé ; le chantier n'est plus en brouillon pour la RPC.
  const v = await admin.from('project_versions').select('id').eq('project_id', projectId).single(); assert.ifError(v.error);
  assert.ifError((await admin.from('project_versions').update({ status: 'client_review' }).eq('id', v.data.id)).error);
  assert.ok((await admin.from('project_versions').update({ usage_code: 'office' }).eq('id', v.data.id)).error, 'submitted version is immutable');
  assert.deepEqual(await version(), { usage_code: 'health', scale_code: 'building' });
});
