import { createBackofficeHandler, authAdministration } from './backofficeHandler.js';
import { createClient } from '@supabase/supabase-js';
import { ProjectService, PublicationService, BidService, AwardService, DocumentService, ProfileService, AIService, MessageService, ContractReadService, ContractConfigurationService, PrecontractAgreementService, SiteExecutionService, SiteTechnicalQualityService, QuotePdfService } from '../services/index.js';
import { createDaoApi } from './nextHandlers.js';
import { InvitationAuthorization } from '../services/InvitationAuthorization.js';
import { ProjectInvitationEmailService, invitationSecretColumns } from '../services/ProjectInvitationEmailService.js';
import { emailConfiguration, ResendEmailTransport, sendMissionInvitationEmail, sendSupplyInvitationEmail, sendProjectReportEmail } from '../services/ResendEmailTransport.js';
import { createInvitationEmailHandler } from './invitationEmailHandler.js';
import { createProfessionalHandler, createWebProfessionalsHandler } from './professionalHandler.js';
import { NotificationService } from '../services/NotificationService.js';
import { createNotificationHandler } from './notificationHandler.js';
import { createOcePlanningHandler } from './ocePlanningHandler.js';
import { createOceGateway } from '../oce/gatewayClient.js';
import { createOceLotPlanHandler } from './oceLotPlanHandler.js';
import { LotPlanSynchronizer } from '../oce/lotPlanSync.js';
import { ProjectPlanSynchronizer } from '../oce/projectPlanSync.js';
import { createOceProjectPlanHandler } from './oceProjectPlanHandler.js';
import { OceOrchestrator } from '../oce/orchestrator.js';
import { SupabaseOceSyncStore } from '../oce/oceSyncStore.js';
import { SupportService } from '../services/SupportService.js';
import { createSupportHandler } from './supportHandler.js';
import { RfiService } from '../services/RfiService.js';
import { createRfiHandler } from './rfiHandler.js';
import { RfiDocumentService } from '../services/RfiDocumentService.js';
import { createNativeExecutionPlanHandler } from './nativeExecutionPlanHandler.js';
import { createNativeExecutionScopeHandler } from './nativeExecutionScopeHandler.js';
import { createNativeWorkSituationHandler, createNativeWorkSituationEventsHandler } from './nativeWorkSituationHandler.js';
import { SiteWorkSituationService } from '../services/SiteWorkSituationService.js';
import { SiteQuantityEvidenceService } from '../services/SiteQuantityEvidenceService.js';
import { createSiteQuantityEvidenceHandler } from './siteQuantityEvidenceHandler.js';
import { SiteProofsService } from '../services/SiteProofsService.js';
import { createSiteProofsHandler } from './siteProofsHandler.js';
import { createDocumentDossierHandler } from './documentDossierHandler.js';
import { DocumentDossierService } from '../services/DocumentDossierService.js';
import { createNativeExecutionActivityHandler } from './nativeExecutionActivityHandler.js';
import { createNativeExecutionDependencyHandler } from './nativeExecutionDependencyHandler.js';
import { createClientOfficialSubLotHandler } from './clientOfficialSubLotHandler.js';
import { createNativeLotDatesHandler } from './nativeLotDatesHandler.js';
import { createProjectAssistantHandler } from './projectAssistantHandler.js';
import { ProjectAssistantService } from '../assistant/service.js';
import { DaoReferentialProvider } from '../assistant/referential/daoReferential.js';
import { AnthropicAssistantAi, type AiRuntime } from '../assistant/ai.js';
import { BtpReferenceService } from '../services/BtpReferenceService.js';
import { createBtpReferenceHandler } from './btpReferenceHandler.js';
import { BtpEstimateService } from '../services/BtpEstimateService.js';
import { createBtpEstimateHandler, createBtpPriceHandler } from './btpEstimateHandler.js';
import { BtpTakeoffService } from '../services/BtpTakeoffService.js';
import { createBtpTakeoffHandler } from './btpTakeoffHandler.js';
import { createProjectWorkItemsHandler } from './projectWorkItemsHandler.js';
import { createProjectLocationsHandler } from './projectLocationsHandler.js';
import { createLotScopeChangesHandler } from './lotScopeChangesHandler.js';
import { createLotPaymentsHandler } from './lotPaymentsHandler.js';
import { createWorkContractsHandler } from './workContractsHandler.js';
import { createLotReceptionsHandler } from './lotReceptionsHandler.js';
import { createMaterialChoicesHandler } from './materialChoicesHandler.js';
import { createSubscriptionsHandler } from './subscriptionsHandler.js';
import { createCommissionHandler } from './commissionHandler.js';
import { createTechnicalControlsHandler } from './technicalControlsHandler.js';
import { createSupplyInvitationsHandler } from './supplyInvitationsHandler.js';
import { createSupplyPhotosHandler } from './supplyPhotosHandler.js';
import { createPhoneAlertsHandler, createSitePhotosHandler } from './sitePhotosHandler.js';
import { createScheduleDelaysHandler } from './scheduleDelaysHandler.js';
import { createProjectBudgetHandler } from './projectBudgetHandler.js';
import { createProjectReportPublicHandler, createProjectReportShareHandler } from './projectReportShareHandler.js';
import { createOceStatusHandler } from './oceStatusHandler.js';
import { DropboxSignTestTransport } from '../integrations/providers/dropboxSignTestTransport.js';
import { createHash } from 'node:crypto';
import { SimulatorService, ResendSimulatorMailer, claimSimulation } from '../simulator/service.js';
import { createSimulatorAdminHandler, createSimulatorClaimHandler, createSimulatorPublicHandler, sharedCatalog } from './simulatorHandler.js';
import { createVisitCounter } from '../services/SiteVisits.js';
import { createSiteVisitsAdminHandler, createVisitHandler } from './siteVisitsHandler.js';

function env(name: string) { const value = process.env[name]; if (!value) throw new Error(`Missing environment variable: ${name}`); return value; }

function requestScope(request: Request) {
  const url = env('NEXT_PUBLIC_SUPABASE_URL');
  const key = env('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
  const authorization = request.headers.get('authorization');
  const db = createClient(url, key, { global: { headers: authorization ? { Authorization: authorization } : {} }, auth: { persistSession: false, autoRefreshToken: false } });
  const resolveActor = async (header: string | null) => {
    if (!header?.startsWith('Bearer ')) return null;
    const token = header.slice(7);
    const authClient = createClient(url, key, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await authClient.auth.getUser();
    if (error || !data.user) return null;
    return { id: data.user.id };
  };
  return { url, db, resolveActor };
}

export function createNotificationApi(request: Request) {
  const { db, resolveActor } = requestScope(request);
  return createNotificationHandler(new NotificationService(db), resolveActor);
}

export function createSupportApi(request: Request) {
  const { db, resolveActor } = requestScope(request);
  return createSupportHandler(new SupportService(db), resolveActor);
}

/** Published, read-only BTP catalogue. JWT remains required even though every row is non-user data. */
export function createBtpReferenceApi(request:Request) {
  const {db,resolveActor}=requestScope(request);
  return createBtpReferenceHandler(new BtpReferenceService(db),resolveActor);
}

/** Sourced BTP prices (#551). Every rule is enforced in the database under the caller's JWT. */
export function createBtpPriceApi(request:Request) {
  const {db,resolveActor}=requestScope(request);
  return createBtpPriceHandler(new BtpEstimateService(db),resolveActor);
}

/** Deterministic, non-contractual project estimates (#551). Never writes quotes, offers, contracts or payments. */
export function createBtpEstimateApi(request:Request) {
  const {db,resolveActor}=requestScope(request);
  return createBtpEstimateHandler(new BtpEstimateService(db),resolveActor);
}

/** Deterministic forecast takeoffs. This never writes execution quantities, quotes, prices or OCE planning. */
export function createBtpTakeoffApi(request:Request) {
  const {db,resolveActor}=requestScope(request);
  return createBtpTakeoffHandler(new BtpTakeoffService(db),resolveActor);
}

/** #577: project work items (occurrences Lot → optional sub-lot → work). JWT-scoped RPCs only. */
export function createProjectWorkItemsApi(request:Request) {
  const {db,resolveActor}=requestScope(request);
  return createProjectWorkItemsHandler(db as any,resolveActor);
}

/** #619 S1: optional location axis of a project (tree of locations). JWT-scoped RPCs only. */
export function createProjectLocationsApi(request:Request) {
  const {db,resolveActor}=requestScope(request);
  return createProjectLocationsHandler(db as any,resolveActor);
}

/** #587: validated scope changes of an awarded lot (no price, no contract effect). JWT-scoped RPCs only. */
export function createLotScopeChangesApi(request:Request) {
  const {db,resolveActor}=requestScope(request);
  return createLotScopeChangesHandler(db as any,resolveActor);
}
export function createLotPaymentsApi(request:Request) {
  const {db,resolveActor}=requestScope(request);
  return createLotPaymentsHandler(db as any,resolveActor,privatePhotoUrls);
}

/** Temporary addresses of photos already chosen by the database for this caller. */
async function privatePhotoUrls(ids:string[]):Promise<Record<string,string>> {
  const admin=createClient(env('NEXT_PUBLIC_SUPABASE_URL'),env('DAO_SUPABASE_SECRET_KEY'),{auth:{persistSession:false,autoRefreshToken:false}}) as any;
  const {data:rows}=await admin.from('documents').select('id,object_path').in('id',ids);if(!rows?.length)return {};
  const {data:links}=await admin.storage.from('dao-private').createSignedUrls(rows.map((row:any)=>row.object_path),3600);
  return Object.fromEntries((links??[]).flatMap((link:any)=>link.signedUrl?[[rows.find((row:any)=>row.object_path===link.path)?.id,link.signedUrl]]:[]));
}

/** Private uploads of a document whose path was returned by the database; the browser never chooses a path. */
const privateUploads=(service:()=>any)=>({
  signUpload:async (path:string):Promise<string>=>{const {data,error}=await service().storage.from('dao-private').createSignedUploadUrl(path);if(error)throw error;return data.token;},
  readUpload:async (path:string):Promise<Uint8Array|null>=>{const {data,error}=await service().storage.from('dao-private').download(path);return error||!data?null:new Uint8Array(await data.arrayBuffer());},
});

/** #900: optional Client–Artisan contract, signed on paper or tried online. The provider key never leaves the server. */
export function createWorkContractsApi(request:Request) {
  const {db,resolveActor}=requestScope(request);
  const service=()=>createClient(env('NEXT_PUBLIC_SUPABASE_URL'),env('DAO_SUPABASE_SECRET_KEY'),{auth:{persistSession:false,autoRefreshToken:false}}) as any;
  return createWorkContractsHandler({db:db as any,service,resolveActor,...privateUploads(service),transport:apiKey=>new DropboxSignTestTransport({apiKey,fetcher:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(20_000)})})});
}

/** #911: reception report per awarded lot, agreed warranties and project closure. No legal or financial effect. */
export function createLotReceptionsApi(request:Request) {
  const {db,resolveActor}=requestScope(request);
  const service=()=>createClient(env('NEXT_PUBLIC_SUPABASE_URL'),env('DAO_SUPABASE_SECRET_KEY'),{auth:{persistSession:false,autoRefreshToken:false}}) as any;
  return createLotReceptionsHandler({db:db as any,service,resolveActor,...privateUploads(service)});
}

/** Abonnement de la personne connectée, et suivi réservé à l'Admin : la base revérifie le rôle. */
export function createSubscriptionsApi(request:Request,scope:'mine'|'admin') {
  const {db,resolveActor}=requestScope(request);
  return createSubscriptionsHandler(db as any,resolveActor,scope);
}
/** Commission d'un chantier : Client propriétaire et Admin seulement, vérifiés par la base. */
export function createCommissionApi(request:Request) {
  const {db,resolveActor}=requestScope(request);
  return createCommissionHandler(db as any,resolveActor);
}
/** #936 : choix des matériaux. La base décide des droits sous le JWT de l'appelant ; le stockage ne sert que les photos qu'elle a rendues. */
export function createMaterialChoicesApi(request:Request) {
  const {db,resolveActor}=requestScope(request);
  const service=()=>createClient(env('NEXT_PUBLIC_SUPABASE_URL'),env('DAO_SUPABASE_SECRET_KEY'),{auth:{persistSession:false,autoRefreshToken:false}}) as any;
  const files=()=>service().storage.from('dao-private');
  return createMaterialChoicesHandler({db:db as any,service,resolveActor,
    signUpload:async path=>{const {data,error}=await files().createSignedUploadUrl(path,{upsert:true});if(error)throw error;return data.token;},
    readUpload:async path=>{const {data,error}=await files().download(path);return error||!data?null:new Uint8Array(await data.arrayBuffer());},
    photoUrls:async ids=>{
      const {data:rows}=await service().from('documents').select('id,object_path').in('id',ids);if(!rows?.length)return {};
      const {data:links}=await files().createSignedUrls(rows.map((row:any)=>row.object_path),3600);
      const byPath=new Map((links??[]).map((link:any)=>[link.path,link.signedUrl]));
      return Object.fromEntries(rows.flatMap((row:any)=>byPath.get(row.object_path)?[[row.id,byPath.get(row.object_path)]]:[]));
    }});
}

/** #926 : photos du carnet de chantier et alertes sur le téléphone. La base décide des droits sous le JWT de l'appelant. */
/** Photos envoyées depuis un chantier : contrôlées par le serveur avant tout partage. */
const uploadedPhotos=()=>{
  const service=()=>createClient(env('NEXT_PUBLIC_SUPABASE_URL'),env('DAO_SUPABASE_SECRET_KEY'),{auth:{persistSession:false,autoRefreshToken:false}}) as any;
  return {service,readUpload:async(path:string)=>{const {data,error}=await service().storage.from('dao-private').download(path);return error||!data?null:new Uint8Array(await data.arrayBuffer());}};
};
/** #1014: technical controls by the Client's architect. The JWT-scoped RPCs decide who controls, corrects or lifts. */
export function createTechnicalControlsApi(request:Request) {
  const {db,resolveActor}=requestScope(request);
  return createTechnicalControlsHandler({db:db as any,...uploadedPhotos(),resolveActor,photoUrls:privatePhotoUrls,sendInvitation:input=>sendMissionInvitationEmail(input,emailConfiguration())});
}
/** #1088: a buyer invites their usual supplier. The JWT-scoped RPC decides; only the e-mail is sent here. */
export function createSupplyInvitationsApi(request:Request) {
  const {db,resolveActor}=requestScope(request);
  return createSupplyInvitationsHandler({db:db as any,resolveActor,sendInvitation:input=>sendSupplyInvitationEmail(input,emailConfiguration())});
}
/** #1088: photos of rented equipment, private to the two parties of the order. */
export function createSupplyPhotosApi(request:Request) {
  const {db,resolveActor}=requestScope(request);
  const {service,readUpload}=uploadedPhotos();
  const files=()=>service().storage.from('dao-private');
  return createSupplyPhotosHandler({db:db as any,service,resolveActor,readUpload,
    signUpload:async path=>{const {data,error}=await files().createSignedUploadUrl(path,{upsert:true});if(error)throw error;return data.token;},
    signRead:async paths=>{const {data}=await files().createSignedUrls(paths,3600);return Object.fromEntries((data??[]).flatMap((link:any)=>link.signedUrl?[[link.path,link.signedUrl]]:[]));}});
}
export function createSitePhotosApi(request:Request) {
  const {db,resolveActor}=requestScope(request);
  const {service,readUpload}=uploadedPhotos();
  return createSitePhotosHandler({db:db as any,service,resolveActor,signUpload:async path=>{const {data,error}=await service().storage.from('dao-private').createSignedUploadUrl(path,{upsert:true});if(error)throw error;return data.token;},readUpload,photoUrls:privatePhotoUrls});
}
export function createPhoneAlertsApi(request:Request) {
  const {db,resolveActor}=requestScope(request);
  return createPhoneAlertsHandler({db:db as any,resolveActor,service:()=>createClient(env('NEXT_PUBLIC_SUPABASE_URL'),env('DAO_SUPABASE_SECRET_KEY'),{auth:{persistSession:false,autoRefreshToken:false}}) as any});
}

/** #619 C5: causes of rescheduled milestones and activities (informative only). JWT-scoped RPCs only. */
export function createScheduleDelaysApi(request:Request) {
  const {db,resolveActor}=requestScope(request);
  return createScheduleDelaysHandler(db as any,resolveActor);
}

/** #619 C6: read-only consolidated budget (planned, awarded, accepted net changes). JWT-scoped RPC only. */
export function createProjectBudgetApi(request:Request) {
  const {db,resolveActor}=requestScope(request);
  return createProjectBudgetHandler(db as any,resolveActor);
}

/** #619 C8: shareable weekly report link management (JWT) and public read by token (anon RPC only). */
export function createProjectReportShareApi(request:Request) {
  const {db,resolveActor}=requestScope(request);
  const mailer = { publicUrl: () => emailConfiguration().publicUrl, send: async (m: any) => { await sendProjectReportEmail(m, emailConfiguration()); } };
  return createProjectReportShareHandler(db as any,resolveActor,mailer);
}
export function createProjectReportPublicApi() {
  const publicDb = createClient(env('NEXT_PUBLIC_SUPABASE_URL'), env('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
  return createProjectReportPublicHandler(publicDb as any);
}

export function createRfiApi(request: Request) {
  const { url, db, resolveActor } = requestScope(request);
  const storage=createClient(url,env('DAO_SUPABASE_SECRET_KEY'),{auth:{persistSession:false,autoRefreshToken:false}}).storage;
  return createRfiHandler(new RfiService(db),new RfiDocumentService(db,storage), resolveActor);
}

export function createRequestApi(request: Request) {
  const { url, db, resolveActor } = requestScope(request);
  const secret = env('DAO_SUPABASE_SECRET_KEY');
  // db is JWT-scoped. storageAdmin is server-only and is used only after
  // authorization has succeeded through db/RLS.
  const storageAdmin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } }).storage;
  const services = {
    projects: new ProjectService(db), publications: new PublicationService(db), bids: new BidService(db),
    awards: new AwardService(db), documents: new DocumentService(db, storageAdmin),
    profiles: new ProfileService(db), ai: new AIService(db), messages: new MessageService(db),
    contracts: new ContractReadService(db), contractConfiguration: new ContractConfigurationService(db), precontractAgreements: new PrecontractAgreementService(db),
    siteExecution: new SiteExecutionService(db), siteTechnicalQuality: new SiteTechnicalQualityService(db), quotePdf: new QuotePdfService(db)
  };
  return createDaoApi(services, resolveActor);
}

export function createInvitationEmailApi(request: Request) {
  const { url, db, resolveActor } = requestScope(request);
  const service = new ProjectInvitationEmailService(
    new InvitationAuthorization(db),
    async id => {
      // Invoked only AFTER JWT authentication, RLS-visible metadata and the
      // shared invitation-management preflight. No privileged writes/RPCs.
      const admin = createClient(url, env('DAO_SUPABASE_SECRET_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
      const { data, error } = await admin.from('project_invitations').select(invitationSecretColumns).eq('id', id).maybeSingle();
      if (error) throw new Error('Invitation lookup failed');
      return data;
    },
    new ResendEmailTransport(),
    () => emailConfiguration(),
  );
  return createInvitationEmailHandler(service, resolveActor);
}

export function createBackofficeApi(request: Request) {
  const { url, db, resolveActor } = requestScope(request);
  return createBackofficeHandler(db, resolveActor, () => authAdministration(url, env('DAO_SUPABASE_SECRET_KEY')));
}

export function createProfessionalApi(request:Request) {
  const {url,db,resolveActor}=requestScope(request);
  return createProfessionalHandler(db,resolveActor,()=>createClient(url,env('DAO_SUPABASE_SECRET_KEY'),{auth:{persistSession:false,autoRefreshToken:false}}));
}

/** Fiches de professionnels lisibles sans compte : jamais la session du visiteur, même s'il en a une. */
export function createWebProfessionalsApi(clean:(bytes:Uint8Array,width:number)=>Promise<Uint8Array>) {
  const url=env('NEXT_PUBLIC_SUPABASE_URL'),options={auth:{persistSession:false,autoRefreshToken:false}};
  return createWebProfessionalsHandler(createClient(url,env('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'),options),()=>createClient(url,env('DAO_SUPABASE_SECRET_KEY'),options),clean);
}

/** OCE on/off for the interface (no auth needed: a single boolean, no data). */
export function createOceStatusApi() { return createOceStatusHandler(process.env); }

let oceGateway: ReturnType<typeof createOceGateway> | undefined;
/** Read-only OCE technical summary. The gateway client is disabled unless DAO_OCE_ENABLED=1 (no credential here). */
export function createOcePlanningApi(request: Request) {
  const { db, resolveActor } = requestScope(request);
  // One client per process so the circuit breaker keeps its state across requests.
  oceGateway ??= createOceGateway(process.env);
  return createOcePlanningHandler(db, resolveActor, oceGateway);
}

let lotPlanSynchronizer: LotPlanSynchronizer | undefined;
/** Server-side synchroniser: uses the service client ONLY for the closed sync tables and the ready-plan read, after the user-scoped RPC authorized the call. */
function oceSynchronizer() {
  if (lotPlanSynchronizer) return lotPlanSynchronizer;
  oceGateway ??= createOceGateway(process.env);
  const service = createClient(env('NEXT_PUBLIC_SUPABASE_URL'), env('DAO_SUPABASE_SECRET_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
  lotPlanSynchronizer = new LotPlanSynchronizer(
    async ref => { const { data, error } = await service.rpc('oce_lot_plan_for_sync', { p_project_id: ref.dao_project_id, p_request_id: ref.dao_lot_id }); if (error) throw new Error('oce_plan_read'); return data; },
    new OceOrchestrator(oceGateway, new SupabaseOceSyncStore(service)),
  );
  return lotPlanSynchronizer;
}

/**
 * Modifier / retirer / ajouter un lien (#325) : actif par défaut, car la passerelle déployée sait retirer (remove-dependency / remove-activity)
 * et, intégration éteinte, rien n'est à retirer d'OCE. Interrupteur de repli : DAO_OCE_REMOVAL=0 (un lien effectif redevient définitif).
 */
const removalEnabled = () => process.env.DAO_OCE_REMOVAL !== '0';

let projectPlanSynchronizer: ProjectPlanSynchronizer | undefined;
/** Global project plan (#325): one OCE graph for all lots, keyed by the project's planning context. Same service-client discipline as the lot synchroniser. */
function projectSynchronizer() {
  if (projectPlanSynchronizer) return projectPlanSynchronizer;
  oceGateway ??= createOceGateway(process.env);
  const service = createClient(env('NEXT_PUBLIC_SUPABASE_URL'), env('DAO_SUPABASE_SECRET_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
  projectPlanSynchronizer = new ProjectPlanSynchronizer(
    async projectId => { const { data, error } = await service.rpc('oce_project_plan_for_sync', { p_project_id: projectId }); if (error) throw new Error('oce_project_plan_read'); return data; },
    new OceOrchestrator(oceGateway, new SupabaseOceSyncStore(service), { removal: removalEnabled() }),
    async (projectId, revision, planning, errorCode) => {
      const { error } = await service.rpc('oce_record_project_plan_result', { p_project_id: projectId, p_revision: revision, p_duration: planning?.duration ?? null, p_critical: planning?.critical ?? [], p_error: errorCode });
      if (error) throw new Error('oce_project_plan_record');
    },
  );
  return projectPlanSynchronizer;
}

/** Lot planning input and synchronisation supervision. Saving a ready plan synchronises with OCE automatically (#301), then refreshes the project's global plan (#325). */
export function createOceLotPlanApi(request: Request) {
  const { db, resolveActor } = requestScope(request);
  return createOceLotPlanHandler(db, resolveActor, async ref => { const outcome = await oceSynchronizer().run(ref); await projectSynchronizer().run(ref.dao_project_id); return outcome; });
}

/** Global project planning screen API (#325). */
export function createOceProjectPlanApi(request: Request) {
  const { db, resolveActor } = requestScope(request);
  return createOceProjectPlanHandler(db, resolveActor, projectId => projectSynchronizer().run(projectId), undefined, { linkEditing: removalEnabled() });
}

/** Native tracking table read model (#411). This path is JWT-scoped and never invokes OCE. */
export function createNativeExecutionPlanApi(request: Request) {
  const { db, resolveActor } = requestScope(request);
  return createNativeExecutionPlanHandler(db, resolveActor);
}

/** Native post-award activity commands use the caller JWT and database authorization. */
export function createNativeExecutionActivityApi(request: Request) {
  const { db, resolveActor } = requestScope(request);
  return createNativeExecutionActivityHandler(db, resolveActor);
}

/** Native dependency commands use DAO planning RPCs and do not enqueue OCE work. */
export function createNativeExecutionDependencyApi(request: Request) {
  const { db, resolveActor } = requestScope(request);
  return createNativeExecutionDependencyHandler(db, resolveActor);
}

/** Official Client sub-lot revisions are limited by the database to pre-publication drafts. */
export function createClientOfficialSubLotApi(request: Request) {
  const { db, resolveActor } = requestScope(request);
  return createClientOfficialSubLotHandler(db, resolveActor);
}

/**
 * Assistant BTP : JWT-scoped (RLS + RPC SECURITY DEFINER contrôlant le propriétaire).
 * Référentiel : catalogue publié par DEV 5 (#541) via l'adaptateur du contrat v1.
 */
export function createProjectAssistantApi(request: Request) {
  const { db, resolveActor } = requestScope(request);
  return createProjectAssistantHandler(new ProjectAssistantService(db as any, new DaoReferentialProvider(db as any), assistantAi()), resolveActor);
}

/**
 * #620 — moteur choisi dans Settings (`assistant.ai_model`) et clé Anthropic du coffre (Intégrations & API).
 * Lecture serveur uniquement (service_role), à chaque analyse : un changement de réglage s'applique tout de suite.
 * Sans clé, sans variable serveur ou en cas d'erreur, l'assistant reste au moteur à règles.
 */
function assistantAi() {
  return new AnthropicAssistantAi(async (): Promise<AiRuntime> => {
    const service = createClient(env('NEXT_PUBLIC_SUPABASE_URL'), env('DAO_SUPABASE_SECRET_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await service.rpc('assistant_ai_runtime_v1');
    if (error || !data || typeof data.model !== 'string') throw new Error('assistant_ai_runtime_unavailable');
    return { model: data.model, apiKey: typeof data.api_key === 'string' && data.api_key ? data.api_key : null };
  });
}

/** Native planning dates use the existing DAO lot-plan table without invoking OCE. */
export function createNativeLotDatesApi(request: Request) {
  const { db, resolveActor } = requestScope(request);
  return createNativeLotDatesHandler(db, resolveActor);
}

/** Bilateral references from an agreement installment to an execution scope. */
export function createNativeExecutionScopeApi(request: Request) {
  const { db, resolveActor } = requestScope(request);
  return createNativeExecutionScopeHandler(db, resolveActor);
}

/** Native, quantity-only work situations; no OCE or financial side effects. */
export function createNativeWorkSituationApi(request: Request) {
  const { db, resolveActor } = requestScope(request);
  return createNativeWorkSituationHandler(new SiteWorkSituationService(db), resolveActor);
}

export function createNativeWorkSituationEventsApi(request: Request) {
  const { db, resolveActor } = requestScope(request);
  return createNativeWorkSituationEventsHandler(new SiteWorkSituationService(db), resolveActor);
}

/** #634: read/attest provenance between execution quantities and technical situations. */
export function createSiteQuantityEvidenceApi(request: Request) {
  const { db, resolveActor } = requestScope(request);
  return createSiteQuantityEvidenceHandler(new SiteQuantityEvidenceService(db), resolveActor);
}

/** #619 C4/S3 : galerie des preuves et niveaux de preuve (lecture seule). */
export function createSiteProofsApi(request: Request) {
  const { db, resolveActor } = requestScope(request);
  return createSiteProofsHandler(new SiteProofsService(db), resolveActor);
}

/** Document dossier V2 (#456): families, revisions, lot sharing and non-legal technical reviews. */
export function createDocumentDossierApi(request: Request) {
  const { db, resolveActor } = requestScope(request);
  return createDocumentDossierHandler(new DocumentDossierService(db), resolveActor);
}

/**
 * Simulateur public (#601). La façade publique lit uniquement la RPC anon `btp_sim_catalog_v1`
 * (référentiel publié + barème vérifié). La clé secrète ne sert qu'à enregistrer une demande
 * de rapport consentie (RPC réservée à service_role) ; elle n'est jamais exposée.
 */
let simulatorService: SimulatorService | null = null;
function simulator() {
  if (simulatorService) return simulatorService;
  const url = env('NEXT_PUBLIC_SUPABASE_URL');
  const publicDb = createClient(url, env('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
  simulatorService = new SimulatorService(publicDb as any,
    () => createClient(url, env('DAO_SUPABASE_SECRET_KEY'), { auth: { persistSession: false, autoRefreshToken: false } }) as any,
    new ResendSimulatorMailer(), () => emailConfiguration());
  return simulatorService;
}
function simulatorClientHash(request: Request) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip')?.trim();
  if (!ip) return null;
  return createHash('sha256').update(`${process.env.DAO_SUPABASE_SECRET_KEY ?? ''}:simulateur:${ip}`).digest('hex');
}
const publicCatalog = sharedCatalog(() => simulator().catalog());
export function createSimulatorPublicApi() {
  return createSimulatorPublicHandler({ catalog: publicCatalog, requestReport: input => simulator().requestReport(input) }, simulatorClientHash);
}
export function createSimulatorClaimApi(request: Request) {
  const { db, resolveActor } = requestScope(request);
  const assistant = new ProjectAssistantService(db as any, new DaoReferentialProvider(db as any), assistantAi());
  return createSimulatorClaimHandler((actorId, input) => claimSimulation({
    report: raw => simulator().report(raw),
    governorates: async () => { const { data, error } = await db.from('governorates').select('id,name_fr'); if (error) throw error; return data ?? []; },
    answersByReference: async reference => { const { data, error } = await db.rpc('simulator_report_answers_v1', { p_reference: reference }); if (error) throw error; return data; },
    contextByReference: async reference => { const { data, error } = await db.rpc('simulator_report_context_v1', { p_reference: reference }); if (error) throw error; return data; },
    assistant,
  }, actorId, input), resolveActor);
}
export function createSimulatorAdminApi(request: Request) {
  const { db, resolveActor } = requestScope(request);
  return createSimulatorAdminHandler(db as any, resolveActor);
}

let visitCounter: ReturnType<typeof createVisitCounter> | undefined;
/** Visites anonymes : comptées en mémoire, écrites en base une fois par minute au plus. */
export function createVisitApi() {
  if (!visitCounter) {
    visitCounter = createVisitCounter(async batch => {
      const service = createClient(env('NEXT_PUBLIC_SUPABASE_URL'), env('DAO_SUPABASE_SECRET_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
      const { error } = await service.rpc('record_site_visits_v1', { p_day: batch.day, p_visitors: batch.visitors, p_views: batch.views });
      if (error) throw error;
    });
    setInterval(() => { void visitCounter!.flush(); }, 60_000).unref();
  }
  return createVisitHandler(visitCounter.record);
}
export function createSiteVisitsAdminApi(request: Request) {
  const { db, resolveActor } = requestScope(request);
  return createSiteVisitsAdminHandler(db as any, resolveActor);
}
