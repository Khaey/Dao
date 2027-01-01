import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Prototype only: actual fresh schema + the candidate SQL, then transaction
// rollback. No independent sessions or PostgREST; mandatory real tests remain.
export async function directLotConsultationCases(db, check, { gov, trade }) {
  await check('#1114 candidate: legacy stays intact; explicit choice, direct RPC denial and private headers', async () => {
    await db.exec('begin');
    try {
      const ids = {};
      for (const [name, role] of [['client','client'],['other','client'],['staff','dao_reviewer'],['candidate','contractor'],['known','contractor']]) {
        const id=randomUUID(); ids[name]=id;
        await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())',[id,`reference-${name}-${id}@example.invalid`]);
        await db.query('insert into public.profiles(user_id,display_name) values($1,$2)',[id,name]);
        await db.query('insert into public.user_roles(user_id,role) values($1,$2)',[id,role]);
      }
      await db.query("insert into public.contractor_profiles(user_id,business_name,verification_status) values($1,'Artisan connu','verified')",[ids.known]);
      const one=async(sql,params=[]) => (await db.query(sql,params)).rows[0];
      // Failed operations are isolated by a savepoint. Never lose the
      // original SQLSTATE to an aborted transaction during role cleanup.
      async function actor(name,fn) {
        await db.exec('savepoint actor_call');
        try {
          await db.exec('set local role authenticated');
          await db.query("select set_config('request.jwt.claim.sub',$1,true)",[ids[name]]);
          const value=await fn();
          await db.exec('reset role');
          await db.query("select set_config('request.jwt.claim.sub','',true)");
          await db.exec('release savepoint actor_call');
          return value;
        } catch(error) {
          await db.exec('rollback to savepoint actor_call; release savepoint actor_call');
          throw error;
        }
      }
      const denied=(name,fn,code) => assert.rejects(() => actor(name,fn), error => error.code===code);
      const createMixed=()=>actor('client',async()=>{
        const team=(await one("select public.create_client_existing_team_project($1,$2,$3,null,null,'not_started','not_set',$4,$5) value",[
          'Chantier mixte de référence','Détail privé fictif',gov,
          JSON.stringify([{recipient_name:'Connu',recipient_email:`reference-known-${ids.known}@example.invalid`,trade_id:trade,lot_title:'Démolition',budget_millimes:2000000}]),randomUUID()
        ])).value;
        const plumbing=(await one("select (public.add_project_request($1,$2,'Plomberie','Périmètre publié',null)).id id",[team.id,trade])).id;
        return {id:team.id,direct:team.invitations[0].request_id,token:team.invitations[0].token,plumbing};
      });
      const approve=async project => {
        await actor('client',()=>one('select public.submit_project_for_review($1)',[project]));
        await actor('staff',()=>one("select public.backoffice_command('claim',jsonb_build_object('project_id',$1::uuid),$2)",[project,randomUUID()]));
        await actor('staff',()=>one('select public.review_project($1,true,null)',[project]));
      };
      const publish=(project,requests)=>one("select (public.publish_project($1,'public',$2::uuid[],null,null)).id id",[project,requests]);
      const choice=(lot,consult)=>one('select public.choose_lot_consultation_1114($1,$2) intent',[lot,consult]);

      const old=await createMixed();
      await approve(old.id);
      // A classic marketplace lot created before the new schema is still
      // published through the old workflow, without an artificial consent row.
      async function classicFixture() {
        const p=await one('insert into public.projects(client_id) values($1) returning id',[ids.client]);
        const v=await one("insert into public.project_versions(project_id,version_no,title,description,governorate_id) values($1,1,'Classique','Scope classique',$2) returning id",[p.id,gov]);
        const l=await one('insert into public.project_requests(project_id) values($1) returning id',[p.id]);
        const r=await one("insert into public.project_request_versions(project_id,request_id,version_no,title,scope,trade_id) values($1,$2,1,'Classique','Scope classique',$3) returning id",[p.id,l.id,trade]);
        await db.query('insert into public.project_version_requests(project_id,project_version_id,request_version_id) values($1,$2,$3)',[p.id,v.id,r.id]);
        await approve(p.id);
        return {id:p.id,lot:l.id};
      }
      const classic=await classicFixture(), pendingClassic=await classicFixture();
      const oldPub=await actor('staff',()=>publish(classic.id,[classic.lot]));
      const oldSnapshot=await one('select safe_description,indicative_budget_millimes from public.publications where id=$1',[oldPub.id]);

      await db.exec(readFileSync(new URL('./direct-lot-consultation-candidate.sql',import.meta.url),'utf8'));
      assert.equal((await one('select consultation_intent from public.project_requests where id=$1',[old.direct])).consultation_intent,null,'no backfill');
      assert.deepEqual(await one('select safe_description,indicative_budget_millimes from public.publications where id=$1',[oldPub.id]),oldSnapshot);
      const newClassic=await actor('staff',()=>publish(pendingClassic.id,[pendingClassic.lot]));
      assert.equal((await one('select safe_description from public.publications where id=$1',[newClassic.id])).safe_description,'Scope classique');
      assert.equal((await one('select count(*)::int n from public.publications where project_id=$1',[old.id])).n,0,'approval did not publish');

      await denied('staff',()=>publish(old.id,[old.plumbing]),'23514');
      await denied('other',()=>choice(old.plumbing,true),'42501');
      await denied('staff',()=>choice(old.plumbing,true),'42501');
      await denied('candidate',()=>choice(old.plumbing,true),'42501');
      await denied('client',()=>choice(old.direct,true),'23514');
      await actor('known',()=>one('select public.respond_project_invitation($1,true)',[old.token]));
      await denied('client',()=>choice(old.direct,true),'23514');
      assert.equal((await actor('client',()=>choice(old.plumbing,true))).intent,'consultation');
      assert.equal((await actor('client',()=>choice(old.plumbing,true))).intent,'consultation','idempotent choice');
      assert.equal((await one("select count(*)::int n from public.audit_events where entity_id=$1 and action='lot_consultation_choice'",[old.plumbing])).n,1);
      await denied('staff',()=>publish(old.id,[old.plumbing,old.direct]),'23514');
      assert.equal((await one('select count(*)::int n from public.publications where project_id=$1',[old.id])).n,0,'no partial publication');
      const mixedPub=await actor('staff',()=>publish(old.id,[old.plumbing]));
      const rows=await actor('candidate',async()=>(await db.query('select safe_title from public.publication_requests where publication_id=$1',[mixedPub.id])).rows);
      assert.deepEqual(rows,[{safe_title:'Plomberie'}]);
      const header=await actor('candidate',()=>one('select safe_description,indicative_budget_millimes from public.publications where id=$1',[mixedPub.id]));
      assert.equal(header.safe_description,'Consultation des lots sélectionnés');
      assert.equal(header.indicative_budget_millimes,null);
      await denied('client',()=>choice(old.plumbing,false),'23514');
      const member=await one("select id from public.project_members where project_id=$1 and user_id=$2",[old.id,ids.known]);
      await denied('client',()=>one('select public.assign_project_request_member($1,$2)',[old.plumbing,member.id]),'23514');
      await denied('client',()=>one("select public.issue_project_invitation($1,'contractor','another@example.invalid','Autre',$2,false)",[old.id,old.plumbing]),'23514');
      await denied('client',()=>one("update public.project_requests set consultation_intent='consultation' where id=$1 returning id",[old.direct]),'42501');
    } finally { await db.exec('rollback'); }
  });
}
