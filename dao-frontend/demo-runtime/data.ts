import { selectSite, ownedTicket } from './access.cjs';
import { changePhotos, photoJournal } from './site-photos';
import { key, ids, workLabels, ledger,receptions, chronology, exchanges } from './details';
import { dossier, proposal, scope } from './records';
import { at, governorateId, governorates, projectIdOf, publicationIdOf, siteById, sites, tradeId, trades } from './sites';
import { assetPath, directory, portfolioOf, proId, pros, publicProfile, reviewsOf, summaryOf, talks } from './people';
import { state, save } from './state';
import { engineerId, engineerName, type EngineeringState, initialEngineeringState, engineeringRpc, engineeringTables, engineeringControls, engineeringFees, engineeringOffers, clientEngineeringFeeRpc, engineeringReserveCommand, submitEngineeringControl, sampleStudyDocument, clientEngineeringFollowup, clientEngineeringStudyRpc, clientEngineeringStudyReview, studyQuestionCommand, clientEngineeringTeam, villa, tunis, floor } from './engineering';
import { keepPhoto, materialCommand, materialDecisions, materials } from './materials';
import { SETTINGS_CATALOG, SETTINGS_CATALOG_VERSION } from '../../dao-backend/src/settings/catalog';
import { PostgrestClient } from '@supabase/postgrest-js';
import { scenario, title, artisan, type OfferRow, type Site, type StageRow } from '../app/demo/chantier';
import type { NativeExecutionPlanDTO } from '../../dao-backend/src/native-tracking/contract';

// This module is bundled only inside the opaque demo window. All IDs are synthetic.

const owner=key(2), worker=key(3), company=key(4);
const root=document.getElementById('root')!;
const client=root.dataset.role==='client';
const engineer=root.dataset.role==='engineering';
const engineerState=engineer?(state.engineering??=initialEngineeringState()):undefined;
const role=client?'client':'contractor';
const user={id:engineer?engineerId:client?owner:worker,email:(engineer?'engineering':role)+'@example.invalid',user_metadata:{display_name:engineer?engineerName:client?'Inès':'Yassine'}};
const session={user,access_token:'demo-local-only'};
const now=Date.now(), DAY=86400000;
const iso=(days:number)=>new Date(now+days*DAY).toISOString();
const clientId=(s:Site)=>s.client==='Inès'?owner:key(s.base+2);
type Row=Record<string,unknown>;

// Un lot, qu'il vienne d'un chantier attribué ou d'une consultation ouverte.
type Lot={slug:string;n:number;title:string;scope:string;budget:number|null;start:string;winner?:string;offers:readonly OfferRow[]};
function lotsOf(site:Site):Lot[]{
  const mine=state.bids[site.base];
  return [
    ...site.stages.map(([slug,name,who,amount,,,start,end,about])=>({slug,n:at(site,slug),title:name,scope:about,budget:amount,start,winner:who,
      offers:[[who,amount,Math.ceil((Date.parse(end)-Date.parse(start))/DAY),about,'']] as OfferRow[]})),
    ...(site.lots??[]).map(l=>{
      const own=mine?.items[l.slug];
      const sent=own&&(mine.status==='submitted'||(!client&&mine.status==='draft'));
      return {...l,n:at(site,l.slug),winner:state.awards[key(at(site,l.slug))]??l.winner,
        offers:sent?[...l.offers.filter(o=>o[0]!==artisan),[artisan,own.price/1000,own.days,own.included,own.excluded] as OfferRow]:l.offers};
    }),
  ];
}
const myVersion=(site:Site)=>state.bids[site.base];
const awardedRows=(site:Site):StageRow[]=>lotsOf(site).filter(l=>l.winner&&!site.stages.some(r=>r[0]===l.slug)).map(l=>{
  const offer=l.offers.find(o=>o[0]===l.winner)!;
  return [l.slug,l.title,l.winner!,offer[1],0,0,l.start,new Date(Date.parse(l.start)+offer[2]*DAY).toISOString().slice(0,10),l.scope];
});
const documentsOf=(site:Site)=>site.gallery.map(({id,lot,date},i)=>({
  id:key(site.base+(site.base?50:70)+i),path:'/simulateur/'+(id==='structure'?'chantier':id==='visite'?'analyse':id)+'.webp',slug:id,lot,project_id:projectIdOf(site),owner_id:clientId(site),
  original_name:id+'.webp',mime_type:'image/webp',size_bytes:64500,status:'available',share_scope:'project',created_at:date,
})).filter(d=>client || site.stages.some(r=>r[0]===d.lot&&r[2]===artisan));

const materialLot=(site:Site)=>{const lot=snapshot(site).data.lots.find(l=>l.contractor_name===artisan&&/carrelage/i.test(l.title));return lot&&{id:lot.award_item_id,title:lot.title};};
function decisions(site:Site){
  const n=Number(client && site.base===0 && state.scope==='pending');
  const choices=site===sites[0]&&(client||materialLot(site))?materialDecisions(client):[], mine=choices.filter(c=>c.mine).length;
  return {projectId:projectIdOf(site),viewerRole:role,total:n+choices.length,mineCount:n+mine,byKind:{scope_change:{total:n,mine:n},material_choice:{total:choices.length,mine}},truncated:false,
    items:[...choices,...(n?[proposal]:[])].sort((a,b)=>Number(b.mine)-Number(a.mine))};
}

function snapshot(site:Site){
  const latestProgress=state.events.find(e=>e.kind==='progress'&&e.award_item_id===key(701));
  const progressAt=typeof latestProgress?.created_at==='string'?latestProgress.created_at:undefined;
  const {data,delays,budget,rows}=scenario(client,state.progress,site,awardedRows(site),progressAt);
  const projectId=projectIdOf(site), documents=documentsOf(site);
  data.project_id=projectId;
  data.decisions_pending=client ? decisions(site).mineCount : 0;
  delays.projectId=projectId;
  budget.projectId=projectId;
  for(const p of data.latest_proofs) {
    p.document_id=documents.find(d=>d.slug===p.document_id)!.id;
    p.award_item_id=key(at(site,p.award_item_id)+1);
  }
  for(const d of delays.items) d.awardItemId=key(at(site,d.awardItemId)+1);
  for(const l of data.lots) {
    const n=at(site,l.request_id);
    l.request_id=key(n);
    l.award_item_id=key(n+1);
  }
  for(const l of budget.lots){
    const n=at(site,l.requestId);
    l.requestId=key(n);
    if(l.awarded)l.awarded.awardItemId=key(n+1);
  }
  const payments=ledger(site,rows,data,client).lots;
  budget.lots.forEach((lot,i)=>{lot.payments=payments[i].summary;});
  // Lots encore en consultation : visibles au budget, sans montant attribué.
  if(client)for(const l of lotsOf(site).filter(l=>!l.winner))budget.lots.push({requestId:key(l.n),title:l.title,status:'not_started',clientBudgetMillimes:l.budget===null?null:String(l.budget*1000),
    coverage:{totalItems:3,pricedItems:l.budget===null?0:3,status:l.budget===null?'none':'complete'},awarded:null} as typeof budget.lots[number]);
  budget.payments={lots:payments.length,completeLots:payments.length,confirmedMillimes:String(budget.paidMillimes),
    advanceMillimes:String(payments.reduce((sum,l)=>sum+Number(l.summary.advanceMillimes),0)),
    pendingMillimes:'0',pendingCount:0,disputedMillimes:'0',disputedCount:0,
    maxBalanceMillimes:String(budget.balanceMillimes),cancelledAwardsMillimes:'0'};
  return {data,delays,budget,rows,documents};
}

// Même cloisonnement que l'application : un Client lit ses chantiers, un Artisan ses lots et les consultations publiées.
const heldBy=(site:Site)=>lotsOf(site).filter(l=>l.winner===artisan);
const visibleSites=()=>sites.filter(s=>client?s.client==='Inès':s.status==='published'&&(Boolean(s.lots)||heldBy(s).length>0));
const awardedSites=()=>visibleSites().filter(s=>client?lotsOf(s).some(l=>l.winner):heldBy(s).length>0);
const visibleLots=(s:Site)=>s.lots?lotsOf(s):lotsOf(s).filter(l=>client||l.winner===artisan);
const bidders=(s:Site)=>[...new Set(visibleLots(s).flatMap(l=>l.offers.map(o=>o[0])))].filter(name=>client||name===artisan);
const versionId=(s:Site,name:string)=>key(s.base+5100+pros.findIndex(p=>p.name===name));
const bidId=(s:Site,name:string)=>key(s.base+5000+pros.findIndex(p=>p.name===name));
const itemId=(l:Lot,name:string)=>key(l.n+10000+pros.findIndex(p=>p.name===name));
function version(s:Site,name:string):Row{
  const mine=name===artisan?myVersion(s):undefined;
  const sent=mine?mine.submittedAt:s.createdAt.replace(/T.*/,'T15:00:00Z');
  return {id:versionId(s,name),bid_id:bidId(s,name),publication_id:publicationIdOf(s),version_no:1,validity:'current',status:mine?.status??'submitted',
    created_at:mine?.createdAt??s.createdAt,submitted_at:sent,quote_valid_until:mine?.validUntil??null,quote_terms:mine?.terms??null,material_references:mine?.materials??null};
}

// Première et dernière dates connues des lots.
function period(s:Site){
  const starts=lotsOf(s).map(l=>l.start).sort(), ends=[...s.stages.map(r=>r[7])].sort();
  return {desired_start_date:starts[0]??null,desired_end_date:ends.at(-1)??null};
}
function tables():Record<string,Row[]> {
  const seen=visibleSites();
  const e=state.engineering??initialEngineeringState();
  const et=engineeringTables(e);
  const planShared=client&&e.studyPlanReady&&!['to_prepare','in_progress'].includes(e.studyStatus);
  // L'Artisan lit le chantier lui-même là où il participe déjà aux travaux.
  const member=client?seen:seen.filter(s=>s.stage==='in_progress');
  const each=<T,>(fn:(s:Site,l:Lot)=>T)=>seen.flatMap(s=>visibleLots(s).map(l=>fn(s,l)));
  const won=each((s,l)=>l.winner&&(client||l.winner===artisan)?[{s,l,offer:l.offers.find(o=>o[0]===l.winner)!}]:[]).flat();
  const base=(s:Site)=>({project_type:s.type,surface_m2:s.surface,governorate_id:governorateId(s.place)});
  const bids=seen.flatMap(s=>[...bidders(s),...(!client&&myVersion(s)&&!bidders(s).includes(artisan)?[artisan]:[])].map(name=>({s,name})));
  return {
    user_roles:[{user_id:user.id,role}], profiles:[{user_id:user.id,id:user.id,last_workspace:role,display_name:user.user_metadata.display_name}],
    contractor_profiles:client?[]:[{id:company,user_id:worker,business_name:artisan,public_trade_name:artisan,contractor_type:'artisan',public_presentation:pros[0].about,
      years_experience:pros[0].years,availability:pros[0].availability,available_from:pros[0].from,verification_status:'verified',public_identity_status:'approved',governorate_id:key(9)}],
    contractor_trades:client?[]:[{contractor_id:company,trade_id:tradeId('sol')}],
    projects:member.map(s=>({...base(s),id:projectIdOf(s),client_id:clientId(s),initiator_id:clientId(s),project_origin:'client',project_stage:s.stage,
      indicative_budget_millimes:client?s.envelope:null,status:s.review??s.status,created_at:s.createdAt,...period(s)})),
    project_members:member.map(s=>({project_id:projectIdOf(s),user_id:user.id,participation_role:role,status:'accepted'})),
    project_versions:member.map(s=>({...base(s),id:key(s.base+10),project_id:projectIdOf(s),title:s.title,description:s.about,version_no:1,
      status:s.review??(s.status==='published'?'approved':'draft'),created_at:s.createdAt})),
    project_reviews:client?seen.filter(s=>s.status==='published').map(s=>({id:key(s.base+11),'project_versions.project_id':projectIdOf(s),project_version_id:key(s.base+10),
      actor_role:'dao_reviewer',decision:'approved',reason:'Dossier complet, prêt pour la consultation.',created_at:s.createdAt})):[],
    governorates:governorates.map(name=>({id:governorateId(name),name_fr:name,active:true})).sort((a,b)=>a.name_fr.localeCompare(b.name_fr)),
    trades:Object.entries(trades).map(([slug,name])=>({id:tradeId(slug),name_fr:name,active:true})).sort((a,b)=>a.name_fr.localeCompare(b.name_fr)),
    project_requests:each((s,l)=>({id:key(l.n),project_id:projectIdOf(s),created_at:s.createdAt,status:l.winner?'awarded':s.status==='published'?'published':'draft'})),
    project_request_versions:each((s,l)=>({id:key(l.n+2),request_id:key(l.n),project_id:projectIdOf(s),title:l.title,scope:l.scope,version_no:1,trade_id:tradeId(l.slug),
      budget_millimes:l.budget===null?null:l.budget*1000,created_at:s.createdAt})),
    awards:won.map(({s,l})=>({id:key(l.n+4),project_id:projectIdOf(s),status:'confirmed',created_at:s.createdAt})),
    award_items:won.map(({s,l,offer})=>({id:key(l.n+1),request_id:key(l.n),project_id:projectIdOf(s),award_id:key(l.n+4),bid_item_id:itemId(l,l.winner!),
      agreed_millimes:Math.round(offer[1]*1000),contractor_id:proId(l.winner!),active:true,bid_items:{bid_version_id:versionId(s,l.winner!)}})),
    contracts:contracts().map(c=>({award_id:c.award_id,project_id:c.project_id,status:c.status})),
    publications:seen.filter(s=>s.status==='published').map(s=>({...base(s),id:publicationIdOf(s),project_id:projectIdOf(s),status:s.closed?'closed':'published',
      published_at:s.createdAt,visibility:'public',safe_title:s.title,safe_description:s.about,desired_start_date:s.start??period(s).desired_start_date,
      indicative_budget_millimes:s.envelope,submission_deadline:s.deadline?iso(s.deadline):null})),
    publication_requests:each((s,l)=>s.status==='published'?[{id:key(l.n+7),publication_id:publicationIdOf(s),trade_id:tradeId(l.slug),safe_title:l.title,safe_scope:l.scope,request_version_id:key(l.n+2)}]:[]).flat(),
    bids:bids.map(({s,name})=>({id:bidId(s,name),project_id:projectIdOf(s),publication_id:publicationIdOf(s),contractor_id:proId(name)})),
    bid_versions:bids.map(({s,name})=>version(s,name)),
    bid_items:each((s,l)=>l.offers.filter(o=>client||o[0]===artisan).map(([name,price,days,included,excluded])=>({id:itemId(l,name),bid_version_id:versionId(s,name),request_id:key(l.n),
      request_version_id:key(l.n+2),price_millimes:Math.round(price*1000),duration_days:days,inclusions:included,exclusions:excluded||null}))).flat(),
    bid_item_results:each((_,l)=>l.winner?l.offers.filter(o=>client||o[0]===artisan).map(o=>({id:itemId(l,o[0]),bid_item_id:itemId(l,o[0]),status:o[0]===l.winner?'selected':'not_selected'})):[]).flat(),
    documents:[...seen.flatMap(documentsOf),...(planShared?et.documents:[])],
    engineering_mandates:client?et.engineering_mandates:[],engineering_studies:client?et.engineering_studies:[],
    engineering_study_deliverables:planShared?et.engineering_study_deliverables:[],document_revisions:planShared?et.document_revisions:[],
    technical_questions:client?et.technical_questions:[],technical_clarifications:client?et.technical_clarifications:[],
  };
}

// Dossiers de contrat préparés : aucun effet juridique, aucune signature.
function contracts(){
  return awardedSites().flatMap(s=>lotsOf(s).filter(l=>l.winner&&(client||l.winner===artisan)).map(l=>{
    const pct=s.base===0&&l.slug==='sol'?state.progress:s.stages.find(r=>r[0]===l.slug)?.[4]??0;
    const offer=l.offers.find(o=>o[0]===l.winner)!;
    return {id:key(l.n+30),project_id:projectIdOf(s),award_id:key(l.n+4),status:pct===100?'ready':pct?'review':'draft',total_millimes:Math.round(offer[1]*1000),
      created_at:s.createdAt.replace('T09','T16'),validated_at:pct===100?l.start+'T16:00:00Z':null,legal_effect_enabled:false,non_engaging:true,
      parties:[{role:'client',legal_name:s.client+' · '+s.title},{role:'contractor',legal_name:l.winner!}],item_count:1,amendment_count:0,
      current_version_id:key(l.n+31),signature_mode:'none',cancellation_reason:null,lot:l,days:offer[2],included:offer[3],excluded:offer[4]};
  }));
}
// Contrat de travaux facultatif (#900) : confirmé sur les lots terminés, absent ailleurs. Consultation seule en démonstration.
type DemoContract=ReturnType<typeof contracts>[number];
const workState=(c:DemoContract)=>c.status==='ready'?'confirmed':'none';
const workReference=(c:DemoContract)=>'CT-'+c.id.slice(-8).toUpperCase();
function workContractRow(c:DemoContract){
  const site=siteById(c.project_id)!;
  return {awardId:c.award_id,projectId:c.project_id,projectTitle:site.title,viewerRole:client?'client':'contractor',otherParty:client?c.parties[1].legal_name:site.client,
    lots:[c.lot.title],totalMillimes:String(c.total_millimes),reference:workState(c)==='none'?null:workReference(c),state:workState(c),mine:false,open:true};
}
function workContract(awardId:string){
  const c=contracts().find(row=>row.award_id===awardId)!, row=workContractRow(c), at=c.created_at;
  const content={projectTitle:row.projectTitle,clientName:siteById(c.project_id)!.client,contractorName:c.parties[1].legal_name,currency:'TND',
    lots:[{title:c.lot.title,scope:c.lot.scope,inclusions:c.included,exclusions:c.excluded||null,durationDays:c.days,amountMillimes:row.totalMillimes}],
    agreedMillimes:row.totalMillimes,changesMillimes:'0',totalMillimes:row.totalMillimes,terms:null,termsVersion:null,clauses:null};
  const none={canEdit:false,canDeposit:false,canConfirm:false,canDispute:false,canWithdraw:false,canEsign:false,canEsignRefresh:false,canEsignCancel:false};
  return {awardId,projectId:row.projectId,viewerRole:row.viewerRole,open:true,basis:content,esign:{available:false,test:true},canPrepare:false,previous:[],
    contract:row.state==='none'?null:{id:c.id,reference:row.reference,state:row.state,content,contentHash:'0'.repeat(64),preparedAt:at,document:null,...none,
      events:[{event:'prepared',role:'client',at,reason:null},{event:'deposited',role:'client',at,reason:null},{event:'confirmed',role:'contractor',at,reason:null}]}};
}
function contract(id:string){
  const found=contracts().find(c=>c.id===id);
  if(!found)return null;
  const {lot,days,included,excluded,...summary}=found;
  return {contract:summary,version:{id:summary.current_version_id,version_no:1,content_hash:'Version de démonstration',created_at:summary.created_at},
    items:[{id:key(lot.n+32),agreed_millimes:summary.total_millimes,title:lot.title,scope:lot.scope,duration_days:days,inclusions:included,exclusions:excluded||null}],
    parties:summary.parties,acceptances:[],events:[],archives:[],amendments:[]};
}

const counterSite=sites.find(s=>s.title.startsWith('Appartement Les Berges'))!;
function counters(){
  const lot=lotsOf(counterSite).find(l=>l.slug==='sol')!;
  const shop=sites.find(s=>s.stage==='completed')!, floor=lotsOf(shop).find(l=>l.slug==='sol')!;
  return [
    {id:key(24001),project_title:counterSite.title,lot_title:lot.title,original_amount:9850000,amount_millimes:9400000,status:state.counter,
      client_note:'Pouvez-vous vous aligner si nous gardons les plinthes existantes ?',created_at:'2026-12-21T10:00:00Z'},
    {id:key(24002),project_title:shop.title,lot_title:floor.title,original_amount:9600000,amount_millimes:9200000,status:'accepted',
      client_note:'Accord possible pour un démarrage le 20 juillet ?',created_at:'2026-07-06T10:00:00Z'},
  ];
}
const invitationRows=()=>(client?[
  {id:key(25001),project_id:key(25101),expected_role:'client',recipient_name:'Inès',project_title:'Copropriété Les Pins · façade',principal_request_id:null,lot_title:null,created_at:iso(-2),expires_at:iso(6)},
]:[
  {id:key(25002),project_id:key(25102),expected_role:'contractor',recipient_name:'Yassine',project_title:'Maison d’hôtes · Tozeur',principal_request_id:key(25202),lot_title:'Sols en terre cuite',created_at:iso(-1),expires_at:iso(5)},
  {id:key(25003),project_id:projectIdOf(sites.find(s=>s.client==='Karim')!),expected_role:'contractor',recipient_name:'Yassine',project_title:'Résidence El Yasmine · Monastir',principal_request_id:null,lot_title:'Carrelage des six appartements',created_at:'2026-07-10T09:00:00Z',expires_at:'2026-07-24T09:00:00Z',status:'accepted'},
]).map(r=>({status:state.invitations[r.id]??'pending',...r}));

function summaries(){
  return sites.flatMap(s=>{
    const all=s.lots?lotsOf(s):lotsOf(s).filter(l=>l.winner===artisan);
    const mine=all.flatMap(l=>{const o=l.offers.find(o=>o[0]===artisan);return o?[{l,price:Math.round(o[1]*1000)}]:[];});
    if(!mine.length&&!myVersion(s))return [];
    const v=version(s,artisan) as Row&{submitted_at:string|null;created_at:string}, open=mine.filter(({l})=>!l.winner);
    return [{...v,project_id:projectIdOf(s),withdrawn_at:v.status==='withdrawn'?v.submitted_at:null,expires_at:iso(30),publication_title:s.title,
      publication_status:s.closed?'closed':'published',submission_deadline:s.deadline?iso(s.deadline):null,lot_count:Math.max(1,mine.length),
      total_millimes:mine.reduce((sum,m)=>sum+m.price,0),selected_count:mine.filter(({l})=>l.winner===artisan).length,
      not_selected_count:mine.filter(({l})=>l.winner&&l.winner!==artisan).length,pending_items:open.map(({l,price})=>({title:l.title,price_millimes:price}))}];
  }).sort((a,b)=>(b.submitted_at??b.created_at).localeCompare(a.submitted_at??a.created_at));
}

// Un avis technique ne reçoit que les données autorisées, à partir des offres réellement visibles côté Client.
function controlView(s:EngineeringState,viewer:'controller'|'client'|'contractor'){
  const site=sites[0];
  const news=photoJournal(journal(site),client,site.title,artisan,id=>documentsOf(site).find(d=>d.id===id)?.path,new URLSearchParams()).entries
    .filter(e=>e.awardItemId===floor).slice(0,6).map(e=>({id:e.id,at:e.createdAt,note:e.note??'Photo du chantier',photos:e.photos}));
  return engineeringControls(s,viewer).map(l=>({...l,news}));
}
function anonymousOffers(){
  const site=sites.find(s=>projectIdOf(s)===tunis)!;
  const lot=lotsOf(site).find(l=>l.slug==='sol')!;
  if(lot.winner||state.awards[key(lot.n)])return [];
  return lot.offers.filter(o=>o[0]!==artisan||myVersion(site)?.status==='submitted').map(([name,_amount,days,included,excluded],i)=>({
    itemId:itemId(lot,name),number:i+1,submittedAt:String(version(site,name).submitted_at),durationDays:days,inclusions:included,exclusions:excluded||null,priceMillimes:null,lines:[] as never[],
  }));
}
function rpc(name:string,args:Row):unknown {
  const explicitSite=args.p_project_id==null?undefined:siteById(args.p_project_id);
  if(args.p_project_id!=null&&(!explicitSite||!visibleSites().includes(explicitSite)))throw new Error('Chantier de démonstration indisponible');
  const site=explicitSite??sites[0];
  switch(name){
    case 'my_effective_settings':return {workspace:role,catalog_version:SETTINGS_CATALOG_VERSION,version:1,project_id:args.p_project_id,
      settings:Object.fromEntries(SETTINGS_CATALOG.filter(s=>s.workspaces.includes(role)).map(s=>[s.key,{value:s.default,state:s.default===false?'unavailable':'available',source:'default'}]))};
    case 'project_today_v1':return snapshot(site).data;
    case 'schedule_delays_v1':return snapshot(site).delays;
    case 'project_payment_status_v1':{
      // Même règle que la base : lots attribués, versements confirmés.
      const {data,rows}=snapshot(site), lots=ledger(site,rows,data,client).lots.map(l=>l.summary), paid=lots.filter(l=>Number(l.confirmedMillimes)>0).length;
      return {projectId:projectIdOf(site),automatic:paid>0,canOpenPayments:lots.length>0,
        status:!client||!paid?null:lots.every(l=>Number(l.confirmedMillimes)>=Number(l.revisedMillimes))?'paid':'partial'};}
    case 'engineering_followup_v1':return client?clientEngineeringFollowup(state.engineering??initialEngineeringState(),projectIdOf(site)):{version:name,projectId:projectIdOf(site),viewerRole:role,mandates:[],studies:[],missions:[],inspections:[]};
    case 'engineering_study_command':if(!client)throw new Error('Action indisponible pour ce rôle.');return clientEngineeringStudyRpc(state.engineering??=initialEngineeringState(),args,save);
    case 'engineering_fee_payment_v1':
    case 'engineering_fee_payment_answer_v1':
      if(!client)throw new Error('Action indisponible pour ce rôle.');
      return clientEngineeringFeeRpc(state.engineering??=initialEngineeringState(),name,args,save);
    case 'engineering_fees_v1':return client&&projectIdOf(site)===villa?engineeringFees(state.engineering??initialEngineeringState()):[];
    case 'offer_opinions_v1':return client&&args.p_publication_id===publicationIdOf(sites.find(s=>projectIdOf(s)===tunis)!)?engineeringOffers(state.engineering??initialEngineeringState(),anonymousOffers()).map(l=>({lotId:l.lotId,name:engineerName,numbers:Object.fromEntries(l.offers.map(o=>[o.itemId,o.number])),opinion:l.opinion})):[];
    case 'engineering_study_question_command':if(!client)throw new Error('Action indisponible pour ce rôle.');return studyQuestionCommand(state.engineering??=initialEngineeringState(),args,owner,save);
    case 'engineering_team_v1':return client?clientEngineeringTeam(state.engineering??initialEngineeringState(),projectIdOf(site)):{missions:[],waiting:[]};
    case 'engineering_professional_directory':{
      const e=state.engineering;
      const verified=e?.qualifications.filter(q=>q.review_status==='verified'&&(!q.valid_until||Date.parse(q.valid_until)>Date.now()))??[];
      return client&&e?.directoryVisible&&verified.length?[{user_id:engineerId,name:e.practiceName,specialties:verified.map(q=>q.specialty)}]:[];
    }
    case 'direct_offers_v1':return {viewer_role:role,eligible_lots:[],offers:[]};
    case 'direct_offer_negotiation_v1':return {viewer_role:role,eligible_lots:[],offers:[],history:[]};
    case 'project_decisions_v1':return decisions(site);
    case 'publication_lot_availability':{
      const s=sites.find(s=>publicationIdOf(s)===args.p_publication_id);
      return s?lotsOf(s).map(l=>({publication_request_id:key(l.n+7),request_id:key(l.n),status:l.winner?'awarded':'published',accepts_offers:Boolean(s.deadline)&&!l.winner})):[];}
    case 'my_bid_summaries':return client?[]:summaries();
    case 'my_artisan_counter_proposals':return client?[]:counters();
    case 'respond_bid_counter':
      if(client||args.p_id!==key(24001))throw new Error('Contre-proposition inconnue');
      state.counter=args.p_accept?'accepted':'declined';save();return null;
    case 'client_bid_counter_options':{
      const s=sites.find(s=>publicationIdOf(s)===args.p_publication_id);
      return s?lotsOf(s).filter(l=>!l.winner).flatMap(l=>l.offers.filter(o=>o[0]===artisan&&s===counterSite&&l.slug==='sol')
        .map(()=>({bid_item_id:itemId(l,artisan),allowed:true,status:state.counter,amount_millimes:9400000}))):[];}
    case 'my_project_invitations':return invitationRows();
    case 'respond_my_project_invitation':state.invitations[String(args.p_invitation_id)]=args.p_accept?'accepted':'declined';save();return {status:state.invitations[String(args.p_invitation_id)]};
    case 'my_received_reviews':return client?[]:reviewsOf(artisan).map(r=>({...r,status:'published',response_status:r.response?'published':null,response_editable_until:null,report_status:null}));
    case 'professional_reviews':{
      const p=pros.find(p=>proId(p.name)===args.p_contractor_id);
      return p?{summary:summaryOf(p),items:reviewsOf(p.name).slice(Number(args.p_offset??0),Number(args.p_offset??0)+Number(args.p_limit??10))}:{summary:null,items:[]};}
    case 'my_review_opportunities':return client?sites.filter(s=>s.stage==='completed').flatMap(s=>s.stages.map(row=>{
      const own=reviewsOf(artisan)[0], left=state.reviews[proId(row[2])];
      return {project_id:projectIdOf(s),project_title:s.title,project_stage:s.stage,contractor_id:proId(row[2]),contractor_name:row[2],
        review:row[2]===artisan?{id:own.id,status:'published',rating:own.rating,criteria:own.criteria,comment:own.comment,created_at:'2026-09-20T10:00:00Z',edited_at:null,hidden_reason:null}
          :left?{id:key(26000+ids(row[0])),status:'published',rating:left.rating,criteria:{quality:null,deadlines:null,budget:null,communication:null,cleanliness:null},comment:left.comment,created_at:left.at,edited_at:null,hidden_reason:null}:null};
    })):[];
    case 'submit_contractor_review':{
      const input=args.p_input as {rating:number;comment:string};
      state.reviews[String(args.p_contractor_id)]={rating:Number(input.rating),comment:String(input.comment).slice(0,2000),at:new Date().toISOString()};save();
      return {id:key(26000),status:'published',edited:false};}
    case 'project_review_history':return {
      events:[...(site.status==='published'?[{id:key(site.base+14),action:'publication_created',actor_name:site.client,created_at:site.createdAt.replace('T09','T15'),metadata:{}},
        {id:key(site.base+15),action:'review_approved',actor_name:'Équipe D.A.O.',created_at:site.createdAt.replace('T09','T14'),metadata:{reason:'Dossier complet et lots cohérents.'}}]:[]),
        ...(site.status==='published'||site.review?[{id:key(site.base+16),action:'review_submitted',actor_name:site.client,created_at:site.createdAt.replace('T09','T11'),metadata:{}}]:[]),
        {id:key(site.base+17),action:'project_created',actor_name:site.client,created_at:site.createdAt,metadata:{}}],
      versions:[{id:key(site.base+10),version_no:1,title:site.title,author_name:site.client,created_at:site.createdAt,status:site.review??(site.status==='published'?'approved':'draft'),description:site.about,
        lots:lotsOf(site).map(l=>({id:key(l.n+2),title:l.title,version_no:1,scope:l.scope,sub_lots:[]}))}]};
    case 'my_bid_counter_preference':return {enabled:true};
    default:return [];
  }
}

function plan(site:Site):NativeExecutionPlanDTO {
  const {data,rows}=snapshot(site);
  return {schemaVersion:1,projectId:projectIdOf(site),generatedAt:new Date().toISOString(),viewer:{workspace:role},
    canReadTracking:true,canReadInspections:false,canReadWorkSituations:false,canComment:false,
    sourceRevisions:{plan:1,executionCursor:null},page:{limit:50,nextCursor:null},agreementsByAward:[],
    activities:{supported:true,items:[],truncated:false},dependencies:[],changeProposals:[],changeProposalsTruncated:false,forecast:null,
    lots:data.lots.map((l,i)=>{
      const [id,,,,,,start,end,scope]=rows[i], n=at(site,id);
      return {requestId:l.request_id,requestVersionId:key(n+2),title:l.title,scope,status:'awarded',
        award:{awardId:key(n+4),awardItemId:l.award_item_id,contractorId:proId(l.contractor_name),contractorName:l.contractor_name},
        permissions:{canRead:true,canPrepareChange:false,canDeclareProgress:!client&&site.base===0&&id==='sol',canReviewProgress:false,canAcceptEngagingChange:false,canEditActivities:false},
        dates:{proposed:null,agreed:null,plan:{start,end,state:'planned',revision:1,source:'dao_lot_plan'},observed:null},
        progress:l.progress_at?{eventId:key(n+11),percent:l.percent,status:l.status,at:l.progress_at,observation:null}:null,
        quantities:site.base===0&&id==='sol'?[{quoteLineId:null,unit:'m²',executedMilli:String(state.progress*1500),referenceMilli:'150000'}]:[],
        officialSubLots:[],executionSubLots:[],milestones:[{key:'finish-'+id,eventId:key(n+17),
          title:workLabels(id)[2],targetDate:end,status:l.percent===100?'completed':'planned',at:l.percent===100?(l.progress_at??end):site.createdAt}],dependencies:[],modalities:null};
    })};
}

function journal(site:Site){
  const {data,rows}=snapshot(site);
  const own=(row:StageRow)=>row[2]===artisan;
  return {project_id:projectIdOf(site),can_observe:client,next_cursor:null,
    lots:data.lots.map(l=>({...l,can_write:!client&&site.base===0,sub_lots:[],quantities:[],latest_progress:{status:l.status,percent:l.percent}})),
    events:[...(site.base===0?state.events:[]),...chronology(site,rows),...data.lots.flatMap((l,i)=>{
      const floor=site.base===0&&rows[i][0]==='sol';
      return (floor||l.progress_at&&l.percent)?[{id:key(site.base+2100+i),award_item_id:l.award_item_id,
        actor_id:own(rows[i])?worker:key(at(site,rows[i][0])+12),kind:'progress',created_at:floor?'2026-12-22':l.progress_at,status:floor?'in_progress':l.status,percent:floor?60:l.percent,
        note:floor?'90 m² posés sur 150 m²':l.title,observations:[],evidence:data.latest_proofs.filter(p=>p.award_item_id===l.award_item_id)}]:[];
    })].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)))};
}

type Message={id:string;created_at:string;author_id:string;body:string};
type Talk={id:string;project_title:string;clientName:string;pro:string;unread:number;messages:Message[]};
function conversations():Talk[]{
  const all:Talk[]=[{id:key(95),project_title:title,clientName:'Inès',pro:artisan,unread:client?0:1,messages:[
    ...exchanges.map(([date,who,body],i)=>({id:key(6000+i),created_at:'2026-'+date+'T'+(10+i%6)+':00:00Z',author_id:who==='client'?owner:worker,body})),
    {id:key(93),created_at:'2026-12-20T08:30:00Z',author_id:owner,body:'Les carreaux de la terrasse sont livrés. Pouvez-vous vérifier le calepinage ?'},
    {id:key(94),created_at:'2026-12-21T11:00:00Z',author_id:worker,body:'Plan de pose vérifié. Je propose aussi les plinthes du couloir dans les modifications de périmètre.'},
  ]},...talks.map(([where,who,pro,forClient,forArtisan,lines],i):Talk=>({id:key(9500+i),project_title:where,clientName:who,pro,unread:client?forClient:forArtisan,
    messages:lines.map(([created_at,by,body],j)=>({id:key(6100+i*20+j),created_at,author_id:by==='client'?(who==='Inès'?owner:key(9600+i)):(pro===artisan?worker:key(9700+i)),body}))}))];
  return all.filter(t=>client?t.clientName==='Inès':t.pro===artisan).map(t=>({...t,unread:state.read.includes(role+t.id)?0:t.unread,
    messages:[...t.messages,...state.messages.filter(m=>m.talk===t.id).map(m=>({id:m.id,created_at:m.at,author_id:m.by==='client'?owner:worker,body:m.body}))]}))
    .sort((a,b)=>b.messages.at(-1)!.created_at.localeCompare(a.messages.at(-1)!.created_at));
}

function notifications(search:URLSearchParams){
  const jasmin=projectIdOf(sites[0]), berges=projectIdOf(counterSite);
  const rows=(client?[
    ['decision_expected',-.2,jasmin,proposal.id],['project_message',-.6,key(9500)],['invitation_expiring',-1,key(25001)],['payment_answered',-2.1,jasmin],
    ['project_message',-2.6,key(9502)],['review_approved',-4,berges],['invitation_accepted',-9,jasmin],
  ]:[
    ['project_message',-.3,key(9504)],['invitation_received',-1,key(25002)],['rfi_clarification',-1.4,key(27001)],['payment_answered',-2.2,jasmin],
    ['project_message',-3,key(9505)],['bid_result',-6,key(1300005)],['bid_result',-12,publicationIdOf(sites.find(s=>s.client==='Leïla')!)],
  ] as [string,number,string,string?][]).map(([kind,age,target_id,source_id]:(string|number|undefined)[],i)=>{
    const id=key(28000+(client?0:50)+i), date=iso(Number(age));
    return {id,kind,created_at:date,read_at:i>3||state.read.includes(id)||state.read.includes(role+'all')?date:null,
      action_required:kind==='invitation_expiring',expires_at:kind==='invitation_expiring'?iso(6):null,target_id,source_id:source_id??null};
  });
  const unread_count=rows.filter(r=>!r.read_at).length;
  const list=rows.filter(r=>(search.get('unread')!=='true'||!r.read_at)&&(search.get('action')!=='true'||r.action_required));
  return {rows:list.slice(0,Number(search.get('limit')??20)),next_cursor:null,workspace:role,unread_count};
}

function tickets(){
  const first=client?['Ajouter une deuxième adresse au dossier','project','Bonjour, comment indiquer une entrée de livraison différente pour la Villa Jasmin ?','Bonjour Inès, indiquez-la dans les informations privées du chantier : seuls les professionnels autorisés la verront.']
    :['Remplacer une photo de réalisation','professional_profile','Bonjour, puis-je remplacer la photo de la terrasse sans repasser toute la vérification ?','Bonjour Yassine, oui. Seule la nouvelle photo sera contrôlée, votre fiche reste publiée.'];
  const id=key(client?29001:29002), date='2026-12-17T09:00:00Z', later='2026-12-17T11:30:00Z';
  const ticket=<T extends {id:string}>(extra:T)=>({project_id:null,unread_count:0,assignee_label:'Équipe D.A.O.',...extra});
  return [
    ...state.tickets.filter(t=>t.role===role).map((t,i)=>({ticket:ticket({id:t.id,reference:'DEMO-10'+(i+3),subject:t.subject,category:t.category,status:'waiting_staff',created_at:t.at,updated_at:t.at,last_message_at:t.at,assignee_label:null}),
      messages:t.bodies.map((body,j)=>({id:t.id.slice(0,-2)+String(j).padStart(2,'0'),ticket_id:t.id,author_role:'requester',author_label:user.user_metadata.display_name,body,created_at:t.at}))})),
    {ticket:ticket({id,reference:client?'DEMO-101':'DEMO-102',subject:first[0],category:first[1],status:'resolved',created_at:date,updated_at:later,last_message_at:later}),
      messages:[{id:key(29010),ticket_id:id,author_role:'requester',author_label:user.user_metadata.display_name,body:first[2],created_at:date},
        {id:key(29011),ticket_id:id,author_role:'staff',author_label:'Équipe D.A.O.',body:first[3],created_at:later}]},
  ];
}
function questions(){
  const lot=lotsOf(counterSite).find(l=>l.slug==='sol')!, bath=lotsOf(counterSite).find(l=>l.slug==='electricite')!;
  const row=(id:number,l:Lot,mine:boolean,body:string,answer:string|null,created_at:string)=>({id:key(id),created_at,project_id:projectIdOf(counterSite),publication_id:publicationIdOf(counterSite),
    publication_request_id:key(l.n+7),request_id:key(l.n),project_title:counterSite.title,lot_title:l.title,body,status:answer?'published':'new',mine:!client&&mine,owner:client,
    author_label:mine?(client?'Un professionnel':'Vous'):'Un professionnel',unread:false,
    clarifications:answer?[{id:key(id+50),version_no:1,body:answer,impacts_scope:false,published_at:'2026-12-20T16:00:00Z'}]:[],documents:[]});
  return [row(27001,lot,true,'La chape de la cuisine est-elle à la même hauteur que celle du séjour ?','Oui, écart mesuré de 3 mm. Un ragréage léger suffit.','2026-12-19T09:00:00Z'),
    ...(client?[row(27002,bath,false,'Le tableau actuel peut-il rester dans l’entrée ?',null,'2026-12-22T09:40:00Z')]:[])];
}
function myDossier(){
  const me=pros[0], today='2026-12-01T10:00:00Z';
  const file=(n:number,purpose:string,name:string)=>({id:key(31000+n),purpose,original_name:name,mime_type:'application/pdf',size_bytes:184000,status:'approved',public_consent:false,content_sha256:null,created_at:today});
  return {profile:{id:company,business_name:artisan,public_trade_name:artisan,contractor_type:me.type,public_presentation:me.about,years_experience:me.years,availability:me.availability,available_from:me.from,
      verification_status:'verified',public_identity_status:'approved'},
    details:{review_status:'approved',founded_year:2026-me.years,specialties:'Grand format, faïence, pierre naturelle, calepinage',city:me.city,governorate_id:key(9),office_address:'Zone artisanale (adresse fictive)',
      legal_name:artisan,tax_identifier:'DEMO-0000',registration_identifier:'DEMO-RNE',professional_email:'contact@example.invalid',show_professional_email:false,social_links:[]},
    areas:['Sousse','Monastir','Mahdia','Nabeul'].map(name=>({governorate_id:governorateId(name),delegation_id:null})),
    files:[file(1,'registration','extrait-rne-fictif.pdf'),file(2,'insurance','attestation-assurance-fictive.pdf')],
    portfolio:portfolioOf(me).map(({assets,...p},i)=>({...p,trade_id:tradeId('sol'),governorate_id:key(9),created_at:today,
      files:assets.map(a=>({...a,content_sha256:'demo-'+i,created_at:today,size_bytes:64500}))}))};
}

const reply=(data:unknown,status=200)=>Response.json(data,{status});
const ok=(data:unknown)=>reply({data});
const unavailable=()=>reply({error:'Cette opération est indisponible en démonstration.'},403);
function bodyOf(init?:RequestInit) {
  return typeof init?.body==='string' ? JSON.parse(init.body) : {};
}
async function rest(input:RequestInfo|URL,init?:RequestInit) {
  const url=new URL(String(input));
  const table=url.pathname.split('/').pop()!;
  if(url.pathname.includes('/rpc/')) {
    try { return reply(engineerState?engineeringRpc(engineerState,table,bodyOf(init),save,anonymousOffers()):rpc(table,bodyOf(init))); }
    catch(error) { return reply({code:'42501',message:(error as Error).message},403); }
  }
  if(!['GET','HEAD'].includes(init?.method??'GET'))return unavailable();
  let rows=(engineerState?engineeringTables(engineerState):tables())[table]??[];
  for(const [field,filter] of url.searchParams){
    if(['select','order','limit','offset','or'].includes(field))continue;
    const [op,...rest]=filter.split('.');
    const value=rest.join('.');
    if(op==='eq')rows=rows.filter(r=>String(r[field])===value);
    if(op==='neq')rows=rows.filter(r=>String(r[field])!==value);
    if(op==='in')rows=rows.filter(r=>value.slice(1,-1).split(',').includes(String(r[field])));
    if(filter==='not.is.null')rows=rows.filter(r=>r[field]!=null);
  }
  rows=rows.slice(0,Number(url.searchParams.get('limit')??rows.length));
  return reply(new Headers(init?.headers).get('accept')?.includes('object') ? rows[0]??null : rows);
}

const local=new PostgrestClient('https://demo.invalid/rest/v1',{fetch:rest});
const identity={...session};
const api={
  from:local.from.bind(local),rpc:local.rpc.bind(local),
  storage:{from:()=>({uploadToSignedUrl:async(path:string,_token:string,photo:Blob)=>{if(engineer)return {error:{message:'Ajout de fichiers indisponible dans cette démonstration.'}};await keepPhoto(path,photo);return {error:null};}})},
  auth:{
    getUser:async()=>({data:{user},error:null}),getSession:async()=>({data:{session:identity},error:null}),
    signOut:async()=>{parent.postMessage('demo-exit','*');return {error:null};},
    onAuthStateChange:(listen:(event:string,session:typeof identity)=>void)=>{
      let live=true;
      queueMicrotask(()=>{if(live)listen('INITIAL_SESSION',identity);});
      return {data:{subscription:{unsubscribe(){live=false;}}}};
    },
  },
};
export const supabaseBrowser=()=>api;

function works(site:Site,search:URLSearchParams){
  const list=lotsOf(site).filter(l=>client||l.winner===artisan);
  const lots=list.map(l=>({requestId:key(l.n),requestVersionId:key(l.n+2),requestVersion:1,
    title:l.title,tradeId:tradeId(l.slug),status:l.winner?'awarded':'published',lockReason:l.winner?'awarded':'published',awarded:Boolean(l.winner),
    itemCount:3,toConfirmCount:0,customCount:3,measuredCount:0,validatedCount:0,withoutSubLotCount:3,subLots:[]}));
  const items=list.flatMap(l=>workLabels(l.slug).map((label,j)=>({id:key(l.n+3000+j),requestId:key(l.n),label,unitCode:l.slug==='sol'&&j===1?'m2':'forfait',
    subLotId:null,workId:null,workCode:null,catalogPath:null,custom:true,confirmation:'selected',origin:'manual',
    ordinal:j+1,status:'active',revision:1,measurable:false,takeoffs:0,validatedTakeoffs:0,subLotCurrent:true})));
  return ok({projectId:projectIdOf(site),canEdit:false,catalogVersion:null,lots:lots.map(l=>({...l,items:items.filter(i=>i.requestId===l.requestId)})),removedCount:0,totals:{items:items.length,toConfirm:0,custom:items.length,measured:0,validated:0},
    total:items.length,items:items.filter(i=>!search.get('request_id')||i.requestId===search.get('request_id')),nextCursor:null});
}
function team(site:Site){
  const crew=[...new Set(lotsOf(site).flatMap(l=>l.winner&&(client||l.winner===artisan)?[l.winner]:[]))];
  const member=(id:string,user_id:string,participation_role:string,name:string)=>({id,user_id,participation_role,status:'accepted',can_view_private_details:true,name});
  return {members:[member(key(site.base+90),clientId(site),'client',site.client),
      ...crew.map((name,i)=>member(key(site.base+33000+i),name===artisan?worker:key(33100+pros.findIndex(p=>p.name===name)),'contractor',name))],
    invitations:[],events:[],is_client:client,can_prepare:false,can_view_private_details:client};
}
// Les images de démonstration restent des fichiers publics : le « téléchargement » ne lit aucun réseau.
const localImages=new WeakMap<Blob,string>();
function image(path:string){
  const response=new Response(null,{status:200});
  const blob=new Blob(['demo'],{type:'image/webp'});
  localImages.set(blob,path);
  response.blob=async()=>blob;
  return response;
}

async function mutate(path:string,method:string,body:Row):Promise<Response> {
  const at=new Date().toISOString();
  if(path==='/api/messages'){
    const talk=conversations().find(t=>t.id===body.conversation_id);
    if(!talk)return unavailable();
    if(method==='POST' && typeof body.body==='string' && body.body.trim())state.messages.push({id:crypto.randomUUID(),talk:talk.id,by:client?'client':'artisan',body:body.body.slice(0,1000),at});
    if(!state.read.includes(role+talk.id))state.read.push(role+talk.id);
    save();
    return ok(null);
  }
  if(path==='/api/messages/conversations')return ok(conversations()[0].id);
  if(path==='/api/notifications'){
    state.read.push(typeof body.id==='string'?body.id:role+'all');
    save();
    return ok({acknowledged:true});
  }
  if(path==='/api/support/tickets' && typeof body.subject==='string' && typeof body.body==='string'){
    const id=crypto.randomUUID();
    state.tickets.unshift({id,role,subject:body.subject.slice(0,160),category:String(body.category??'other'),bodies:[body.body.slice(0,1000)],at});
    save();
    return ok(tickets().find(t=>t.ticket.id===id)!.ticket);
  }
  if(path.startsWith('/api/support/tickets/')){
    const ticket=ownedTicket(state.tickets,role,path);
    if(!ticket)return unavailable();
    if(path.endsWith('/read'))return ok({});
    if(!ticket || typeof body.body!=='string')return unavailable();
    ticket.bodies.push(body.body.slice(0,1000));
    save();
    return ok(tickets().find(t=>t.ticket.id===ticket.id)!.messages.at(-1));
  }
  if(path.startsWith('/api/rfi/') && path.endsWith('/read'))return ok({acknowledged:true});
  if(path==='/api/projects/material-choices'){
    if(body.action==='upload'){const id=crypto.randomUUID();return ok({documentId:id,path:id,token:'visite'});}
    return materialCommand(body,client)?ok(materials(sites[0],materialLot(sites[0]),client)):unavailable();
  }
  if(client && path==='/api/projects/scope-changes' && body.changeId===proposal.id && state.scope==='pending' && ['accept','reject'].includes(String(body.action))){
    state.scope=body.action==='accept'?'accepted':'rejected';
    save();
    const {data,rows}=snapshot(sites[0]);
    return ok(scope(sites[0],rows,data,client,state.scope));
  }
  if(client&&path==='/api/documents/dossier'&&body.revision_id){try{return ok(clientEngineeringStudyReview(state.engineering??=initialEngineeringState(),body,save));}catch{return unavailable();}}
  if(path==='/api/documents/download'||path==='/api/documents/project/download'){
    const e=state.engineering;
    if(client&&body.document_id===sampleStudyDocument&&e?.studyPlanReady&&!['to_prepare','in_progress'].includes(e.studyStatus))return ok('/simulateur/plans.webp');
    const d=visibleSites().flatMap(documentsOf).find(d=>d.id===body.document_id);
    return d?ok(d.path):unavailable();
  }
  if(path==='/api/professionals' && body.action==='download'){
    const photo=assetPath((body.input as Row)?.id);
    return photo?image('/simulateur/'+photo+'.webp'):unavailable();
  }
  if(client && path==='/api/btp/estimates' && body.action==='preview')return ok(null);
  if(client && path==='/api/projects/report-share' && body.action==='list')return ok({shares:[]});
  if(client && path==='/api/awards'){
    for(const s of visibleSites())for(const l of lotsOf(s)){
      const offer=!l.winner&&l.offers.find(o=>itemId(l,o[0])===body.bid_item_id);
      if(!offer)continue;
      state.awards[key(l.n)]=offer[0];
      save();
      return ok({id:key(l.n+4)});
    }
    return unavailable();
  }
  if(client && path==='/api/awards/cancel'){
    const lot=visibleSites().flatMap(lotsOf).find(l=>key(l.n+1)===body.award_item_id);
    if(!lot || !state.awards[key(lot.n)])return unavailable();
    delete state.awards[key(lot.n)];
    save();
    return ok({});
  }
  if(!client&&path==='/api/projects/technical-controls'){try{return ok(engineeringReserveCommand(state.engineering??=initialEngineeringState(),body,'contractor',save));}catch{return unavailable();}}
  if(path==='/api/projects/site-photos'){const done=changePhotos(body,client,key(701),worker);return done?ok(done):unavailable();}
  if(!client && path==='/api/projects/execution' && body.award_item_id===key(701)){
    if(body.kind==='progress'){
      const n=Number(body.percent);
      if(!Number.isInteger(n)||n<0||n>100)return unavailable();
      state.progress=n;
    }
    const event={...body,id:crypto.randomUUID(),created_at:at,actor_id:worker,evidence:[],observations:[]};
    state.events.unshift(event);
    save();
    return ok(event);
  }
  if(!client && path.startsWith('/api/bids'))return offer(path,body,at);
  return unavailable();
}
function offer(path:string,body:Row,date:string):Response {
  const site=sites.find(s=>s.lots&&s.deadline&&(publicationIdOf(s)===body.publication_id||versionId(s,artisan)===body.version_id
    ||lotsOf(s).some(l=>itemId(l,artisan)===body.bid_item_id)));
  if(!site)return unavailable();
  if(path==='/api/bids')state.bids[site.base]??={status:'draft',createdAt:date,submittedAt:null,items:{}};
  const bid=state.bids[site.base];
  if(path==='/api/bids/withdraw'&&bid?.status==='submitted'){delete state.bids[site.base];save();return ok({});}
  if(bid?.status!=='draft')return unavailable();
  if(path==='/api/bids/items'){
    const lot=lotsOf(site).find(l=>key(l.n+7)===body.publication_request_id);
    if(!lot)return unavailable();
    bid.items[lot.slug]={price:Number(body.price_millimes),days:Number(body.duration_days),included:String(body.inclusions??'').slice(0,1000),excluded:String(body.exclusions??'').slice(0,1000)};
    save();
    return ok({...body,id:itemId(lot,artisan),bid_version_id:versionId(site,artisan),request_version_id:key(lot.n+2)});
  }
  if(path==='/api/bids/quote/metadata')Object.assign(bid,{validUntil:body.valid_until,terms:body.terms,materials:body.material_references});
  if(path==='/api/bids/submit' && Object.keys(bid.items).length)Object.assign(bid,{status:'submitted',submittedAt:date});
  save();
  return ok(version(site,artisan));
}

async function request(input:RequestInfo|URL,init?:RequestInit):Promise<Response> {
  const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,'https://demo.invalid');
  const path=url.pathname, search=url.searchParams, method=init?.method??'GET';
  if(engineerState){
    if(path==='/api/documents/project/download'&&method==='POST'){
      return engineerState.studyPlanReady&&bodyOf(init).document_id===sampleStudyDocument?ok('/simulateur/plans.webp'):unavailable();
    }
    if(path==='/api/projects/technical-controls'){
      if(method==='GET')return ok(controlView(engineerState,'controller').filter(l=>!search.has('project_id')||l.projectId===search.get('project_id')));
      if(method==='POST'){try{const body=bodyOf(init);return ok(body.action==='reserve'?engineeringReserveCommand(engineerState,body,'controller',save):submitEngineeringControl(engineerState,body,save));}catch{return unavailable();}}
      return unavailable();
    }
    if(method!=='GET')return unavailable();
    switch(path){
      case '/api/notifications':return ok({rows:[],next_cursor:null,workspace:'engineering',unread_count:0});
      case '/api/support/summary':return ok({unread:0,open:0});
      case '/api/support/tickets':return ok({items:[],next_cursor:null,total:0});
      case '/api/messages/conversations':case '/api/messages':return ok([]);
      default:return unavailable();
    }
  }
  if(method!=='GET')return mutate(path,method,bodyOf(init));
  const awardId=search.get('award_id');
  const projectId=search.get('project_id');
  const site=selectSite(sites,projectId,awardId,projectIdOf,(s,id)=>lotsOf(s).some(l=>key(l.n+4)===id));
  if(!site)return unavailable();
  if(!visibleSites().includes(site))return unavailable();
  if(path.startsWith('/api/contracts/')&&path!=='/api/contracts/agreements'&&path!=='/api/contracts/work'){
    const found=contract(path.split('/').pop()!);
    return found?ok(found):unavailable();
  }
  if(path.startsWith('/api/support/tickets/')){
    const found=tickets().find(t=>t.ticket.id===path.split('/').pop());
    return found?ok(found):unavailable();
  }
  switch(path){
    case '/api/projects/execution':return ok(journal(site));
    case '/api/projects/technical-controls':return ok(projectIdOf(site)===villa?controlView(state.engineering??initialEngineeringState(),client?'client':'contractor'):[]);
    case '/api/projects/site-photos':return ok(photoJournal(journal(site),client,site.title,artisan,id=>documentsOf(site).find(d=>d.id===id)?.path,search));
    case '/api/projects/native-execution':return ok(plan(site));
    case '/api/projects/payments':{const {data,rows}=snapshot(site);return ok(ledger(site,rows,data,client));}
    case '/api/projects/reception':{const {data,rows}=snapshot(site);return ok(receptions(ledger(site,rows,data,client),rows,client));}
    case '/api/projects/budget':return client?ok(snapshot(site).budget):unavailable();
    case '/api/projects/work-items':return works(site,search);
    case '/api/projects/team':return ok(team(site));
    case '/api/projects/scope-changes':{const {data,rows}=snapshot(site);return ok(scope(site,rows,data,client,state.scope));}
    case '/api/projects/material-choices':return ok(materials(site,materialLot(site),client));
    case '/api/projects/schedule-delays':return ok(snapshot(site).delays);
    // Métrés et estimation : écrans ouverts au Client propriétaire, sans tarif ni quantité inventés.
    case '/api/btp/takeoffs':return client?ok({items:[]}):unavailable();
    case '/api/btp/estimates':return client?ok({estimates:[]}):unavailable();
    case '/api/btp/prices':return client?ok({items:[]}):unavailable();
    case '/api/btp/catalog':return ok({lots:[],units:[],measurementTemplates:[],catalogVersion:null});
    case '/api/documents/dossier':{const {data,documents}=snapshot(site);return ok(dossier(site,client,data,documents));}
    case '/api/messages/conversations':return ok(conversations().map(t=>({id:t.id,project_title:t.project_title,participant_name:client?t.pro:t.clientName,unread_count:t.unread,
      last_message:t.messages.at(-1)?.body,last_message_at:t.messages.at(-1)?.created_at})));
    case '/api/messages':return ok(conversations().find(t=>t.id===search.get('conversation_id'))?.messages??[]);
    case '/api/notifications':return search.get('view')==='preferences'?ok({invitation_expiring:true}):ok(notifications(search));
    case '/api/support/summary':return ok({unread:0,open:state.tickets.filter(t=>t.role===role).length});
    case '/api/support/tickets':{const items=tickets().map(t=>t.ticket);return ok({items,next_cursor:null,total:items.length});}
    case '/api/rfi':{const items=questions().filter(q=>!search.get('publication_request_id')||q.publication_request_id===search.get('publication_request_id'));return ok({items,has_more:false,unread:0});}
    case '/api/professionals':{
      if(search.get('view')==='directory')return ok(directory());
      if(search.get('view')==='public'){const found=publicProfile(search.get('id'),search.get('preview')==='true');return found?ok(found):unavailable();}
      return client?unavailable():ok(myDossier());}
    case '/api/contracts':return ok(contracts().map(({lot:_lot,days:_days,included:_included,excluded:_excluded,...summary})=>summary));
    case '/api/contracts/work':return awardId?ok(workContract(awardId)):ok(contracts().map(workContractRow));
    case '/api/contracts/agreements':{
      const {data,rows}=snapshot(site);
      const items=data.lots.flatMap((l,i)=>key(at(site,rows[i][0])+4)===awardId?[{award_item_id:l.award_item_id,request_id:l.request_id,
        agreed_millimes:l.agreed_millimes,title:l.title,scope:rows[i][8],sub_lots:[]}]:[]);
      const index=rows.findIndex(row=>key(at(site,row[0])+4)===awardId), row=rows[index];
      if(!row)return unavailable();
      // Conditions déjà convenues pour les lots commencés, encore à discuter pour les autres.
      const n=at(site,row[0]), created=row[6]+'T09:00:00Z', agreed=data.lots[index].percent>0, id=key(n+40), versionKey=key(n+41);
      const version={id:versionKey,version_no:1,content_hash:'Version de démonstration',proposed_role:'contractor',created_at:created,
        terms:{planned_start_date:row[6],duration_days:Math.ceil((Date.parse(row[7])-Date.parse(row[6]))/DAY),payment_mode:'milestone',
          execution_terms:'Accès au chantier de 7 h 30 à 17 h. Protection et nettoyage en fin de journée.'}};
      return ok({agreement:agreed?{id,award_id:awardId,project_id:projectIdOf(site),status:'agreed',current_version_id:versionKey,agreed_at:created}:null,
        reference:{award_id:awardId,project_id:projectIdOf(site),currency:'TND',total_millimes:items[0].agreed_millimes,items},
        current_version:agreed?version:null,versions:agreed?[version]:[],
        acceptances:agreed?['client','contractor'].map(party_role=>({version_id:versionKey,party_role,accepted_at:created})):[],
        events:agreed?[{id:key(n+42),version_id:versionKey,actor_role:'contractor',event_type:'proposed',created_at:created},{id:key(n+43),version_id:versionKey,actor_role:'client',event_type:'agreed',created_at:created}]:[],
        permissions:{party_role:role,can_propose:false,can_accept:false,can_reject:false}});}
    default:return unavailable();
  }
}

export function start(){
  // Opaque sandbox documents have no storage. Keep preferences in memory only.
  for(const name of ['localStorage','sessionStorage']){
    const store=new Map<string,string>();
    Object.defineProperty(window,name,{value:{getItem:(k:string)=>store.get(k)??null,
      setItem:(k:string,v:string)=>store.set(k,String(v)),removeItem:(k:string)=>store.delete(k),
      clear:()=>store.clear(),key:(i:number)=>[...store.keys()][i]??null,get length(){return store.size;}}});
  }
  window.fetch=request;
  // Le cadre isolé interdit les fenêtres du navigateur : la confirmation est acquise, rien n'est envoyé hors de la démonstration.
  window.confirm=()=>true;
  const objectUrl=URL.createObjectURL.bind(URL);
  URL.createObjectURL=source=>(source instanceof Blob&&localImages.get(source))||objectUrl(source);
}
