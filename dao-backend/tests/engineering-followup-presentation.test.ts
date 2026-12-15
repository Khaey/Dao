import test from 'node:test';
import assert from 'node:assert/strict';
import { engineeringPresentation, isEngineeringFollowup, isEngineeringTab, type EngineeringFollowup } from '../src/project-journey/engineering-followup.js';

const sample: EngineeringFollowup = {
  version:'engineering_followup_v1',projectId:'project',viewerRole:'client',truncated:false,
  mandates:[
    {id:'m1',kind:'coordinator',status:'active',professionalName:'Coordinateur',responsibility:'Coordination',startsAt:'2026-01-01',endsAt:null,requestId:null},
    {id:'m2',kind:'local_representative',status:'active',professionalName:'Représentant',responsibility:'Visites',startsAt:'2026-01-01',endsAt:'2026-02-01',requestId:null},
  ],
  studies:[{id:'s1',mandateId:'m1',title:'Étude',status:'changes_requested',requestId:'lot',dueAt:'2026-12-20',
    deliverables:['Plan'],revisions:[{revisionId:'r1',revisionNo:1,status:'approved'},{revisionId:'r2',revisionNo:2,status:'quarantined'}]}],
  missions:[{id:'x1',mandateId:'m1',title:'Contrôle',status:'in_progress',requestId:'lot',dueAt:null}],
  inspections:[{id:'i1',missionId:'x1',status:'submitted',visitedAt:'2026-12-10',findings:[
    {id:'f1',position:1,result:'adverse_observation',observation:'À vérifier',reserveIds:['rsv'],evidence:[{documentId:'d',name:'Photo'}]}]},
    {id:'i2',missionId:'x1',status:'draft',visitedAt:null,findings:[
      {id:'draft',position:2,result:'satisfactory_observed',observation:null}]}],
  decisions:{items:[{id:'rsv',kind:'reserve',title:'Réserve liée',detail:null},{id:'other',kind:'reserve',title:'Autre',detail:null}]},
};

test('engineering follow-up is confined to the requested client project',()=>{
  assert.equal(isEngineeringFollowup(sample,'project'),true);
  assert.equal(isEngineeringFollowup(sample,'other'),false);
  assert.equal(isEngineeringFollowup({...sample,viewerRole:'professional'},'project'),false);
  assert.equal(isEngineeringTab('team'),false);
  assert.equal(isEngineeringTab('proofs'),true);
});
test('today distinguishes active mandates and requested corrections',()=>{
  const view=engineeringPresentation(sample,'today',Date.parse('2026-12-15'));
  assert.deepEqual(view.groups[0].rows.map(r=>r.title),['Coordinateur']);
  assert.match(view.groups[1].rows[0].detail,/Correction demandée/);
  assert.doesNotMatch(view.groups[1].rows[0].detail,/Reçu techniquement/);
});
test('decisions reuse only linked C8 reserves and proof excludes drafts and unapproved documents',()=>{
  assert.deepEqual(engineeringPresentation(sample,'decisions').groups[0].rows.map(r=>r.sourceId),['rsv']);
  const rows=engineeringPresentation(sample,'proofs').groups[0].rows;
  assert.ok(rows.some(r=>r.detail.includes('Photo')));
  assert.ok(rows.some(r=>r.detail.includes('révision 1')));
  assert.ok(!rows.some(r=>r.key==='revision-r2'||r.key==='finding-draft'));
});
test('planning uses recorded dates and budget never creates an amount',()=>{
  const rows=engineeringPresentation(sample,'planning').groups[0].rows;
  assert.deepEqual(rows.map(r=>r.key),['visit-i1','study-s1']);
  const budget=engineeringPresentation(sample,'budget');
  assert.equal(budget.groups.length,0); assert.match(budget.note!,/autorisation de paiement/);
});
