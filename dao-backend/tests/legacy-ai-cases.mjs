import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

/**
 * #635 PGlite SQL tests with isolated JWT actors. These fixtures never
 * leave the disposable local database and never touch Supabase DEV.
 */
export async function legacyAiCases(db, test, { U, as, gov, trade }) {
  async function fixture() {
    const p = randomUUID(), pv = randomUUID(), r = randomUUID(), rv = randomUUID();
    await db.query('insert into public.projects(id,client_id) values($1,$2)', [p,U.clientA]);
    await db.query("insert into public.project_versions(id,project_id,version_no,title,description,governorate_id,status) values($1,$2,1,'AI test','Brouillon test',$3,'draft')",
      [pv,p,gov]);
    await db.query('insert into public.project_requests(id,project_id) values($1,$2)', [r,p]);
    await db.query("insert into public.project_request_versions(id,request_id,project_id,version_no,trade_id,title,scope) values($1,$2,$3,1,$4,'Peinture','Murs existants')",
      [rv,r,p,trade]);
    await db.query('insert into public.project_version_requests(project_id,project_version_id,request_version_id) values($1,$2,$3)', [p,pv,rv]);
    return { p, pv, r, rv };
  }
  async function asRole(role,sql,args) {
    // The local.mjs as() wrapper resets ROLE in finally. An expected SQL
    // failure would abort the transaction and hide the original SQLSTATE
    // unless its savepoint is rolled back BEFORE the role reset.
    return as(role, async () => {
      await db.exec('savepoint legacy_ai_rpc');
      try {
        const row = (await db.query(sql,args)).rows[0];
        await db.exec('release savepoint legacy_ai_rpc');
        return row;
      } catch (error) {
        await db.exec('rollback to savepoint legacy_ai_rpc; release savepoint legacy_ai_rpc');
        throw error;
      }
    });
  }
  async function denied(fn,code) {
    await db.exec('savepoint expected_rejection');
    try {
      await assert.rejects(fn, e => { if (e.code !== code) throw Error('SQLSTATE expected '+code+', got '+(e.code??'unknown')+': '+String(e.message).slice(0,200)); return true; });
    } finally {
      await db.exec('rollback to savepoint expected_rejection; release savepoint expected_rejection');
    }
  }
  async function inTransaction(fn) {
    await db.exec('begin');
    try { await fn(); } finally { await db.exec('rollback'); }
  }

  await test('#635 SQL legacy proposal is mock scope-only and never creates project_work_items', () => inTransaction(async () => {
    const x = await fixture();
    const previous = (await db.query('select count(*)::int as n from public.project_work_items where project_id=$1',[x.p])).rows[0].n;
    const created = (await asRole('clientA','select to_jsonb(public.generate_ai_proposal($1,$2,$3)) as proposal',
      [x.p,x.r,'Murs et plafond'])).proposal;
    assert.equal(created.base_request_version_id,x.rv);
    const runs = await db.query('select provider,model from public.ai_runs where id=$1',[created.run_id]);
    assert.deepEqual(runs.rows[0],{provider:'mock',model:'dao-mvp-mock-v1'});
    assert.equal((await db.query('select count(*)::int as n from public.project_work_items where project_id=$1',[x.p])).rows[0].n,previous);
    const accepted = (await asRole('clientA','select to_jsonb(public.accept_ai_proposal($1)) as version',[created.id])).version;
    assert.equal(accepted.version_no,2);
    assert.ok(accepted.scope.includes('Murs et plafond'));
    assert.equal((await db.query('select status from public.ai_proposals where id=$1',[created.id])).rows[0].status,'accepted');
    assert.equal((await db.query('select count(*)::int as n from public.project_work_items where project_id=$1',[x.p])).rows[0].n,previous);
    await denied(() => asRole('clientA','select public.accept_ai_proposal($1)',[created.id]),'42501');
  }));

  await test('#635 SQL refuses stale acceptance after a newer manual lot version', () => inTransaction(async () => {
    const x = await fixture();
    const created = (await asRole('clientA','select to_jsonb(public.generate_ai_proposal($1,$2,$3)) as proposal',
      [x.p,x.r,'Proposition avant modification'])).proposal;
    const latest = randomUUID();
    await db.query("insert into public.project_request_versions(id,request_id,project_id,version_no,trade_id,title,scope) values($1,$2,$3,2,$4,'Peinture','Texte plus récent')",
      [latest,x.r,x.p,trade]);
    await db.query('delete from public.project_version_requests where project_version_id=$1 and request_version_id=$2',[x.pv,x.rv]);
    await db.query('insert into public.project_version_requests(project_id,project_version_id,request_version_id) values($1,$2,$3)',[x.p,x.pv,latest]);
    await denied(() => asRole('clientA','select public.accept_ai_proposal($1)',[created.id]),'23514');
    assert.equal((await db.query('select status from public.ai_proposals where id=$1',[created.id])).rows[0].status,'proposed');
  }));

  await test('#635 SQL latest project version stops old draft proposal writes after review starts', () => inTransaction(async () => {
    const x = await fixture();
    const proposal = (await asRole('clientA','select to_jsonb(public.generate_ai_proposal($1,$2,$3)) as proposal',
      [x.p,x.r,'Avant revue'])).proposal;
    await db.query("insert into public.project_versions(id,project_id,version_no,title,description,governorate_id,status) values($1,$2,2,'En revue','Non modifiable',$3,'client_review')",
      [randomUUID(),x.p,gov]);
    await denied(() => asRole('clientA','select public.accept_ai_proposal($1)',[proposal.id]),'23514');
    await denied(() => asRole('clientA','select public.generate_ai_proposal($1,$2,$3)',[x.p,x.r,'Après revue']),'23514');
    const versions = (await db.query('select scope from public.project_request_versions where request_id=$1 order by version_no',[x.r])).rows;
    assert.equal(versions.length,1);
    assert.equal(versions[0].scope,'Murs existants');
  }));

  await test('#635 SQL denies foreign client and preserves legacy-null proposal history', () => inTransaction(async () => {
    const x = await fixture();
    await denied(() => asRole('clientB','select public.generate_ai_proposal($1,$2,$3)',[x.p,x.r,'trompeur']),'42501');
    const run = randomUUID(),prop = randomUUID();
    await db.query("insert into public.ai_runs(id,project_id,status,provider,model) values($1,$2,'succeeded','mock','legacy-v1')",[run,x.p]);
    await db.query("insert into public.ai_proposals(id,run_id,request_id,trade_id,proposed_scope,status) values($1,$2,$3,$4,'Historique','proposed')",
      [prop,run,x.r,trade]);
    await denied(() => asRole('clientB','select public.accept_ai_proposal($1)',[prop]),'42501');
    await denied(() => asRole('clientA','select public.accept_ai_proposal($1)',[prop]),'23514');
    assert.equal((await db.query('select base_request_version_id from public.ai_proposals where id=$1',[prop])).rows[0].base_request_version_id,null);
    const rejected = (await asRole('clientA','select to_jsonb(public.reject_ai_proposal($1)) as proposal',[prop])).proposal;
    assert.equal(rejected.status,'rejected');
  }));
}
