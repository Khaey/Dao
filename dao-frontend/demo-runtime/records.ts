import type { Site, StageRow } from '../app/demo/chantier';
import { key, ids, workLabels } from './details';
import { at } from './sites';
import type { Dossier } from '../components/documents/dossier-model';
import type { ProjectToday } from '../../dao-backend/src/project-journey/today';

export function dossier(site:Site,client:boolean,data:ProjectToday, documents:Array<{id:string;slug:string;created_at:string;original_name:string;size_bytes:number;mime_type:string;owner_id:string}>):Dossier {
  const lots=data.lots.map(l=>({id:l.request_id,title:l.title,status:'awarded'}));
  return {projectId:data.project_id,requestId:null,actor:{isClient:client,isManager:false,isMember:client,heldRequestIds:client?[]:lots.map(l=>l.id),canControlFiles:false,canReview:false},lots,
    families:documents.map(d=>{
      const photo=site.gallery.find(p=>p.id===d.slug)!;
      const lot=lots.find(l=>l.id===key(at(site,photo.lot)))!;
      const time=data.latest_proofs.find(p=>p.document_id===d.id)?.created_at??d.created_at;
      return {id:d.id,title:photo.name,
        category:d.slug==='plans'?'plan':'photo',visibility:'lots',createdAt:time,updatedAt:time,version:1,
        createdBy:d.owner_id,createdByName:site.client,isMine:client,canAddRevision:false,currentRevisionId:d.id,currentRevisionNo:1,
        lots:[{requestId:lot.id,title:lot.title}],events:[],revisions:[{id:d.id,revisionNo:1,note:'Illustration du dossier fictif',createdAt:time,
          createdBy:d.owner_id,createdByName:site.client,isCurrent:true,reviewStatus:'reviewed',correctionRequested:false,fileStatus:'approved',
          document:{id:d.id,originalName:d.original_name,mimeType:d.mime_type,sizeBytes:d.size_bytes,status:'approved'}}]};
    })};
}

export const proposal={
  id:'00000000-0000-4000-8000-000000000092',kind:'scope_change',title:'Modification de périmètre',since:'2026-12-21T11:00:00Z',
  detail:'Ajouter les plinthes assorties dans le couloir',target:'scope',mine:true,
};

export function scope(site:Site,rows:readonly StageRow[],data:ProjectToday,client:boolean,state:string) {
  const pending=state==='pending';
  return {projectId:data.project_id,catalogVersion:null,lots:data.lots.map((l,index)=>{
    const floor=l.request_id===key(ids('sol'));
    const accepted=floor && state==='accepted';
    const side=client?'client':'contractor';
    const work={workCode:null,workId:null,unitCode:'ml',subLotId:null,custom:true,catalogVersionCode:null,label:'Plinthes du couloir · 14 mètres linéaires'};
    const base=workLabels(rows[index][0]).map((label,i)=>({...work,label,unitCode:floor&&i===1?'m²':'forfait'}));
    const versionNo=accepted?2:1;
    return {awardItemId:l.award_item_id,requestId:l.request_id,title:l.title,contractorName:l.contractor_name,viewerRole:side,canPropose:false,subLots:[],
      currentVersion:{versionNo,works:[...base,...(accepted?[work]:[])]},
      versions:[{versionNo:1,createdAt:site.createdAt.slice(0,10),scopeChangeId:null,worksCount:base.length},...(accepted?[{versionNo:2,createdAt:'2026-12-22',scopeChangeId:proposal.id,worksCount:base.length+1}]:[])],
      changes:floor?[{id:proposal.id,state,proposerRole:'contractor',proposedAt:proposal.since,reason:proposal.detail,items:[work],
        baseVersionNo:1,resultVersionNo:accepted?2:null,decidedRole:pending?null:'client',decidedAt:pending?null:'2026-12-22',
        decisionReason:null,canDecide:client&&pending,canWithdraw:false}]:[]};
  })};
}
