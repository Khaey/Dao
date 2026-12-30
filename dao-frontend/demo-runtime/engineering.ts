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
const denied = () => { throw new Error('Cette opération est indisponible pour ce mandat de démonstration.'); };
export function initialEngineeringState() {
  return {
    practiceName: engineerName, activities: ['studies','control'], directoryVisible: false,
    qualifications: [{id:key(39011),user_id:engineerId,specialty:'architecture',declared_label:'Architecture (fictif)',review_status:'declared',valid_until:null,review_note:null}],
    studyStatus:'to_prepare', paymentState:'declared', paymentReason:null as string|null, 
    opinion:null as null|{id:string;createdAt:string;recommendedItemId:string|null;note:string;offers:{itemId:string;number:number;note:string|null}[];upToDate:boolean},
    checkKeys:[] as string[],
    checks: [] as {id:string;title:string;note:null;status:string;createdAt:string;controlledAt:string;points:{label:string;ok:boolean;note:string|null}[]}[],
    questions: [] as Row[],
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
  {id:controlMandate,project_id:villa,responsibility:'Contrôle du carrelage intérieur',request_id:key(700),capabilities:['view_technical_scope','inspect'],status:'active',ends_at:null,created_at:day,mandate_kind:'technical_control',professional_id:engineerId},
  {id:studyMandate,project_id:tunis,responsibility:'Étude de rénovation et avis sur les offres',request_id:lotId,capabilities:['view_technical_scope','submit_study','answer_technical_question'],status:'active',ends_at:null,created_at:day,mandate_kind:'external_professional',professional_id:engineerId},
];
export function engineeringTables(s:EngineeringState):Record<string,Row[]> {
  return {
    user_roles:[{user_id:engineerId,role:'engineering'}],
    profiles:[{user_id:engineerId,id:engineerId,display_name:s.practiceName,last_workspace:'engineering'}],
    engineering_professionals:[{user_id:engineerId,practice_name:s.practiceName,activities:s.activities,directory_visible:s.directoryVisible}],
    engineering_qualifications:s.qualifications,
    engineering_mandates:mandates(),
    engineering_studies:[{id:studyId,project_id:tunis,mandate_id:studyMandate,professional_id:engineerId,title:'Étude de rénovation du séjour',description:'Relevé et plan du carrelage',status:s.studyStatus,due_at:'2027-01-15',expected_deliverables:['Plan de calepinage']}],
    engineering_expert_missions:[], engineering_inspections:[], engineering_study_deliverables:[], technical_questions:s.questions, technical_clarifications:[], technical_rfi_documents:[],
  };
}
export function engineeringControls(s:EngineeringState, role:'controller'|'client'|'contractor'='controller') {
  return [{awardItemId:floor,projectId:villa,role,site:'Villa Jasmin · Sousse',lot:'Carrelage intérieur',contractorName:'Atelier Mosaïque',controllerName:s.practiceName,accordRequired:false,finishedAt:null,news:[],reserves:[],
    controls:[...(s.checks.some(c=>c.id===requestedControl)?[]:[{id:requestedControl,title:'Contrôle des joints du séjour',note:null,status:'requested',createdAt:day,controlledAt:null,points:null}]),...s.checks]}];
}
export function engineeringFees(s:EngineeringState) {
  return [{mandateId:controlMandate,projectId:villa,status:'active',missions:['control'],createdAt:day,site:'Villa Jasmin · Sousse',name:s.practiceName,
    offer:{id:key(39006),kind:'fixed',amountMillimes:'1200000',installments:[{label:'Après la première visite',amountMillimes:'600000'},{label:'Après le contrôle final',amountMillimes:'600000'}],state:'accepted',createdAt:day},
    payments:[{id:key(39007),installmentNo:1,amountMillimes:'600000',paidOn:'2026-12-22',method:'transfer',state:s.paymentState,reason:s.paymentReason}]}];
}
type AnonymousOffer = {itemId:string;number:number;submittedAt:string;durationDays:number;inclusions:string;exclusions:string|null;priceMillimes:null;lines:never[]};
export function engineeringOffers(s:EngineeringState, current?:AnonymousOffer[]) {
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
      const next=args.p_action==='start'&&s.studyStatus==='to_prepare'?'in_progress':null;
      // Une transmission nécessite un livrable, non simulé par une validation vide.
      if(!next)return denied();
      s.studyStatus=next;save();return null;
    }
    case 'engineering_study_question_command':{
      if(args.p_study_id!==studyId||args.p_action!=='ask'||args.p_question_id!==null||typeof args.p_body!=='string'||!args.p_body.trim()||args.p_body.length>4000)return denied();
      s.questions.push({id:crypto.randomUUID(),engineering_study_id:studyId,author_id:engineerId,body:args.p_body.trim(),status:'open',created_at:new Date().toISOString()});save();return null;
    }
    case 'engineering_fee_payment_answer_v1':{
      if(args.p_payment_id!==key(39007)||!['declared','disputed'].includes(s.paymentState))return denied();
      if(args.p_action==='confirm')s.paymentState='confirmed';
      else if(s.paymentState==='declared'&&args.p_action==='dispute'&&typeof args.p_reason==='string'&&args.p_reason.trim().length>=5){s.paymentState='disputed';s.paymentReason=args.p_reason.trim().slice(0,1000);}
      else return denied();
      save();return null;
    }
    case 'engineering_offer_opinion_submit_v1':{
      const input=args.p_input as Row|undefined, lot=engineeringOffers(s,current)[0];
      if(!input||input.mandateId!==studyMandate||input.lotId!==lotId||typeof input.note!=='string'||input.note.trim().length<5)return denied();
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
    if(!p||typeof p.label!=='string'||!p.label.trim()||p.ok!==true)return denied();
    return {label:p.label.trim().slice(0,300),ok:true,note:null};
  });
  const now=new Date().toISOString();
  if(typeof body.key==='string')s.checkKeys.push(body.key);
  s.checks.push({id:body.inspectionId===requestedControl?requestedControl:crypto.randomUUID(),title:body.title.trim().slice(0,300),note:null,status:'technical_check_complete',createdAt:body.inspectionId===requestedControl?day:now,controlledAt:now,points});
  save();return engineeringControls(s);
}
