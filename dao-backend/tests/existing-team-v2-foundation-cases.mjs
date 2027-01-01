import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Fresh migration, same role fixtures as collaboration model. This is PGlite,
// not the real JWT/HTTP gate.
export async function existingTeamV2Foundation({db,as,client,other,contractor}) {
  const gov=(await db.query("select id from public.governorates where code='E2E_TEST'")).rows[0].id;
  const trade=(await db.query("select id from public.trades where code='plumbing'")).rows[0].id;
  const pid=randomUUID(), aid=randomUUID(), lid=randomUUID();
  const team=[{id:aid,name:'Fiche privée',phone:'20 123 456',lots:[
    {id:lid,title:'Démolition',trade_id:trade,price_millimes:2000000},
    {id:randomUUID(),title:'Fondations',trade_id:trade,price_millimes:8000000},
    {id:randomUUID(),title:'Maçonnerie',price_millimes:15000000},
  ]}];
  const create=(project=pid,body=team)=>db.query('select public.create_existing_team_v2($1,$2,$3,null,null,$4) result',[project,'V2 fixture',gov,JSON.stringify(body)]).then(x=>x.rows[0].result);
  const snap=id=>db.query('select public.existing_team_v2_snapshot($1) result',[id]).then(x=>x.rows[0].result);
  await as(client,()=>assert.rejects(create(),{code:'42501'})); // feature off by default
  assert.equal((await db.query('select count(*)::int n from public.projects where id=$1',[pid])).rows[0].n,0);
  await db.query("insert into dao_private.setting_overrides(key,scope_type,target_user,value,reason,created_by) values('client.existing_team_notebook','account',$1,'true','Fixture V2 only',$1)",[client]);
  await as(contractor,()=>assert.rejects(create(),{code:'42501'}));
  const [first,again,view]=await as(client,async()=>[await create(),await create(),await snap(pid)]);
  assert.deepEqual(first,{id:pid,created:true});
  assert.deepEqual(again,{id:pid,created:false});
  assert.equal(view.artisans.length,1); assert.equal(view.artisans[0].lots.length,3);
  assert.equal(view.artisans[0].email,null); assert.equal(view.artisans[0].phone,'20 123 456');
  assert.equal(view.artisans[0].lots[2].trade_id,null);
  assert.equal(view.artisans[0].lots.reduce((n,l)=>n+l.notes[0].amount_millimes,0),25000000);
  const rows=(await db.query("select r.consultation_intent,v.budget_millimes from public.project_requests r join public.project_request_versions v on v.request_id=r.id where r.project_id=$1",[pid])).rows;
  assert.equal(rows.length,3); assert.ok(rows.every(r=>r.consultation_intent==='private'&&r.budget_millimes===null));
  assert.equal((await db.query('select count(*)::int n from public.project_invitations where project_id=$1',[pid])).rows[0].n,0);
  await as(client,()=>assert.rejects(create(pid,[{...team[0],name:'Changed'}]),{code:'23514'}));
  await as(other,()=>assert.rejects(snap(pid),{code:'42501'}));
  await as(contractor,()=>assert.rejects(snap(pid),{code:'42501'}));
  for (const actor of [client,other,contractor]) await as(actor,()=>assert.rejects(db.query('select * from dao_private.existing_team_v2_notes'),{code:'42501'}));
  await as(client,()=>assert.rejects(db.query("select public.issue_project_invitation($1,'contractor',null,'Fixture',$2,false)",[pid,view.artisans[0].lots[1].id]),{code:'23514'}));
  const classic=(await as(client,()=>db.query("select (public.create_collaborative_project('client_existing_team','Legacy','',$1,null,null,'not_started','not_set')).id",[gov]))).rows[0].id;
  assert.equal(await as(client,()=>snap(classic)),null);
  await as(client,()=>assert.rejects(create(classic),{code:'23514'}));
  const invalid=randomUUID();
  await as(client,()=>assert.rejects(create(invalid,[{id:randomUUID(),name:'Fixture',lots:[{id:randomUUID(),title:'OK'},{id:randomUUID(),title:'',price_millimes:4}]}]),{code:'22023'}));
  assert.equal((await db.query('select count(*)::int n from public.projects where id=$1',[invalid])).rows[0].n,0);
  const noContact=randomUUID();
  const solo=await as(client,()=>create(noContact,[{id:randomUUID(),name:'Sans contact',lots:[{id:randomUUID(),title:'Sans prix'}]}]));
  const soloView=await as(client,()=>snap(solo.id));
  assert.equal(soloView.artisans[0].phone,null); assert.deepEqual(soloView.artisans[0].lots[0].notes,[]);
  const ids=actor=>as(actor,()=>db.query('select public.my_existing_team_v2_ids() ids').then(x=>x.rows[0].ids));
  assert.ok((await ids(client)).includes(pid));
  assert.deepEqual(await ids(other),[]);
  assert.deepEqual(await ids(contractor),[]);
  const req=view.artisans[0].lots[0].id, operation=randomUUID();
  const note=(actor,amount=500000)=>as(actor,()=>db.query("select public.note_existing_team_v2($1,$2,'payment_noted',$3,'Avance',current_date) id",[req,operation,amount]).then(x=>x.rows[0].id));
  const recorded=await note(client);assert.equal(await note(client),recorded);
  await assert.rejects(note(client,600000),{code:'23514'});
  await assert.rejects(note(other),{code:'42501'});
  assert.equal((await as(client,()=>snap(pid))).artisans[0].lots[0].notes.filter(n=>n.kind==='payment_noted').length,1);
  assert.equal((await db.query('select count(*)::int n from public.lot_payments where award_item_id in (select id from public.award_items where request_id=$1)',[req])).rows[0].n,0);
  console.log(JSON.stringify({suite:'#1114 V2 actual foundation migration',result:'PASS',scope:'PGlite fresh schema; real JWT remains required'}));
}
