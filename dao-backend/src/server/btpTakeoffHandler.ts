import { DomainError } from '../lib/errors.js';
import { BtpTakeoffService } from '../services/BtpTakeoffService.js';

const headers={'Cache-Control':'private, no-store','Vary':'Authorization'};
const fail=(status:number,code:string,error:string,extra:Record<string,string>={})=>Response.json({error,code},{status,headers:{...headers,...extra}});

export function createBtpTakeoffHandler(service:BtpTakeoffService,resolveActor:(authorization:string|null)=>Promise<{id:string}|null>) {
  return async(request:Request)=>{
    if(!await resolveActor(request.headers.get('authorization'))) return fail(401,'UNAUTHENTICATED','Authentification requise.');
    try {
      if(request.method==='GET') {
        const query=new URL(request.url).searchParams;
        if(query.has('plan_project_id')||query.has('plan_workspace_id')) {
          if([...query.keys()].some(k=>!['plan_project_id','plan_workspace_id','revision'].includes(k))
            || [...query.keys()].some(k=>query.getAll(k).length!==1)
            || query.has('plan_project_id')===query.has('plan_workspace_id')
            || (query.has('revision')&&!query.has('plan_workspace_id')))
            return fail(400,'BAD_REQUEST','Paramètres de plan invalides.');
          const rev=query.get('revision');
          if(rev!==null&&!/^[1-9][0-9]{0,8}$/.test(rev)) return fail(400,'BAD_REQUEST','Révision invalide.');
          const data=query.has('plan_project_id') ? await service.planList(query.get('plan_project_id'))
            : await service.planRead(query.get('plan_workspace_id'),rev===null?null:Number(rev));
          return Response.json({data},{headers});
        }
        if([...query.keys()].some(key=>!['project_id','takeoff_id'].includes(key))||query.getAll('project_id').length!==1||query.getAll('takeoff_id').length>1) {
          return fail(400,'BAD_REQUEST','Paramètres de métré invalides.');
        }
        return Response.json({data:await service.snapshot(query.get('project_id'),query.get('takeoff_id'))},{headers});
      }
      if(request.method!=='POST') return fail(405,'METHOD_NOT_ALLOWED','Méthode refusée.',{Allow:'GET, POST'});
      const raw=await request.text(); if(raw.length>1_100_000) return fail(413,'PAYLOAD_TOO_LARGE','Commande trop volumineuse.');
      let input:unknown; try{input=JSON.parse(raw);}catch{return fail(400,'BAD_REQUEST','Corps JSON invalide.');}
      if(!input||Array.isArray(input)||typeof input!=='object') return fail(400,'BAD_REQUEST','Commande de métré invalide.');
      return Response.json({data:await service.command(input as Record<string,unknown>)},{headers});
    } catch(error:any) {
      if(error?.hint==='execution_takeoff_requires_award') return fail(409,'NOT_AWARDED','Un métré d’exécution se saisit sur un lot attribué, depuis le suivi du chantier.');
      if(error?.hint==='takeoff_frozen_after_award') return fail(409,'FROZEN','Lot attribué : les métrés prévisionnels sont figés. Les quantités mesurées sur le chantier se saisissent dans les métrés d’exécution du suivi du chantier.');
      if(error?.hint==='quantity_requires_catalogue_work') return fail(409,'CUSTOM_WORK','La quantité directe s’applique aux ouvrages du référentiel ; un ouvrage personnalisé garde sa quantité dans la ligne d’ouvrage.');
      if(error?.hint==='quantity_unit_mismatch') return fail(400,'UNIT_MISMATCH','L’unité saisie ne correspond pas à l’unité de l’ouvrage.');
      if(error?.hint==='work_item_model_unavailable') return fail(409,'MODEL_UNAVAILABLE','Modèle historique indisponible : cet ouvrage garde la version du référentiel choisie à l’origine et ne peut pas être calculé avec un modèle d’une autre version.');
      if(error instanceof DomainError||['22023','22P02','23503','23514'].includes(error?.code)) return fail(400,'BAD_REQUEST',error?.message??'Commande de métré invalide.');
      if(error?.code==='42501') return fail(403,'FORBIDDEN','Action non autorisée.');
      if(error?.code==='40001'||error?.code==='23505') return fail(409,'CONFLICT','Le métré a changé. Rechargez-le.');
      if(error?.code==='P0002') return fail(404,'NOT_FOUND','Métré ou modèle introuvable.');
      return fail(503,'UNAVAILABLE','Moteur de métrés temporairement indisponible.');
    }
  };
}
