import { key, ids, workLabels, ledger, chronology, exchanges } from './details';
import { dossier, proposal, scope } from './records';
import { SETTINGS_CATALOG, SETTINGS_CATALOG_VERSION } from '../../dao-backend/src/settings/catalog';
import { PostgrestClient } from '@supabase/postgrest-js';
import { scenario, gallery, title, envelope, artisan, illustrations } from '../app/demo/chantier';
import type { NativeExecutionPlanDTO } from '../../dao-backend/src/native-tracking/contract';

// This module is bundled only inside the opaque demo window. All IDs are synthetic.

const projectId=key(1), owner=key(2), worker=key(3), company=key(4), publication=key(5), invitation=key(6);
const root=document.getElementById('root')!;
const client=root.dataset.role==='client';
const role=client?'client':'contractor';
const user={id:client?owner:worker,email:role+'@example.invalid',user_metadata:{display_name:client?'Inès':'Yassine'}};
const session={user,access_token:'demo-local-only'};
const created_at='2026-04-15T10:00:00Z';

let scopeState=root.dataset.scope ?? 'pending';
const messages=[
  ...exchanges.map(([date,who,body],i)=>({id:key(6000+i),created_at:'2026-'+date+'T'+(10+i%6)+':00:00Z',author_id:who==='client'?owner:worker,body})),
  {id:key(93),created_at:'2026-12-20T08:30:00Z',author_id:owner,body:'Les carreaux de la terrasse sont livrés. Pouvez-vous vérifier le calepinage ?'},
  {id:key(94),created_at:'2026-12-21T11:00:00Z',author_id:worker,body:'Plan de pose vérifié. Je propose aussi les plinthes du couloir dans les modifications de périmètre.'},
];
let progress=Number(root.dataset.progress);
type Row=Record<string,unknown>;
const events:Row[]=[];
const draft:Row={publication_id:invitation,id:key(50),bid_id:key(51),version_no:1,validity:'current',created_at:new Date().toISOString()};
let item:Row|undefined;
const documents = gallery.map(({id,lot,date},i)=>({
  id:key(70+i),path:illustrations[id],slug:id,lot,project_id:projectId,owner_id:owner,original_name:id+'.webp',mime_type:'image/webp',
  size_bytes:64500,status:'available',share_scope:'project',created_at:date,
})).filter(d=>client || d.lot==='sol');

function snapshot(){
  const {data,delays,budget,rows}=scenario(client,progress,'');
  data.project_id=projectId;
  data.decisions_pending=Number(client && scopeState==='pending');
  delays.projectId=projectId;
  budget.projectId=projectId;
  for(const p of data.latest_proofs) {
    p.document_id=documents.find(d=>d.slug===p.document_id)!.id;
    p.award_item_id=key(ids(p.award_item_id)+1);
  }
  for(const d of delays.items) d.awardItemId=key(ids(d.awardItemId)+1);
  for(const l of data.lots) {
    const n=ids(l.request_id);
    l.request_id=key(n);
    l.award_item_id=key(n+1);
  }
  for(const l of budget.lots){
    const n=ids(l.requestId);
    l.requestId=key(n);
    if(l.awarded)l.awarded.awardItemId=key(n+1);
  }
  const payments=ledger(data,client).lots;
  budget.lots.forEach((lot,i)=>{lot.payments=payments[i].summary;});
  budget.payments={lots:payments.length,completeLots:payments.length,confirmedMillimes:String(budget.paidMillimes),
    advanceMillimes:String(payments.reduce((sum,l)=>sum+Number(l.summary.advanceMillimes),0)),
    pendingMillimes:'0',pendingCount:0,disputedMillimes:'0',disputedCount:0,
    maxBalanceMillimes:String(budget.balanceMillimes),cancelledAwardsMillimes:'0'};
  return {data,delays,budget,rows};
}

function tables():Record<string,Row[]> {
  const {rows,data}=snapshot();
  const project={id:projectId,project_type:'construction',surface_m2:180,client_id:owner,initiator_id:owner,
    project_origin:'client',project_stage:'in_progress',indicative_budget_millimes:envelope,status:'published',created_at};
  const pub={id:publication,project_id:projectId,project_type:'construction',status:'published',published_at:created_at,
    surface_m2:180,visibility:'public',safe_title:title,safe_description:'Villa R+1 à Sousse, terrain de 206 m². Finitions intérieures et terrasse.',governorate_id:key(9)};
  const offers=data.lots.map((l,i)=>({n:ids(rows[i][0]),l}));
  const tender={...pub,id:invitation,project_id:key(8),safe_title:'Terrasse · Villa Jasmin',safe_description:'Pose seule sur 40 m² de terrasse, carreaux fournis par le client.',submission_deadline:new Date(Date.now()+14*86400000).toISOString()};
  return {
    user_roles:[{user_id:user.id,role}], profiles:[{user_id:user.id,id:user.id,last_workspace:role,display_name:user.user_metadata.display_name}],
    contractor_profiles:client?[]:[{id:company,user_id:worker,business_name:artisan,public_trade_name:artisan,verification_status:'verified',governorate_id:key(9)}],
    projects:client?[project]:[],
    project_versions:client?[{id:key(10),project_id:projectId,title,project_type:project.project_type,description:pub.safe_description,version_no:1,status:'approved',governorate_id:key(9),created_at}]:[],
    governorates:[{id:key(9),name_fr:'Sousse',active:true}],
    project_requests:offers.map(({n})=>({id:key(n),project_id:projectId,created_at,status:'awarded'})),
    project_request_versions:offers.map(({n,l},i)=>({id:key(n+2),request_id:key(n),project_id:projectId,title:l.title,scope:rows[i][8],version_no:1,trade_id:key(n+3),budget_millimes:l.agreed_millimes,created_at})),
    trades:offers.map(({n,l})=>({id:key(n+3),name_fr:l.title,active:true})),
    awards:offers.map(({n})=>({id:key(n+4),project_id:projectId,status:'confirmed',created_at})),
    award_items:offers.map(({n,l})=>({id:l.award_item_id,request_id:l.request_id,project_id:projectId,award_id:key(n+4),
      bid_item_id:key(n+5),agreed_millimes:l.agreed_millimes,contractor_id:n===700?company:key(n+6),active:true})),
    publications:client?[pub]:[pub,tender],
    publication_requests:[...offers.map(({n,l},i)=>({id:key(n+7),publication_id:publication,trade_id:key(n+3),safe_title:l.title,safe_scope:rows[i][8],request_version_id:key(n+2)})),
      {id:key(55),publication_id:invitation,trade_id:key(703),safe_title:'Pose de carrelage antidérapant',safe_scope:tender.safe_description,request_version_id:key(56)}],
    bids:[...offers.map(({n})=>({id:key(n+8),project_id:projectId,publication_id:publication,contractor_id:n===700?company:key(n+6)})),...(draft.status?[{id:key(51),project_id:key(8),publication_id:invitation,contractor_id:company}]:[])],
    bid_versions:[...offers.map(({n})=>({id:key(n+9),bid_id:key(n+8),status:'submitted',validity:'current',version_no:1,created_at,submitted_at:created_at})),...(draft.status?[draft]:[])],
    bid_items:[...offers.map(({n,l},i)=>({id:key(n+5),bid_version_id:key(n+9),request_id:l.request_id,request_version_id:key(n+2),price_millimes:l.agreed_millimes,duration_days:Math.ceil((Date.parse(rows[i][7])-Date.parse(rows[i][6]))/86400000),inclusions:rows[i][8]})),...(item?[item]:[])],
    documents,
  };
}

function rpc(name:string,args:Row):unknown {
  const {data,delays}=snapshot();
  switch(name){
    case 'my_effective_settings':return {workspace:role,catalog_version:SETTINGS_CATALOG_VERSION,version:1,project_id:args.p_project_id,
      settings:Object.fromEntries(SETTINGS_CATALOG.filter(s=>s.workspaces.includes(role)).map(s=>[s.key,{value:s.default,state:s.default===false?'unavailable':'available',source:'default'}]))};
    case 'project_today_v1':return data;
    case 'schedule_delays_v1':return delays;
    case 'engineering_followup_v1':return {version:name,projectId,viewerRole:role,mandates:[],studies:[],missions:[],inspections:[]};
    case 'direct_offers_v1':return {viewer_role:role,eligible_lots:[],offers:[]};
    case 'project_decisions_v1':return {projectId,viewerRole:role,total:data.decisions_pending,mineCount:data.decisions_pending,
      byKind:{scope_change:{total:data.decisions_pending,mine:data.decisions_pending}},truncated:false,items:data.decisions_pending?[proposal]:[]};
    case 'publication_lot_availability':return tables().publication_requests.filter(r=>r.publication_id===args.p_publication_id).map(r=>({publication_request_id:r.id,accepts_offers:r.publication_id===invitation}));
    default:return [];
  }
}

function plan():NativeExecutionPlanDTO {
  const {data,rows}=snapshot();
  return {schemaVersion:1,projectId,generatedAt:new Date().toISOString(),viewer:{workspace:role},
    canReadTracking:true,canReadInspections:false,canReadWorkSituations:false,canComment:false,
    sourceRevisions:{plan:1,executionCursor:null},page:{limit:50,nextCursor:null},agreementsByAward:[],
    activities:{supported:true,items:[],truncated:false},dependencies:[],changeProposals:[],changeProposalsTruncated:false,forecast:null,
    lots:data.lots.map((l,i)=>{
      const [id,,,,,,start,end,scope]=rows[i], n=ids(id);
      return {requestId:l.request_id,requestVersionId:key(n+2),title:l.title,scope,status:'awarded',
        award:{awardId:key(n+4),awardItemId:l.award_item_id,contractorId:n===700?company:key(n+6),contractorName:l.contractor_name},
        permissions:{canRead:true,canPrepareChange:false,canDeclareProgress:!client,canReviewProgress:client,canAcceptEngagingChange:false,canEditActivities:false},
        dates:{proposed:null,agreed:null,plan:{start,end,state:'planned',revision:1,source:'dao_lot_plan'},observed:null},
        progress:l.progress_at?{eventId:key(n+11),percent:l.percent,status:l.status,at:l.progress_at,observation:null}:null,
        quantities:id==='sol'?[{quoteLineId:null,unit:'m²',executedMilli:String(progress*1500),referenceMilli:'150000'}]:[],
        officialSubLots:[],executionSubLots:[],milestones:[{key:'finish-'+id,eventId:key(n+17),
          title:workLabels(id)[2],targetDate:end,status:l.percent===100?'completed':'planned',at:l.percent===100?(l.progress_at??end):created_at}],dependencies:[],modalities:null};
    })};
}

function journal(){
  const {data}=snapshot();
  return {project_id:projectId,can_observe:client,next_cursor:null,
    lots:data.lots.map(l=>({...l,can_write:!client,sub_lots:[],quantities:[],latest_progress:{status:l.status,percent:l.percent}})),
    events:[...events,...chronology(client),...data.lots.filter(l=>l.progress_at).map((l,i)=>({id:key(2100+i),award_item_id:l.award_item_id,
      actor_id:l.award_item_id===key(701)?worker:key(Number(l.request_id.slice(-12))+12),kind:'progress',created_at:l.progress_at,status:l.status,percent:l.award_item_id===key(701)?60:l.percent,
      note:l.award_item_id===key(701)?'90 m² posés sur 150 m²':l.title,observations:[],evidence:data.latest_proofs.filter(p=>p.award_item_id===l.award_item_id)}))].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)))};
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
  if(url.pathname.includes('/rpc/')) return reply(rpc(table,bodyOf(init)));
  if(!['GET','HEAD'].includes(init?.method??'GET'))return unavailable();
  let rows=tables()[table]??[];
  for(const [field,filter] of url.searchParams){
    if(['select','order','limit','offset','or'].includes(field))continue;
    const [op,...rest]=filter.split('.');
    const value=rest.join('.');
    if(op==='eq')rows=rows.filter(r=>String(r[field])===value);
    if(op==='neq')rows=rows.filter(r=>String(r[field])!==value);
    if(op==='in')rows=rows.filter(r=>value.slice(1,-1).split(',').includes(String(r[field])));
  }
  rows=rows.slice(0,Number(url.searchParams.get('limit')??rows.length));
  return reply(new Headers(init?.headers).get('accept')?.includes('object') ? rows[0]??null : rows);
}

const local=new PostgrestClient('https://demo.invalid/rest/v1',{fetch:rest});
const identity={...session};
const api={
  from:local.from.bind(local),rpc:local.rpc.bind(local),
  auth:{
    getUser:async()=>({data:{user},error:null}),getSession:async()=>({data:{session:identity},error:null}),
    signOut:async()=>{parent.postMessage('demo-exit','*');return {error:null};},
    onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),
  },
};
export const supabaseBrowser=()=>api;

function works(search:URLSearchParams){
  const {data,rows}=snapshot();
  const lots=data.lots.map((l,i)=>({requestId:l.request_id,requestVersionId:key(ids(rows[i][0])+2),requestVersion:1,
    title:l.title,tradeId:key(ids(rows[i][0])+3),status:'awarded',lockReason:'awarded',awarded:true,
    itemCount:3,toConfirmCount:0,customCount:3,measuredCount:0,validatedCount:0,withoutSubLotCount:3,subLots:[]}));
  const items=lots.flatMap((l,i)=>workLabels(rows[i][0]).map((label,j)=>({id:key(3000+ids(rows[i][0])+j),requestId:l.requestId,label,unitCode:rows[i][0]==='sol'&&j===1?'m2':'forfait',
    subLotId:null,workId:null,workCode:null,catalogPath:null,custom:true,confirmation:'selected',origin:'manual',
    ordinal:j+1,status:'active',revision:1,measurable:false,takeoffs:0,validatedTakeoffs:0,subLotCurrent:true})));
  return ok({projectId,canEdit:false,catalogVersion:null,lots,removedCount:0,totals:{items:items.length,toConfirm:0,custom:items.length,measured:0,validated:0},
    total:items.length,items:items.filter(i=>!search.get('request_id')||i.requestId===search.get('request_id')),nextCursor:null});
}

async function request(input:RequestInfo|URL,init?:RequestInit):Promise<Response> {
  const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,'https://demo.invalid');
  const path=url.pathname;
  const body=bodyOf(init);
  if((init?.method??'GET')!=='GET'){
    if(path==='/api/messages' && body.conversation_id===key(95)) {
      if(init?.method==='POST' && typeof body.body==='string')messages.push({id:crypto.randomUUID(),author_id:user.id,body:body.body,created_at:new Date().toISOString()});
      return ok(null);
    }
    if(client && path==='/api/projects/scope-changes' && body.changeId===proposal.id && scopeState==='pending' && ['accept','reject'].includes(body.action)){
      scopeState=body.action==='accept'?'accepted':'rejected';
      parent.postMessage({scope:scopeState},'*');
      return ok(scope(snapshot().data,client,scopeState));
    }
    if(path==='/api/documents/download'||path==='/api/documents/project/download'){
      const d=documents.find(d=>d.id===body.document_id);
      return d?ok(d.path):unavailable();
    }
    if(!client && path==='/api/projects/execution' && body.award_item_id===key(701)){
      if(body.kind==='progress'){
        const n=Number(body.percent);
        if(!Number.isInteger(n)||n<0||n>100)return unavailable();
        progress=n;
        parent.postMessage({progress},'*');
      }
      events.unshift({...body,id:crypto.randomUUID(),created_at:new Date().toISOString(),actor_id:worker,evidence:[],observations:[]});
      return ok(events[0]);
    }
    if(!client && path.startsWith('/api/bids')){
      if(path==='/api/bids' && body.publication_id===invitation) draft.status='draft';
      if(draft.status!=='draft')return unavailable();
      if(path==='/api/bids/items'){
        item={...body,id:key(57),bid_version_id:draft.id,request_version_id:key(56)};
        return ok(item);
      }
      if(path==='/api/bids/quote/metadata')Object.assign(draft,{quote_valid_until:body.valid_until,quote_terms:body.terms,material_references:body.material_references});
      if(path==='/api/bids/submit' && item)Object.assign(draft,{status:'submitted',submitted_at:new Date().toISOString()});
      return ok(draft);
    }
    return unavailable();
  }
  switch(path){
    case '/api/projects/execution':return ok(journal());
    case '/api/projects/native-execution':return ok(plan());
    case '/api/projects/payments':return ok(ledger(snapshot().data,client));
    case '/api/projects/budget':return client?ok(snapshot().budget):unavailable();
    case '/api/projects/work-items':return works(url.searchParams);
    case '/api/projects/team':return ok({members:[{id:key(90),user_id:owner,participation_role:'client',status:'active',display_name:'Inès'}],
      invitations:[],events:[],is_client:client,can_prepare:false,can_view_private_details:client});
    case '/api/projects/scope-changes':return ok(scope(snapshot().data,client,scopeState));
    case '/api/documents/dossier':return ok(dossier(projectId,client,snapshot().data,documents));
    case '/api/messages/conversations':return ok([{id:key(95),project_title:title,participant_name:client?artisan:'Inès',unread_count:0,
      last_message:messages.at(-1)?.body,last_message_at:messages.at(-1)?.created_at}]);
    case '/api/messages':return ok(messages);
    case '/api/notifications':return ok({rows:[],next_cursor:null,workspace:role,unread_count:0});
    case '/api/contracts/agreements':{
      const award=url.searchParams.get('award_id');
      const {data,rows}=snapshot();
      const items=data.lots.flatMap((l,i)=>key(ids(rows[i][0])+4)===award?[{award_item_id:l.award_item_id,request_id:l.request_id,
        agreed_millimes:l.agreed_millimes,title:l.title,scope:rows[i][8],sub_lots:[]}]:[]);
      return ok({agreement:null,reference:{award_id:award,project_id:projectId,currency:'TND',total_millimes:items[0]?.agreed_millimes??0,items},current_version:null,versions:[],acceptances:[],events:[],permissions:{party_role:role,can_propose:false,can_accept:false,can_reject:false}});}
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
}
