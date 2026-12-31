import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

// PGlite, synthetic fixtures, no real Auth/HTTP or independent sessions.
// Roll back the entire prototype. No new migration is installed.
export async function directInvitationClaimCases(db) {
  await db.exec('begin');
  try {
    const ids={}, emails={};
    const one=async(sql,params=[])=>{
      try { return (await db.query(sql,params)).rows[0]; }
      catch(e) { throw Object.assign(new Error(e.message),{code:e.code}); }
    };
    for(const [name,role] of [['owner','client'],['other','client'],['known','contractor'],['wrong','contractor']]) {
      const id=randomUUID(); ids[name]=id; emails[name]=`claim-${name}-${id}@example.invalid`;
      await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())',[id,emails[name]]);
      await db.query('insert into public.profiles(user_id,display_name) values($1,$2)',[id,name]);
      await db.query('insert into public.user_roles(user_id,role) values($1,$2)',[id,role]);
      if(role==='contractor') await db.query("insert into public.contractor_profiles(user_id,business_name,verification_status) values($1,$2,'verified')",[id,name]);
    }
    const gov=(await one("select id from public.governorates where code='E2E_TEST'")).id;
    const trade=(await one("select id from public.trades where code='plumbing'")).id;
    async function actor(name,fn) {
      await db.exec('savepoint claim_call');
      try {
        await db.exec('set local role authenticated');
        await db.query("select set_config('request.jwt.claim.sub',$1,true)",[ids[name]]);
        const value=await fn();
        await db.exec('reset role');
        await db.query("select set_config('request.jwt.claim.sub','',true)");
        await db.exec('release savepoint claim_call');
        return value;
      } catch(error) {
        await db.exec('rollback to savepoint claim_call; release savepoint claim_call');
        throw error;
      }
    }
    const reject=(name,fn,code)=>assert.rejects(()=>actor(name,fn),error=>error.code===code);
    const claim=token=>one('select public.claim_direct_invitation_1114($1) value',[token]);
    const read=id=>one('select public.direct_invitation_claim_1114($1) value',[id]);
    const review=(id,user,confirm)=>one('select public.review_direct_invitation_claim_1114($1,$2,$3) value',[id,user,confirm]);
    const respond=(token,accept=true)=>one('select public.respond_project_invitation($1,$2) value',[token,accept]);
    const issue=(project,lot,email=null)=>one("select public.issue_project_invitation($1,'contractor',$2,'Artisan fictif',$3,false) value",[project,email,lot]);
    const fixture=async(email=null)=>{
      const p=await actor('owner',()=>one("select (public.create_collaborative_project('client_existing_team','Chantier test','Description synthétique',$1,null,null,'not_started','not_set',$2)).id id",[gov,randomUUID()]));
      const l=await actor('owner',()=>one("select (public.add_project_request($1,$2,'Lot privé','Travaux synthétiques',25000000)).id id",[p.id,trade]));
      await db.query("insert into public.project_private_details(project_id,exact_address) values($1,'Adresse fictive privée')",[p.id]);
      const {value}=await actor('owner',()=>issue(p.id,l.id,email));
      return {project:p.id,lot:l.id,...value};
    };
    const noAccess=async(name,f)=>{
      await actor(name,async()=>{
        for(const table of ['projects','project_request_versions','project_private_details']) {
          const key=table==='projects'?'id':'project_id';
          assert.equal((await one(`select count(*)::int n from public.${table} where ${key}=$1`,[f.project])).n,0);
        }
      });
      assert.equal((await one('select contractor_member_id from public.project_requests where id=$1',[f.lot])).contractor_member_id,null);
    };
    const preexisting=await fixture(); // legacy link created before the candidate; no automatic conversion.
    await db.exec(readFileSync(new URL('./direct-invitation-claim-candidate.sql',import.meta.url),'utf8'));

    // Link possession, even by a real Contractor, is not a membership.
    await reject('known',()=>respond(preexisting.token),'42501');
    await noAccess('known',preexisting);
    assert.equal((await actor('wrong',()=>claim(preexisting.token))).value,'awaiting_client_confirmation');
    await reject('known',()=>claim(preexisting.token),'42501');
    await noAccess('wrong',preexisting);
    const wrongIdentity=(await actor('owner',()=>read(preexisting.id))).value;
    assert.equal(wrongIdentity.claimant_id,ids.wrong);
    assert.deepEqual(Object.keys(wrongIdentity).sort(),['approved','business_name','claimant_id','display_name']);
    await reject('other',()=>read(preexisting.id),'42501');
    await reject('wrong',()=>review(preexisting.id,ids.wrong,true),'42501');
    await reject('owner',()=>review(preexisting.id,ids.known,true),'42501');
    assert.equal((await actor('owner',()=>review(preexisting.id,ids.wrong,false))).value,'revoked');
    await reject('wrong',()=>respond(preexisting.token),'23514');

    const replacement=(await actor('owner',()=>issue(preexisting.project,preexisting.lot))).value;
    assert.equal((await actor('known',()=>claim(replacement.token))).value,'awaiting_client_confirmation');
    assert.equal((await actor('known',()=>claim(replacement.token))).value,'awaiting_client_confirmation');
    assert.equal((await one("select count(*)::int n from public.audit_events where entity_id=$1 and action='invitation_claimed'",[replacement.id])).n,1);
    await reject('known',()=>respond(replacement.token),'42501');
    await reject('other',()=>review(replacement.id,ids.known,true),'42501');
    await noAccess('known',preexisting);
    assert.equal((await actor('owner',()=>review(replacement.id,ids.known,true))).value,'approved_by_client');
    await noAccess('known',preexisting); // still no membership before canonical response
    await reject('wrong',()=>respond(replacement.token),'42501');
    assert.equal((await actor('known',()=>claim(replacement.token))).value,'approved_by_client');
    assert.equal((await actor('known',()=>respond(replacement.token))).value,preexisting.project);
    const member=await one('select id,can_view_private_details from public.project_members where project_id=$1 and user_id=$2',[preexisting.project,ids.known]);
    assert.ok(member.id); assert.equal(member.can_view_private_details,false);
    assert.equal((await one('select contractor_member_id from public.project_requests where id=$1',[preexisting.lot])).contractor_member_id,member.id);
    await reject('known',()=>respond(replacement.token),'23514');
    await reject('wrong',()=>claim(replacement.token),'23514');

    const revoked=await fixture();
    await actor('known',()=>claim(revoked.token));
    await actor('owner',()=>review(revoked.id,ids.known,true));
    await actor('owner',()=>one('select public.revoke_project_invitation($1)',[revoked.id]));
    await reject('known',()=>respond(revoked.token),'23514'); await noAccess('known',revoked);
    const expired=await fixture();
    await actor('known',()=>claim(expired.token));
    await db.query("update public.project_invitations set created_at=now()-interval '2 days',expires_at=now()-interval '1 day' where id=$1",[expired.id]);
    await reject('owner',()=>review(expired.id,ids.known,true),'23514');
    await reject('known',()=>respond(expired.token),'23514'); await noAccess('known',expired);
    const declined=await fixture();
    await reject('wrong',()=>respond(declined.token,false),'42501');
    await actor('known',()=>claim(declined.token));
    await actor('known',()=>respond(declined.token,false));
    await reject('known',()=>claim(declined.token),'23514'); await noAccess('known',declined);

    // Keep verified email transport and its old lifecycle unchanged.
    const email=await fixture(emails.known);
    await reject('wrong',()=>respond(email.token),'42501');
    assert.equal((await actor('known',()=>respond(email.token))).value,email.project);
    await reject('owner',()=>one('select claimant_id from public.project_invitations where id=$1',[replacement.id]),'42501');
    console.log(JSON.stringify({suite:'#1114 invitation identity prototype',result:'PASS',scope:'PGlite rollback only'}));
  } finally { await db.exec('rollback'); }
}
