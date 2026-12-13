import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

/**
 * #635: REAL JWT / RLS on the DISPOSABLE Supabase CI stack.
 * The old AI route only proposes a new text description for an existing lot.
 * It must never create a project work, price, takeoff or paid financial event.
 */
test('#635 legacy lot-scope proposal: real JWT, draft lineage and immutable history', async t => {
  const url = process.env.DAO_SUPABASE_URL!;
  assert.equal(url, 'http://127.0.0.1:54321', 'No DEV or PROD writes from integration tests');
  const pub = process.env.DAO_SUPABASE_PUBLISHABLE_KEY!, secret = process.env.DAO_SUPABASE_SECRET_KEY!;
  assert.ok(pub && secret);
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, secret, opts), anon = createClient(url, pub, opts);
  const pass = 'Legacy!'+randomUUID();
  async function account(role: 'client' | 'other') {
    const email = 'legacy635-'+role+'-'+randomUUID()+'@example.invalid';
    const u = await admin.auth.admin.createUser({ email, password: pass, email_confirm: true });
    assert.ifError(u.error);
    const db = createClient(url, pub, opts);
    assert.ifError((await db.auth.signInWithPassword({ email, password: pass })).error);
    assert.ifError((await admin.from('profiles').insert({ user_id: u.data.user!.id, display_name: role })).error);
    assert.ifError((await admin.from('user_roles').insert({ user_id: u.data.user!.id, role: 'client' })).error);
    return { id: u.data.user!.id, db };
  }
  const owner=await account('client'),other=await account('other');
  const gov=(await admin.from('governorates').select('id').eq('code','E2E_TEST').single());
  assert.ifError(gov.error);
  const trade=(await admin.from('trades').select('id').eq('code','plumbing').single());
  assert.ifError(trade.error);
  const project=(await admin.from('projects').insert({ client_id: owner.id }).select('id').single());
  assert.ifError(project.error);
  const projectId=project.data!.id;
  const draft=(await admin.from('project_versions').insert({
    project_id: projectId, version_no: 1, title: 'Lot mock réel', description: 'Brouillon',
    governorate_id: gov.data!.id, status: 'draft',
  }).select('id').single());assert.ifError(draft.error);
  const request=(await admin.from('project_requests').insert({ project_id: projectId }).select('id').single());
  assert.ifError(request.error);
  const requestId=request.data!.id;
  const rv1=(await admin.from('project_request_versions').insert({
    project_id:projectId,request_id:requestId,version_no:1,trade_id:trade.data!.id,
    title:'Peinture',scope:'Description originale',
  }).select('id').single());assert.ifError(rv1.error);
  assert.ifError((await admin.from('project_version_requests').insert({
    project_id: projectId, project_version_id: draft.data!.id, request_version_id: rv1.data!.id,
  })).error);
  const count=async(table:string) => {
    const r=await admin.from(table).select('id',{count:'exact',head:true}).eq('project_id',projectId);
    assert.ifError(r.error);return r.count??0;
  };
  const initialWorks=await count('project_work_items');
  const generate=(db:any,desc='Proposition de périmètre') => db.rpc('generate_ai_proposal',{
    p_project_id:projectId,p_request_id:requestId,p_source_description:desc,
  });
  const accept=(db:any,id:string) => db.rpc('accept_ai_proposal',{p_proposal_id:id});

  await t.test('unauthenticated and foreign Client cannot generate proposals',async()=>{
    assert.ok((await generate(anon)).error);
    assert.equal((await generate(other.db)).error?.code,'42501');
  });
  let first:any;
  await t.test('mock proposal is bound to the exact draft lot version',async()=>{
    const r=await generate(owner.db,'Peinture des murs, deux couches');
    assert.ifError(r.error);first=r.data;
    assert.equal(first.base_request_version_id,rv1.data!.id);
    assert.equal(first.status,'proposed');
    const run=(await admin.from('ai_runs').select('provider,model,raw_result').eq('id',first.run_id).single());
    assert.ifError(run.error);assert.equal(run.data?.provider,'mock');
    assert.equal(run.data?.model,'dao-mvp-mock-v1');
    assert.equal(run.data?.raw_result?.proposal_kind,'lot_scope_text');
    assert.equal((await generate(other.db)).error?.code,'42501');
    assert.equal((await accept(other.db,first.id)).error?.code,'42501');
    assert.equal(await count('project_work_items'),initialWorks);
  });
  await t.test('acceptance adds only version 2 of the SAME lot; replay forbidden',async()=>{
    const accepted=await accept(owner.db,first.id);
    assert.ifError(accepted.error);assert.equal(accepted.data.version_no,2);
    assert.ok(accepted.data.scope.includes('Peinture des murs'));
    const all=await admin.from('project_request_versions').select('version_no,scope').eq('request_id',requestId).order('version_no');
    assert.ifError(all.error);assert.equal(all.data?.length,2);
    assert.equal(all.data?.[0].scope,'Description originale');
    const proposal=await admin.from('ai_proposals').select('status').eq('id',first.id).single();
    assert.ifError(proposal.error);assert.equal(proposal.data?.status,'accepted');
    assert.equal((await accept(owner.db,first.id)).error?.code,'42501');
    assert.equal(await count('project_work_items'),initialWorks);
  });
  await t.test('stale proposal after another edit is rejected without modifying state',async()=>{
    const pending=await generate(owner.db,'Périmètre périmé');
    assert.ifError(pending.error);
    const rv3=await admin.from('project_request_versions').insert({
      project_id:projectId,request_id:requestId,version_no:3,trade_id:trade.data!.id,
      title:'Peinture',scope:'Édition manuelle préservée',
    }).select('id').single();assert.ifError(rv3.error);
    const lastLink=(await admin.from('project_version_requests').select('request_version_id')
      .eq('project_version_id',draft.data!.id).single());
    assert.ifError(lastLink.error);
    assert.ifError((await admin.from('project_version_requests').delete().eq('project_version_id',draft.data!.id)
      .eq('request_version_id',lastLink.data!.request_version_id)).error);
    assert.ifError((await admin.from('project_version_requests').insert({
      project_id:projectId,project_version_id:draft.data!.id,request_version_id:rv3.data!.id,
    })).error);
    assert.equal((await accept(owner.db,pending.data.id)).error?.code,'23514');
    const original=await admin.from('ai_proposals').select('status').eq('id',pending.data.id).single();
    assert.ifError(original.error);assert.equal(original.data?.status,'proposed');
    const rejected=await owner.db.rpc('reject_ai_proposal',{p_proposal_id:pending.data.id});
    assert.ifError(rejected.error);assert.equal(rejected.data.status,'rejected');
  });
  await t.test('a newer non-draft project version prevents old draft acceptance',async()=>{
    const pending=await generate(owner.db,'Suggestion avant revue');
    assert.ifError(pending.error);
    const review=await admin.from('project_versions').insert({
      project_id:projectId,version_no:2,title:'Version revue',description:'En cours',
      governorate_id:gov.data!.id,status:'client_review',
    });assert.ifError(review.error);
    assert.equal((await accept(owner.db,pending.data.id)).error?.code,'23514');
    assert.equal((await generate(owner.db,'Après revue')).error?.code,'23514');
    const rows=await admin.from('project_request_versions').select('id').eq('request_id',requestId);
    assert.ifError(rows.error);assert.equal(rows.data?.length,3);
    assert.equal(await count('project_work_items'),initialWorks);
  });
  await t.test('concurrent acceptance vs review never edits a reviewed lot',async()=>{
    // Real independent requests to disposable Postgres exercise the
    // publication lock order. Exactly one legal outcome is allowed:
    // acceptance before review (revision 2) or rejection after review (v1).
    const p2=await admin.from('projects').insert({client_id:owner.id}).select('id').single();
    assert.ifError(p2.error);const pid=p2.data!.id;
    const pv=await admin.from('project_versions').insert({
      project_id:pid,version_no:1,title:'Concurrence #635',description:'Lot en brouillon',
      governorate_id:gov.data!.id,status:'draft',
      desired_start_date:'2027-01-15',desired_end_date:'2027-02-01',
    }).select('id').single();assert.ifError(pv.error);
    const req=await admin.from('project_requests').insert({project_id:pid}).select('id').single();
    assert.ifError(req.error);
    const rv=await admin.from('project_request_versions').insert({
      project_id:pid,request_id:req.data!.id,version_no:1,trade_id:trade.data!.id,
      title:'Révision concurrente',scope:'Périmètre original'
    }).select('id').single();assert.ifError(rv.error);
    assert.ifError((await admin.from('project_version_requests').insert({
      project_id:pid,project_version_id:pv.data!.id,request_version_id:rv.data!.id,
    })).error);
    const proposed=await owner.db.rpc('generate_ai_proposal',{
      p_project_id:pid,p_request_id:req.data!.id,p_source_description:'Reformulation avant revue',
    });assert.ifError(proposed.error);
    const [accepted,submitted]=await Promise.all([
      owner.db.rpc('accept_ai_proposal',{p_proposal_id:proposed.data.id}),
      owner.db.rpc('submit_project_for_review',{p_project_id:pid}),
    ]);
    assert.ifError(submitted.error);
    if (accepted.error) assert.equal(accepted.error.code,'23514',
      'only the rejected-on-review version conflict is legitimate');
    const versions=await admin.from('project_request_versions').select('id,version_no')
      .eq('request_id',req.data!.id).order('version_no');
    assert.ifError(versions.error);
    assert.equal(versions.data?.length,accepted.error ? 1 : 2);
    const proposal=await admin.from('ai_proposals').select('status')
      .eq('id',proposed.data.id).single();
    assert.ifError(proposal.error);
    assert.equal(proposal.data?.status,accepted.error ? 'proposed' : 'accepted');
    const currentProject=await admin.from('project_versions').select('status')
      .eq('id',pv.data!.id).single();
    assert.ifError(currentProject.error);assert.equal(currentProject.data?.status,'client_review');
    const works=await admin.from('project_work_items').select('id',{count:'exact',head:true})
      .eq('project_id',pid);
    assert.ifError(works.error);assert.equal(works.count,0,
      'concurrent legacy scope text must never select or mutate an ouvrage');
  });
});
