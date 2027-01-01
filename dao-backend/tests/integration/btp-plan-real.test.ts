import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

// Only the disposable Supabase stack in CI. Never use a shared DEV/PROD project.
test('real JWTs: central plan workspaces, replay, permissions and concurrent revisions', async () => {
  const url = process.env.DAO_SUPABASE_URL!, key = process.env.DAO_SUPABASE_PUBLISHABLE_KEY!, secret = process.env.DAO_SUPABASE_SECRET_KEY!;
  assert.ok(url && key && secret);
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, secret, options);
  const password = 'Plan!' + randomUUID();
  async function user(role: string) {
    const email = 'plan-' + randomUUID() + '@example.invalid';
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    assert.ifError(created.error);
    const id = created.data.user!.id;
    assert.ifError((await admin.from('profiles').insert({ user_id: id, display_name: 'Plan test' })).error);
    assert.ifError((await admin.from('user_roles').insert({ user_id: id, role })).error);
    const db = createClient(url, key, options);
    assert.ifError((await db.auth.signInWithPassword({ email, password })).error);
    return { id, db, email };
  }
  const owner = await user('client'), other = await user('client'), manager = await user('dao_reviewer');
  const second = createClient(url, key, options);
  assert.ifError((await second.auth.signInWithPassword({ email: owner.email, password })).error);
  const project = await admin.from('projects').insert({ client_id: owner.id }).select('id').single(); assert.ifError(project.error);
  const p = project.data!.id;
  assert.ifError((await admin.from('review_assignments').insert({ project_id: p, reviewer_id: manager.id, assigned_at: new Date().toISOString() })).error);
  const lot = await admin.from('project_requests').insert({ project_id: p }).select('id').single(); assert.ifError(lot.error);
  const version = await admin.from('btp_catalog_versions').select('id').eq('country_code', 'TN').eq('status', 'published').order('effective_from', { ascending: false }).limit(1).single(); assert.ifError(version.error);
  const work = await admin.from('btp_works').select('id').eq('catalog_version_id', version.data!.id).eq('code', 'btp_work_terrace').single(); assert.ifError(work.error);
  const item = await admin.from('project_work_items').insert({ project_id: p, request_id: lot.data!.id,
    catalog_version_id: version.data!.id, work_id: work.data!.id, work_code: 'btp_work_terrace', label: 'Terrasse',
    unit_code: 'm2', origin: 'manual', created_by: owner.id }).select('id').single(); assert.ifError(item.error);
  const document = await admin.from('documents').insert({ project_id: p, owner_id: owner.id, object_path: 'project/' + p + '/' + randomUUID() + '.pdf',
    original_name: 'plan.pdf', mime_type: 'application/pdf', size_bytes: 10, status: 'approved', share_scope: 'owner_only' }).select('id').single(); assert.ifError(document.error);
  const family = await admin.from('document_families').insert({ project_id: p, created_by: owner.id, title: 'RDC', category: 'plan', visibility: 'project' }).select('id').single(); assert.ifError(family.error);
  const rev = await admin.from('document_revisions').insert({ project_id: p, family_id: family.data!.id, document_id: document.data!.id, revision_no: 1, created_by: owner.id }).select('id').single(); assert.ifError(rev.error);
  const pt = (x: number, y: number) => ({ x, y });
  const workPlan = { documentId: document.data!.id, revisionId: rev.data!.id, page: 1,
    marks: [pt(0,0),pt(100,0),pt(0,10),pt(100,10)], zone: [], multipleScales: false,
    first: '5', second: '5', acceptedScale: true, traces: [{ id: '1', kind: 'piece', name: 'Terrasse',
      points: [pt(0,20),pt(100,20),pt(100,100),pt(0,100)], height: '', heightConfirmed: false,
      thickness: '', openings: [], openingsConfirmed: true }] };
  const save = (db: typeof second, expected: number, work: typeof workPlan) => db.rpc('btp_plan_save_v1', {
    p_project: p, p_request: lot.data!.id, p_expected: expected, p_work: work });
  const [a,b] = await Promise.all([save(owner.db,0,workPlan),save(second,0,workPlan)]);
  assert.ifError(a.error); assert.ifError(b.error); assert.equal(a.data.id,b.data.id); assert.equal(a.data.currentRevision,1);
  const id = a.data.id;
  const read = (db: typeof second) => db.rpc('btp_plan_read_v1',{p_workspace:id,p_revision:null});
  const reopened = await read(second); assert.ifError(reopened.error); assert.deepEqual(reopened.data.work,workPlan);
  assert.equal((await read(other.db)).error?.code,'42501');
  assert.equal((await save(other.db,1,workPlan)).error?.code,'42501');
  assert.ok((await owner.db.from('btp_plan_revisions').select('*')).error);
  const integrate = () => owner.db.rpc('btp_plan_integrate_v1',{p_workspace:id,p_revision:1,p_trace:'1',p_key:'floor',
    p_item:item.data!.id,p_expected_takeoff:null});
  const first = await integrate(); assert.ifError(first.error);
  const replay = await integrate(); assert.ifError(replay.error); assert.equal(replay.data.links.length,1);
  assert.equal(first.data.links[0].takeoffId,replay.data.links[0].takeoffId);
  const tk = first.data.links[0].takeoffId;
  const command = (db: typeof second, action: string) => db.rpc('btp_takeoff_command_v1',{
    p_action:action,p_input:{takeoffId:tk,expectedRevision:1},p_idempotency_key:'plan-' + randomUUID() });
  assert.ifError((await command(owner.db,'submit')).error);
  assert.ifError((await command(manager.db,'validate')).error);
  const edit = { ...workPlan, traces: [{ ...workPlan.traces[0], name: 'Terrasse révisée' }] };
  const saved = await save(second,1,edit); assert.ifError(saved.error); assert.equal(saved.data.currentRevision,2);
  assert.equal((await save(owner.db,1,{...workPlan,first:'6'})).error?.code,'40001');
  assert.equal((await integrate()).error?.code,'40001');
  const updated = await owner.db.rpc('btp_plan_integrate_v1',{p_workspace:id,p_revision:2,p_trace:'1',p_key:'floor',
    p_item:item.data!.id,p_expected_takeoff:1}); assert.ifError(updated.error);
  assert.equal(updated.data.links.at(-1).takeoffId,tk);
  const takeoff = await admin.from('btp_takeoffs').select('current_revision,validated_revision').eq('id',tk).single();
  assert.ifError(takeoff.error); assert.deepEqual(takeoff.data,{current_revision:2,validated_revision:1});
});
