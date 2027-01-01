// Démonstration isolée : identité et autorisations propres au mandat.
// Aucun accès réseau, aucune donnée ou identité réelle.
type Row = Record<string, unknown>;
export const engineerId = '00000000-0000-4000-8000-000000039001';
export const engineerName = 'Cabinet Horizon (démo)';
const key = (n: number) => '00000000-0000-4000-8000-'+String(n).padStart(12,'0');
export const villa = key(1), tunis = key(100001), floor = key(701);
const controlMandate = key(39002), studyMandate = key(39003), studyId = key(39004);
export const lotId = key(100700);
const day = '2026-12-22T09:00:00Z';
const requestedControl=key(39005);
export const sampleStudyDocument=key(39012);
const sampleRevision=key(39013), sampleFamily=key(39014);
type DemoReserve={id:string;controlId:string;title:string;description:string;status:'open'|'correction_declared'|'recheck_requested'|'resolved_confirmed'|'reopened';revision:number;createdAt:string;updatedAt:string;note:string|null};
type DemoFeePayment={id:string;installmentNo:number;amountMillimes:string;paidOn:string;method:string;state:'declared'|'confirmed'|'disputed';reason:string|null;key?:string};
const denied = () => { throw new Error('Cette opération est indisponible pour ce mandat de démonstration.'); };
export function initialEngineeringState() {
  return {
    practiceName: engineerName, activities: ['studies','control'], directoryVisible: false,
    qualifications: [{id:key(39011),user_id:engineerId,specialty:'architecture',declared_label:'Architecture (fictif)',review_status:'declared',valid_until:null,review_note:null}],
    studyStatus:'to_prepare', studyPlanReady:false, studyReviewed:false, payments:[{id:key(39007),installmentNo:1,amountMillimes:'600000',paidOn:'2026-12-22',method:'transfer',state:'declared',reason:null}] as DemoFeePayment[], 
    opinion:null as null|{id:string;createdAt:string;recommendedItemId:string|null;note:string;offers:{itemId:string;number:number;note:string|null}[];upToDate:boolean},
    checkKeys:[] as string[],
    checks: [] as {id:string;title:string;note:null;status:string;createdAt:string;controlledAt:string;points:{label:string;ok:boolean;note:string|null}[]}[],
    reserves:[] as DemoReserve[], reserveKeys:[] as string[],
    questions: [] as Row[], answers:[] as Row[], questionKeys:[] as string[],
    offerFingerprint:null as string|null,
  };
}
export type EngineeringState = ReturnType<typeof initialEngineeringState>;
export function engineeringRoute(path:string, engineer:boolean) {
  const technical = /^\/app\/engineering\/(mandates|controls|studies|offers|payments|qualifications)\/?$/.test(path);
  if (!engineer) return !/^\/app\/engineering(?:\/|$)/.test(path);
  return technical || /^\/app(?:\/(?:profile|settings|messages|notifications|invitations))?\/?$/.test(path);
}
const mandates = () => [
  {id:controlMandate,project_id:villa,responsibility:'Contrôle du carrelage intérieur',request_id:key(700),capabilities:['view_technical_scope','inspect'],status:'active',ends_at:null,created_at:day,mandate_kind:'technical',professional_id:engineerId},
  {id:studyMandate,project_id:tunis,responsibility:'Étude de rénovation et avis sur les offres',request_id:lotId,capabilities:['view_technical_scope','submit_study','answer_technical_question'],status:'active',ends_at:null,created_at:day,mandate_kind:'technical',professional_id:engineerId},
];
export function engineeringTables(s:EngineeringState):Record<string,Row[]> {
  return {
    user_roles:[{user_id:engineerId,role:'engineering'}],
    profiles:[{user_id:engineerId,id:engineerId,display_name:s.practiceName,last_workspace:'engineering'}],
    engineering_professionals:[{user_id:engineerId,practice_name:s.practiceName,activities:s.activities,directory_visible:s.directoryVisible}],
    engineering_qualifications:s.qualifications,
    engineering_mandates:mandates(),
    engineering_studies:[{id:studyId,project_id:tunis,mandate_id:studyMandate,professional_id:engineerId,request_id:lotId,title:'Étude de rénovation du séjour',description:'Relevé et plan du carrelage',status:s.studyStatus,due_at:'2027-01-15',expected_deliverables:['Plan de calepinage']}],
    engineering_expert_missions:[], engineering_inspections:[], engineering_study_deliverables:s.studyPlanReady?[{study_id:studyId,revision_id:sampleRevision}]:[],
    document_revisions:s.studyPlanReady?[{id:sampleRevision,family_id:sampleFamily,document_id:sampleStudyDocument,revision_no:1}]:[],
    documents:s.studyPlanReady?[{id:sampleStudyDocument,original_name:'Plan de calepinage (fictif).webp',status:'approved'}]:[], technical_questions:s.questions, technical_clarifications:s.answers, technical_rfi_documents:[],
  };
}
export function engineeringControls(s:EngineeringState, role:'controller'|'client'|'contractor'='controller') {
  return [{awardItemId:floor,projectId:villa,role,site:'Villa Jasmin · Sousse',lot:'Carrelage intérieur',contractorName:'Atelier Mosaïque',controllerName:s.practiceName,accordRequired:false,finishedAt:null,news:[],reserves:s.reserves.map(r=>({...r,byController:true,photos:[],correctionPhotos:[],canCorrect:role==='contractor'&&['open','recheck_requested','reopened'].includes(r.status),canLift:role==='controller'&&r.status==='correction_declared',canRecheck:role==='controller'&&r.status==='correction_declared'})),
    controls:[...(s.checks.some(c=>c.id===requestedControl)?[]:[{id:requestedControl,title:'Contrôle des joints du séjour',note:null,status:'requested',createdAt:day,controlledAt:null,points:null}]),...s.checks]}];
}
export function engineeringFees(s:EngineeringState) {
  return [{mandateId:controlMandate,projectId:villa,status:'active',missions:['control'],createdAt:day,site:'Villa Jasmin · Sousse',name:s.practiceName,
    offer:{id:key(39006),kind:'fixed',amountMillimes:'1200000',installments:[{label:'Après la première visite',amountMillimes:'600000'},{label:'Après le contrôle final',amountMillimes:'600000'}],state:'accepted',createdAt:day},
    payments:s.payments}];
}
type AnonymousOffer = {itemId:string;number:number;submittedAt:string;durationDays:number;inclusions:string;exclusions:string|null;priceMillimes:null;lines:never[]};
export function engineeringOffers(s:EngineeringState, current?:AnonymousOffer[]) {
  if(current?.length===0)return [];
  return [{lotId,mandateId:studyMandate,projectId:tunis,site:'Appartement Les Berges · Tunis',lot:'Carrelage séjour et cuisine',scope:'Sol en grès cérame sur 74 m²',pricesVisible:false,works:[],
    offers:current??[{itemId:key(110707),number:1,submittedAt:day,durationDays:15,inclusions:'Pose sur 74 m², joints compris',exclusions:'Dépose de l’ancien sol',priceMillimes:null,lines:[]},{itemId:key(110708),number:2,submittedAt:day,durationDays:10,inclusions:'Dépose, fourniture et pose',exclusions:null,priceMillimes:null,lines:[]},{itemId:key(110700),number:3,submittedAt:'2026-12-09T14:20:00Z',durationDays:11,inclusions:'Dépose, ragréage et pose du grès 80 × 80 sur 74 m²',exclusions:'Fourniture des plinthes',priceMillimes:null,lines:[]}],opinion:s.opinion?{...s.opinion,upToDate:current===undefined||s.offerFingerprint===JSON.stringify(current)}:null}];
}
export function engineeringRpc(s:EngineeringState,name:string,args:Row,save:()=>void, current?:AnonymousOffer[]) {
  const project=args.p_project_id;
  if(project!=null&&project!==villa&&project!==tunis) return denied();
  switch(name){
    case 'engineering_claim_invitations_v1':return null;
    case 'my_engineering_sites_v1':return [{project_id:villa,title:'Villa Jasmin · Sousse'},{project_id:tunis,title:'Appartement Les Berges · Tunis'}];
    case 'technical_controls_v1':return engineeringControls(s).filter(l=>project==null||l.projectId===project);
    case 'engineering_fees_v1':return engineeringFees(s).filter(f=>project==null||f.projectId===project);
    case 'engineering_offers_v1':return engineeringOffers(s,current).filter(l=>project==null||l.projectId===project);
    case 'subscription_menu_v1':return false;
    case 'my_effective_settings':return {workspace:'engineering',settings:{}};
    case 'my_project_invitations':return [];
    case 'engineering_mandate_scope':{
      const mandate=mandates().find(m=>m.id===args.p_mandate_id);
      if(!mandate)return denied();
      const f=mandate.project_id===villa;
      return {project_id:mandate.project_id,title:f?'Villa Jasmin · Sousse':'Appartement Les Berges · Tunis',lots:[{id:f?key(700):lotId,title:f?'Carrelage intérieur':'Carrelage séjour et cuisine',scope:f?'Pose sur 150 m²':'Pose sur 74 m²'}]};
    }
    case 'engineering_study_command':{
      const input=args.p_input as Row|undefined;
      if(input?.study_id!==studyId)return denied();
      const next=((args.p_action==='start'&&s.studyStatus==='to_prepare')||(args.p_action==='restart'&&s.studyStatus==='changes_requested'))?'in_progress':args.p_action==='submit'&&s.studyStatus==='in_progress'&&s.studyPlanReady?'submitted':null;
      // Un plan fictif explicitement choisi est requis pour la simulation de transmission.
      if(!next)return denied();
      if(args.p_action==='restart'){s.studyPlanReady=false;s.studyReviewed=false;}
      s.studyStatus=next;save();return null;
    }
    case 'demo_engineering_study_sample_v1':{
      if(args.p_study_id!==studyId||s.studyStatus!=='in_progress')return denied();
      s.studyPlanReady=true;save();return null;
    }
    case 'engineering_study_question_command':return studyQuestionCommand(s,args,engineerId,save);
    case 'engineering_fee_payment_answer_v1':{
      const payment=s.payments.find(p=>p.id===args.p_payment_id);
      if(!payment||payment.state==='confirmed')return denied();
      if(args.p_action==='confirm'){payment.state='confirmed';payment.reason=null;}
      else if(payment.state==='declared'&&args.p_action==='dispute'&&typeof args.p_reason==='string'&&args.p_reason.trim().length>=5){payment.state='disputed';payment.reason=args.p_reason.trim().slice(0,1000);}
      else return denied();
      save();return null;
    }
    case 'engineering_offer_opinion_submit_v1':{
      const input=args.p_input as Row|undefined, lot=engineeringOffers(s,current)[0];
      if(!lot||!input||input.mandateId!==studyMandate||input.lotId!==lotId||typeof input.note!=='string'||input.note.trim().length<5)return denied();
      if(!Array.isArray(input.offers)||input.offers.length!==lot.offers.length||!lot.offers.every(o=>input.offers instanceof Array&&input.offers.filter(n=>n?.itemId===o.itemId).length===1))return denied();
      if(input.recommendedItemId!==null&&!lot.offers.some(o=>o.itemId===input.recommendedItemId))return denied();
      s.opinion={id:key(39010),createdAt:new Date().toISOString(),recommendedItemId:input.recommendedItemId as string|null,note:input.note.trim().slice(0,2000),offers:lot.offers.map(o=>({itemId:o.itemId,number:o.number,note:((input.offers as {itemId:string;note:unknown}[]).find(n=>n.itemId===o.itemId)?.note??'').toString().trim().slice(0,2000)||null})),upToDate:true};
      s.offerFingerprint=JSON.stringify(lot.offers);
      save();return null;
    }
    case 'update_my_engineering_profile':{
      if(!Array.isArray(args.p_activities)||!args.p_activities.length||args.p_activities.some(a=>a!=='studies'&&a!=='control'))return denied();
      s.practiceName=String(args.p_practice_name??engineerName).slice(0,120);s.activities=[...new Set(args.p_activities as string[])];save();return null;
    }
    case 'engineering_set_directory_visibility':s.directoryVisible=args.p_visible===true;save();return null;
    case 'engineering_qualification_command':{
      if(args.p_action!=='declare'||args.p_user_id!==engineerId||typeof args.p_specialty!=='string'||typeof args.p_label!=='string'||!args.p_label.trim())return denied();
      s.qualifications.push({id:crypto.randomUUID(),user_id:engineerId,specialty:args.p_specialty,declared_label:args.p_label.trim().slice(0,200),review_status:'declared',valid_until:null,review_note:null});save();return null;
    }
    default:return denied();
  }
}
export function submitEngineeringControl(s:EngineeringState,body:Row,save:()=>void){
  if(body.action!=='control'||body.awardItemId!==floor||typeof body.title!=='string'||!body.title.trim()||!Array.isArray(body.points)||!body.points.length)return denied();
  if(typeof body.key==='string'&&s.checkKeys.includes(body.key))return engineeringControls(s);
  if(body.inspectionId!=null&&(body.inspectionId!==requestedControl||s.checks.some(c=>c.id===requestedControl)))return denied();
  const points=body.points.map(p=>{
    if(!p||typeof p.label!=='string'||!p.label.trim()||typeof p.ok!=='boolean'||(Array.isArray(p.documentIds)&&p.documentIds.length))return denied();
    if(!p.ok&&(typeof p.note!=='string'||p.note.trim().length<3))return denied();
    return {label:p.label.trim().slice(0,300),ok:p.ok,note:p.ok?null:p.note.trim().slice(0,2000)};
  });
  const now=new Date().toISOString();
  if(typeof body.key==='string')s.checkKeys.push(body.key);
  const controlId=body.inspectionId===requestedControl?requestedControl:crypto.randomUUID();
  for(const p of points)if(!p.ok)s.reserves.push({id:crypto.randomUUID(),controlId,title:p.label,description:p.note!,status:'open',revision:1,createdAt:now,updatedAt:now,note:null});
  s.checks.push({id:controlId,title:body.title.trim().slice(0,300),note:null,status:'technical_check_complete',createdAt:body.inspectionId===requestedControl?day:now,controlledAt:now,points});
  save();return engineeringControls(s);
}

/** Le Client déclare / retire un paiement fictif ; lui seul ne peut jamais le confirmer. */
export function clientEngineeringFeeRpc(s:EngineeringState,name:string,args:Row,save:()=>void){
  if(name==='engineering_fee_payment_answer_v1'){
    const p=s.payments.find(p=>p.id===args.p_payment_id);
    if(!p||p.state==='confirmed'||args.p_action!=='withdraw')return denied();
    s.payments=s.payments.filter(other=>other!==p);save();return null;
  }
  if(name!=='engineering_fee_payment_v1'||args.p_mandate_id!==controlMandate)return denied();
  const idempotency=String(args.p_idempotency_key??'');
  if(!idempotency)return denied();
  const existing=s.payments.find(p=>p.key===idempotency);
  if(existing)return existing.id;
  const no=Number(args.p_installment_no), amount=Number(args.p_amount_millimes), date=String(args.p_paid_on??''), method=String(args.p_method??'');
  if(![1,2].includes(no)||!Number.isSafeInteger(amount)||amount<=0||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||date>new Date().toISOString().slice(0,10)||!['transfer','cash','cheque','other'].includes(method))return denied();
  const used=s.payments.filter(p=>p.installmentNo===no).reduce((sum,p)=>sum+Number(p.amountMillimes),0);
  if(used+amount>600000)return denied();
  const id=crypto.randomUUID();
  s.payments.push({id,installmentNo:no,amountMillimes:String(amount),paidOn:date,method,state:'declared',reason:null,key:idempotency});
  save();return id;
}

/** Cycle local de la réserve, partagé avec l'entreprise fictive mandatée. */
export function engineeringReserveCommand(s:EngineeringState,body:Row,role:'controller'|'contractor',save:()=>void){
  if(body.action!=='reserve'||!Array.isArray(body.documentIds)||body.documentIds.length)return denied();
  const r=s.reserves.find(r=>r.id===body.reserveId);
  if(!r)return denied();
  const idempotency=typeof body.key==='string'?role+':'+body.key:null;
  if(idempotency&&s.reserveKeys.includes(idempotency))return engineeringControls(s,role);
  if(body.revision!==r.revision)return denied();
  const note=typeof body.note==='string'?body.note.trim().slice(0,2000):null;
  if(role==='contractor'&&body.step==='declare_correction'&&['open','recheck_requested','reopened'].includes(r.status)){
    r.status='correction_declared';
  } else if(role==='controller'&&r.status==='correction_declared'&&body.step==='confirm_resolved'){
    r.status='resolved_confirmed';
  } else if(role==='controller'&&r.status==='correction_declared'&&body.step==='request_recheck'&&note&&note.length>=3){
    r.status='recheck_requested';
  } else return denied();
  r.note=note;r.updatedAt=new Date().toISOString();r.revision++;
  if(idempotency)s.reserveKeys.push(idempotency);
  save();return engineeringControls(s,role);
}

export function clientEngineeringFollowup(s:EngineeringState,projectId:string){
  const scoped=mandates().filter(m=>m.project_id===projectId);
  return {version:'engineering_followup_v1',projectId,viewerRole:'client',truncated:false,
    mandates:scoped.map(m=>({id:m.id,kind:m.mandate_kind,status:m.status,professionalName:s.practiceName,responsibility:m.responsibility,startsAt:m.created_at,endsAt:m.ends_at,requestId:m.request_id})),
    studies:projectId===tunis?[{id:studyId,mandateId:studyMandate,title:'Étude de rénovation du séjour',status:s.studyStatus,requestId:lotId,dueAt:'2027-01-15',deliverables:['Plan de calepinage'],revisions:s.studyPlanReady&&s.studyStatus!=='in_progress'&&s.studyStatus!=='to_prepare'?[{revisionId:sampleRevision,revisionNo:1,status:'approved'}]:[]}]:[],
    missions:[],inspections:[],decisions:null};
}
export function clientEngineeringStudyRpc(s:EngineeringState,args:Row,save:()=>void){
  const input=args.p_input as Row|undefined;
  if(input?.study_id!==studyId)return denied();
  if(args.p_action==='request_changes'&&s.studyStatus==='submitted'&&typeof input.note==='string'&&input.note.trim()){
    s.studyStatus='changes_requested';s.studyReviewed=false;
  } else if(args.p_action==='receive'&&s.studyStatus==='submitted'&&s.studyPlanReady&&s.studyReviewed){
    s.studyStatus='technically_received';
  } else if(args.p_action==='complete'&&s.studyStatus==='technically_received'){
    s.studyStatus='completed';
  } else return denied();
  save();return null;
}
export function clientEngineeringStudyReview(s:EngineeringState,args:Row,save:()=>void){
  if(args.revision_id!==sampleRevision||s.studyStatus!=='submitted'||!s.studyPlanReady)return denied();
  if(args.action==='reviewed')s.studyReviewed=true;
  else if(['observations','correction_requested'].includes(String(args.action))&&typeof args.note==='string'&&args.note.trim())s.studyReviewed=false;
  else return denied();
  save();return null;
}

export function studyQuestionCommand(s:EngineeringState,args:Row,actor:string,save:()=>void){
  if(![engineerId,key(2)].includes(actor)||args.p_study_id!==studyId||typeof args.p_body!=='string'||!args.p_body.trim()||args.p_body.length>4000)return denied();
  const idempotency=typeof args.p_idempotency_key==='string'?actor+':'+args.p_idempotency_key:null;
  if(idempotency&&s.questionKeys.includes(idempotency))return null;
  if(args.p_action==='ask'&&args.p_question_id===null){
    s.questions.push({id:crypto.randomUUID(),engineering_study_id:studyId,author_id:actor,body:args.p_body.trim(),status:'open',created_at:new Date().toISOString()});
  }else if(args.p_action==='answer'){
    const q=s.questions.find(q=>q.id===args.p_question_id);
    if(!q||q.author_id===actor)return denied();
    const version=s.answers.filter(a=>a.question_id===q.id).length+1;
    s.answers.push({id:crypto.randomUUID(),question_id:q.id,author_id:actor,body:args.p_body.trim(),version_no:version});
  }else return denied();
  if(idempotency)s.questionKeys.push(idempotency);
  save();return null;
}
export function clientEngineeringTeam(s:EngineeringState,projectId:string){
  return {missions:mandates().filter(m=>m.project_id===projectId).map(m=>({id:m.id,professionalId:engineerId,name:s.practiceName,status:'active',missions:projectId===villa?['control']:['plans','offers'],accordRequired:false,createdAt:m.created_at})),waiting:[]};
}
