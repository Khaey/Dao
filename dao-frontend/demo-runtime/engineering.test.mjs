import test from 'node:test';
import assert from 'node:assert/strict';
import { engineerId, villa, tunis, floor, lotId, initialEngineeringState, engineeringRoute, engineeringTables, engineeringControls, engineeringFees, engineeringOffers, engineeringRpc, clientEngineeringFeeRpc, engineeringReserveCommand, clientEngineeringFollowup, clientEngineeringStudyRpc, clientEngineeringStudyReview, studyQuestionCommand, clientEngineeringTeam, submitEngineeringControl } from './engineering.ts';
const fresh=()=>initialEngineeringState();
test('Architecte : identité et routes des mandats indépendantes des autres rôles',()=>{
  const s=fresh();
  assert.deepEqual(engineeringTables(s).user_roles,[{user_id:engineerId,role:'engineering'}]);
  assert.equal(engineeringTables(s).projects,undefined);
  assert.equal(engineeringRoute('/app/engineering/studies',true),true);
  assert.equal(engineeringRoute('/app/engineering/studies',false),false);
  assert.equal(engineeringRoute('/app/projects/secret',true),false);
  assert.throws(()=>engineeringRpc(s,'project_today_v1',{p_project_id:villa},()=>{}));
  assert.throws(()=>engineeringRpc(s,'engineering_fees_v1',{p_project_id:'unknown'},()=>{}));
  assert.deepEqual(engineeringRpc(s,'engineering_fees_v1',{p_project_id:tunis},()=>{}),[]);
});
test('Honoraires en millimes et confirmation unique, hors budget des lots',()=>{
  const s=fresh();let saves=0;
  let fee=engineeringFees(s)[0];
  assert.equal(fee.offer.installments.reduce((sum,i)=>sum+Number(i.amountMillimes),0),Number(fee.offer.amountMillimes));
  const args={p_payment_id:fee.payments[0].id,p_action:'confirm'};
  engineeringRpc(s,'engineering_fee_payment_answer_v1',args,()=>saves++);
  assert.equal(engineeringFees(s)[0].payments[0].state,'confirmed');
  assert.equal(engineeringFees(fresh())[0].payments[0].state,'declared');
  assert.throws(()=>engineeringRpc(s,'engineering_fee_payment_answer_v1',args,()=>saves++));
  assert.equal(saves,1);
});
test('Contrôle borné au lot mandaté, partage de la preuve sans faux envoi',()=>{
  const s=fresh();let saves=0;
  const body={action:'control',awardItemId:'other',title:'Joints',points:[{label:'Régularité',ok:true}]};
  assert.throws(()=>submitEngineeringControl(s,body,()=>saves++));
  assert.throws(()=>submitEngineeringControl(s,{...body,awardItemId:floor,points:[{label:'Régularité',ok:false}]},()=>saves++));
  submitEngineeringControl(s,{...body,awardItemId:floor},()=>saves++);
  assert.equal(engineeringControls(s,'client')[0].controls.at(-1).title,'Joints');
  assert.equal(engineeringControls(s,'contractor')[0].role,'contractor');
  assert.equal(saves,1);
});
test('Offres anonymes sans prix et avis uniquement sur les offres du lot',()=>{
  const s=fresh(), lot=engineeringOffers(s)[0];
  assert.equal(lot.lotId,lotId);assert.equal(lot.pricesVisible,false);
  assert.ok(lot.offers.every(o=>o.priceMillimes===null&&!('name' in o)));
  const input={mandateId:lot.mandateId,lotId,recommendedItemId:'other',note:'Avis technique',offers:lot.offers.map(o=>({itemId:o.itemId,note:null}))};
  assert.throws(()=>engineeringRpc(s,'engineering_offer_opinion_submit_v1',{p_input:input},()=>{}));
  engineeringRpc(s,'engineering_offer_opinion_submit_v1',{p_input:{...input,recommendedItemId:lot.offers[0].itemId}},()=>{});
  assert.equal(engineeringOffers(s)[0].opinion.recommendedItemId,lot.offers[0].itemId);
});
test('Étude : démarrage, sans transmission fictive de pièce inexistante',()=>{
  const s=fresh(), study=engineeringTables(s).engineering_studies[0];
  const args={p_action:'start',p_input:{study_id:study.id}};
  engineeringRpc(s,'engineering_study_command',args,()=>{});
  assert.equal(engineeringTables(s).engineering_studies[0].status,'in_progress');
  assert.throws(()=>engineeringRpc(s,'engineering_study_command',{...args,p_action:'submit'},()=>{}));
});

test('Avis obsolète si les offres changent ; question technique limitée à son étude',()=>{
  const s=fresh(), lot=engineeringOffers(s)[0], offers=lot.offers;
  const input={mandateId:lot.mandateId,lotId,recommendedItemId:null,note:'Comparer la préparation du support',offers:offers.map(o=>({itemId:o.itemId,note:'Point vérifié'}))};
  engineeringRpc(s,'engineering_offer_opinion_submit_v1',{p_input:input},()=>{},offers);
  assert.equal(engineeringOffers(s,offers)[0].opinion.upToDate,true);
  assert.equal(engineeringOffers(s,offers.slice(1))[0].opinion.upToDate,false);
  assert.equal(engineeringOffers(s,offers)[0].opinion.offers[0].note,'Point vérifié');
  const study=engineeringTables(s).engineering_studies[0];
  const args={p_action:'ask',p_study_id:study.id,p_question_id:null,p_body:'Quel support est prévu ?'};
  assert.throws(()=>engineeringRpc(s,'engineering_study_question_command',{...args,p_study_id:'other'},()=>{}));
  engineeringRpc(s,'engineering_study_question_command',args,()=>{});
  assert.equal(engineeringTables(s).technical_questions[0].body,args.p_body);
});
test('Un contrôle demandé devient un seul contrôle terminé, sans doublon',()=>{
  const s=fresh(), id=engineeringControls(s)[0].controls[0].id;
  const body={action:'control',awardItemId:floor,inspectionId:id,title:'Joints',points:[{label:'Régularité',ok:true}],key:'test-idempotence'};
  submitEngineeringControl(s,body,()=>{});
  submitEngineeringControl(s,body,()=>{throw new Error('double écriture')});
  assert.equal(engineeringControls(s)[0].controls.length,1);
  assert.equal(engineeringControls(s)[0].controls[0].status,'technical_check_complete');
});

test('Le Client peut déclarer le solde d’honoraires mais pas le confirmer',()=>{
  const s=fresh(), fee=engineeringFees(s)[0];
  const args={p_mandate_id:fee.mandateId,p_installment_no:2,p_amount_millimes:600000,p_paid_on:'2026-12-22',p_method:'transfer',p_idempotency_key:'payment-test'};
  const id=clientEngineeringFeeRpc(s,'engineering_fee_payment_v1',args,()=>{});
  assert.equal(clientEngineeringFeeRpc(s,'engineering_fee_payment_v1',args,()=>{throw Error('double écriture')}),id);
  assert.throws(()=>clientEngineeringFeeRpc(s,'engineering_fee_payment_v1',{...args,p_idempotency_key:'payment-test-2'},()=>{}));
  assert.throws(()=>clientEngineeringFeeRpc(s,'engineering_fee_payment_answer_v1',{p_payment_id:id,p_action:'confirm'},()=>{}));
  engineeringRpc(s,'engineering_fee_payment_answer_v1',{p_payment_id:id,p_action:'confirm'},()=>{});
  assert.equal(engineeringFees(s)[0].payments.find(p=>p.id===id).state,'confirmed');
  assert.throws(()=>clientEngineeringFeeRpc(s,'engineering_fee_payment_answer_v1',{p_payment_id:id,p_action:'withdraw'},()=>{}));
});

test('Réserve textuelle : correction Artisan puis levée Architecte, avec contrôle de révision',()=>{
  const s=fresh();
  submitEngineeringControl(s,{action:'control',awardItemId:floor,title:'Joints',points:[{label:'Régularité',ok:false,note:'Reprendre les joints',documentIds:[]}]},()=>{});
  const r=engineeringControls(s,'contractor')[0].reserves[0];
  assert.equal(r.canCorrect,true);
  const args={action:'reserve',reserveId:r.id,revision:r.revision,step:'declare_correction',note:'Joints repris',documentIds:[],key:'correction-test'};
  assert.throws(()=>engineeringReserveCommand(s,args,'controller',()=>{}));
  engineeringReserveCommand(s,args,'contractor',()=>{});
  const changed=engineeringControls(s)[0].reserves[0];
  assert.equal(changed.canLift,true);
  assert.throws(()=>engineeringReserveCommand(s,{...args,step:'confirm_resolved'},'controller',()=>{}));
  engineeringReserveCommand(s,{...args,revision:changed.revision,step:'confirm_resolved',key:'resolve-test'},'controller',()=>{});
  assert.equal(engineeringControls(s,'client')[0].reserves[0].status,'resolved_confirmed');
});

test('Le plan fictif choisi ouvre la transmission simulée, aucune pièce réelle requise',()=>{
  const s=fresh(), study=engineeringTables(s).engineering_studies[0];
  engineeringRpc(s,'engineering_study_command',{p_action:'start',p_input:{study_id:study.id}},()=>{});
  assert.throws(()=>engineeringRpc(s,'demo_engineering_study_sample_v1',{p_study_id:'other'},()=>{}));
  engineeringRpc(s,'demo_engineering_study_sample_v1',{p_study_id:study.id},()=>{});
  assert.equal(engineeringTables(s).documents[0].status,'approved');
  engineeringRpc(s,'engineering_study_command',{p_action:'submit',p_input:{study_id:study.id}},()=>{});
  assert.equal(engineeringTables(s).engineering_studies[0].status,'submitted');
});

test('Le Client voit uniquement le chantier de son étude ; réception après revue',()=>{
  const s=fresh(), study=engineeringTables(s).engineering_studies[0];
  engineeringRpc(s,'engineering_study_command',{p_action:'start',p_input:{study_id:study.id}},()=>{});
  engineeringRpc(s,'demo_engineering_study_sample_v1',{p_study_id:study.id},()=>{});
  engineeringRpc(s,'engineering_study_command',{p_action:'submit',p_input:{study_id:study.id}},()=>{});
  assert.equal(clientEngineeringFollowup(s,villa).studies.length,0);
  assert.equal(clientEngineeringFollowup(s,tunis).studies[0].status,'submitted');
  const args={p_action:'receive',p_input:{study_id:study.id}};
  assert.throws(()=>clientEngineeringStudyRpc(s,args,()=>{}));
  clientEngineeringStudyReview(s,{revision_id:engineeringTables(s).document_revisions[0].id,action:'reviewed'},()=>{});
  clientEngineeringStudyRpc(s,args,()=>{});
  assert.equal(clientEngineeringFollowup(s,tunis).studies[0].status,'technically_received');
});

test('Question de l’Architecte, réponse du Client et refus de réponse par son auteur',()=>{
  const s=fresh(), study=engineeringTables(s).engineering_studies[0];
  const owner='00000000-0000-4000-8000-000000000002';
  const ask={p_action:'ask',p_study_id:study.id,p_question_id:null,p_body:'Support prévu ?',p_idempotency_key:'ask'};
  studyQuestionCommand(s,ask,engineerId,()=>{});
  const q=engineeringTables(s).technical_questions[0];
  const answer={...ask,p_action:'answer',p_question_id:q.id,p_body:'Chape existante',p_idempotency_key:'answer'};
  assert.throws(()=>studyQuestionCommand(s,answer,engineerId,()=>{}));
  studyQuestionCommand(s,answer,owner,()=>{});
  assert.equal(engineeringTables(s).technical_clarifications[0].version_no,1);
  assert.equal(clientEngineeringTeam(s,villa).missions[0].professionalId,engineerId);
  assert.equal(clientEngineeringTeam(s,'other').missions.length,0);
});

test('Le lot attribué ne peut plus recevoir d’avis technique',()=>{
  const s=fresh(), lot=engineeringOffers(s)[0];
  assert.deepEqual(engineeringOffers(s,[]),[]);
  assert.throws(()=>engineeringRpc(s,'engineering_offer_opinion_submit_v1',{p_input:{mandateId:lot.mandateId,lotId,note:'Avis technique',recommendedItemId:null,offers:[]}},()=>{},[]));
});
