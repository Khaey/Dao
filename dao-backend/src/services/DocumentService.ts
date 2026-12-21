import { randomUUID } from 'node:crypto';
import { DomainError } from '../lib/errors.js';
import { renderEngineeringInspectionPdf } from './EngineeringInspectionPdf.js';

const allowedMime = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
// #464 : DWG accepté pour les plans de chantier uniquement, stocké privé et jamais prévisualisé.
export const DWG_MIME = 'image/vnd.dwg';
const projectMime = [...allowedMime, DWG_MIME];
const maxBytes = 20 * 1024 * 1024;

function assertFile(mimeType: string, sizeBytes: number, allowed: string[] = allowedMime) {
  if (!allowed.includes(mimeType)) throw new DomainError('MIME type not allowed', 'INVALID_MIME');
  if (!Number.isInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > maxBytes) {
    throw new DomainError('File too large', 'INVALID_SIZE');
  }
}

function safeName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 120) || 'document';
}

export class DocumentService {
  constructor(private readonly db: any, private readonly storage: any) {}

  async engineeringInspectionReport(inspectionId:string) {
    const {data:visit,error:visitError}=await this.db.from('engineering_inspections')
      .select('id,mission_id,project_id,expert_id,checklist_snapshot,visited_at,submitted_at,limits,status')
      .eq('id',inspectionId).single();
    if(visitError||!visit||visit.status!=='submitted')throw new DomainError('Submitted inspection access denied','FORBIDDEN');
    const [{data:mission,error:missionError},{data:findings,error:findingsError}]=await Promise.all([
      this.db.from('engineering_expert_missions').select('id,title,scope').eq('id',visit.mission_id).single(),
      this.db.from('engineering_inspection_findings').select('id,point_position,result,observation,location_id')
        .eq('inspection_id',visit.id).order('point_position'),
    ]);
    if(missionError||findingsError||!mission)throw new DomainError('Inspection report unavailable','FORBIDDEN');
    const ids=(findings??[]).map((item:any)=>item.id);
    const {data:links,error:linkError}=ids.length?await this.db.from('engineering_inspection_evidence')
      .select('finding_id,document_id').in('finding_id',ids):{data:[],error:null};
    if(linkError)throw linkError;
    const documentIds=(links??[]).map((item:any)=>item.document_id);
    const {data:reserveLinks,error:reserveLinkError}=ids.length?await this.db.from('engineering_inspection_reserve_links')
      .select('finding_id,reserve_id').in('finding_id',ids):{data:[],error:null};
    if(reserveLinkError)throw reserveLinkError;
    const reserveIds=(reserveLinks??[]).map((item:any)=>item.reserve_id);
    const {data:reserves}=reserveIds.length?await this.db.from('site_technical_reserves')
      .select('id,title,status').in('id',reserveIds):{data:[]};
    const reserveById=new Map<string,any>((reserves??[]).map((reserve:any)=>[reserve.id,reserve]));
    const {data:documents,error:documentError}=documentIds.length?await this.db.from('documents')
      .select('id,object_path,original_name,mime_type,status').in('id',documentIds).eq('status','approved'):{data:[],error:null};
    if(documentError)throw documentError;
    const byId=new Map<string,any>((documents??[]).map((document:any)=>[document.id,document]));
    const photos:{name:string;bytes:Uint8Array}[]=[];
    for(const document of (documents??[]).filter((entry:any)=>entry.mime_type==='image/jpeg').slice(0,10)){
      const {data:blob,error:downloadError}=await this.storage.from('dao-private').download(document.object_path);
      if(downloadError||!blob)throw new DomainError('Approved photo unavailable','NOT_FOUND');
      photos.push({name:document.original_name,bytes:new Uint8Array(await blob.arrayBuffer())});
    }
    const snapshot=new Map<number,any>((visit.checklist_snapshot??[]).map((point:any)=>[point.position,point]));
    const bytes=renderEngineeringInspectionPdf({id:visit.id,projectId:visit.project_id,
      mission:mission.title,scope:mission.scope,expertId:visit.expert_id,visitedAt:visit.visited_at,
      submittedAt:visit.submitted_at,limits:visit.limits,photos,
      findings:(findings??[]).map((finding:any)=>({position:finding.point_position,
        description:snapshot.get(finding.point_position)?.description??'Point non renseigné',
        method:snapshot.get(finding.point_position)?.observation_method??'',
        reference:snapshot.get(finding.point_position)?.reference_source??null,
        result:finding.result,observation:finding.observation,location:finding.location_id,
        files:(links??[]).filter((link:any)=>link.finding_id===finding.id).map((link:any)=>byId.get(link.document_id)?.original_name).filter(Boolean),
        corrections:(reserveLinks??[]).filter((link:any)=>link.finding_id===finding.id).map((link:any)=>{
          const reserve=reserveById.get(link.reserve_id);
          return reserve?`${reserve.title} (${reserve.status})`:`Réserve ${link.reserve_id}`;
        })})),
    });
    return {bytes,filename:`dao-inspection-${visit.id}.pdf`};
  }

  async get(id: string) {
    const { data, error } = await this.db.from('bid_documents').select('*').eq('id', id).single();
    if (error) throw error;
    return data;
  }

  async signedDownload(id: string, expiresIn = 300) {
    const doc = await this.get(id);
    if (doc.status !== 'approved') throw new DomainError('Document is not approved', 'DOCUMENT_NOT_APPROVED');
    const { data, error } = await this.storage.from('dao-private').createSignedUrl(doc.object_path, expiresIn);
    if (error) throw error;
    return data.signedUrl;
  }

  async signedUploadForActor(actorId: string, input: { bidVersionId: string; originalName: string; mimeType: string; sizeBytes: number }) {
    if (!actorId) throw new DomainError('Authentication required', 'UNAUTHENTICATED');
    assertFile(input.mimeType, input.sizeBytes);
    if (input.mimeType !== 'application/pdf' || !input.originalName.toLowerCase().endsWith('.pdf')) {
      throw new DomainError('A PDF quote is required', 'INVALID_MIME');
    }
    const { data: version, error: versionError } = await this.db
      .from('bid_versions')
      .select('id,contractor_id,status,contractor_profiles!inner(user_id)')
      .eq('id', input.bidVersionId)
      .single();
    if (versionError) throw versionError;
    const contractor = Array.isArray(version?.contractor_profiles) ? version.contractor_profiles[0] : version?.contractor_profiles;
    if (!version || contractor?.user_id !== actorId || version.status !== 'draft') {
      throw new DomainError('Upload is not authorized', 'FORBIDDEN');
    }
    const path = `bid/${input.bidVersionId}/${randomUUID()}-${safeName(input.originalName)}`;
    const { data: document, error: documentError } = await this.db.rpc('create_bid_quote_document', {
      p_version_id: input.bidVersionId,
      p_object_path: path,
      p_original_name: input.originalName,
      p_size_bytes: input.sizeBytes,
    });
    if (documentError) throw documentError;
    const { data, error } = await this.storage.from('dao-private').createSignedUploadUrl(path);
    if (error) throw error;
    return { document, path, token: data.token };
  }

  async completeBidQuoteUpload(actorId: string, documentId: string) {
    if (!actorId) throw new DomainError('Authentication required', 'UNAUTHENTICATED');
    const { data: document, error } = await this.db.from('bid_documents').select('*').eq('id', documentId).single();
    if (error || !document || document.status !== 'quarantined') throw new DomainError('Document access denied', 'FORBIDDEN');
    const { data: blob, error: downloadError } = await this.storage.from('dao-private').download(document.object_path);
    if (downloadError || !blob) throw new DomainError('Uploaded PDF cannot be verified', 'INVALID_PDF');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const signature = new TextDecoder().decode(bytes.slice(0, 5));
    if (bytes.byteLength !== Number(document.size_bytes) || signature !== '%PDF-') {
      await this.storage.from('dao-private').remove([document.object_path]);
      await this.db.rpc('delete_owned_bid_quote_document', { p_document_id: documentId });
      throw new DomainError('The uploaded file is not a valid PDF', 'INVALID_PDF');
    }
    const approved = await this.db.rpc('approve_owned_bid_quote_document', { p_document_id: documentId });
    if (approved.error) throw approved.error;
    return approved.data;
  }

  async deleteBidQuote(actorId: string, documentId: string) {
    if (!actorId) throw new DomainError('Authentication required', 'UNAUTHENTICATED');
    const { data, error } = await this.db.rpc('delete_owned_bid_quote_document', { p_document_id: documentId });
    if (error) throw error;
    if (data?.object_path) await this.storage.from('dao-private').remove([data.object_path]);
    return data;
  }

  async signedDownloadForActor(actorId: string, id: string, expiresIn = 300) {
    if (!actorId) throw new DomainError('Authentication required', 'UNAUTHENTICATED');
    const { data: doc, error } = await this.db.from('bid_documents').select('*').eq('id', id).single();
    if (error || !doc) throw new DomainError('Document access denied', 'FORBIDDEN');
    if (doc.status !== 'approved') throw new DomainError('Document is not approved', 'DOCUMENT_NOT_APPROVED');
    // RLS on bid_documents is the authorization source. document_grants is
    // intentionally not consulted for offer attachments.
    const { data: signed, error: signedError } = await this.storage.from('dao-private').createSignedUrl(doc.object_path, expiresIn);
    if (signedError) throw signedError;
    return signed.signedUrl;
  }

  async listProjectDocuments(projectId: string) {
    const { data, error } = await this.db.from('documents').select('id,project_id,owner_id,object_path,original_name,mime_type,size_bytes,status,share_scope,created_at').eq('project_id', projectId).order('created_at', { ascending: false });
    if (error) throw error;
    return data;
  }

  async signedProjectUpload(input: { projectId: string; originalName: string; mimeType: string; sizeBytes: number; shareScope?: string }) {
    assertFile(input.mimeType, input.sizeBytes, projectMime);
    if (input.mimeType === DWG_MIME && !String(input.originalName ?? '').toLowerCase().endsWith('.dwg')) {
      throw new DomainError('MIME type not allowed', 'INVALID_MIME');
    }
    if (input.shareScope != null && !['owner_only','project_members'].includes(input.shareScope)) {
      throw new DomainError('Partage du document invalide', 'BAD_REQUEST');
    }
    const path = 'project/' + input.projectId + '/' + randomUUID() + '-' + safeName(input.originalName);
    const { data: document, error: documentError } = await this.db.rpc('create_project_document', {
      p_project_id: input.projectId,
      p_object_path: path,
      p_original_name: input.originalName,
      p_mime_type: input.mimeType,
      p_size_bytes: input.sizeBytes,
    });
    if (documentError) throw documentError;
    if (input.shareScope === 'project_members') await this.setProjectSharing(document.id, 'project_members');
    const { data: signed, error: signedError } = await this.storage.from('dao-private').createSignedUploadUrl(path);
    if (signedError) throw signedError;
    return { document, path, token: signed.token };
  }

  async signedEngineeringStudyUpload(input: { studyId: string; familyId?: string; expectedRevisionId?: string;
    title?: string; note?: string; originalName: string; mimeType: string; sizeBytes: number; idempotencyKey: string }) {
    assertFile(input.mimeType, input.sizeBytes, projectMime);
    if (input.mimeType === DWG_MIME && !input.originalName.toLowerCase().endsWith('.dwg')) {
      throw new DomainError('MIME type not allowed', 'INVALID_MIME');
    }
    // The RPC checks the actual project, study, active mandate and latest revision.
    // Its response is the only authority for issuing a privileged Storage URL.
    const { data: study, error: studyError } = await this.db.from('engineering_studies')
      .select('project_id').eq('id', input.studyId).single();
    if (studyError || !study) throw new DomainError('Study access denied', 'FORBIDDEN');
    const path = `project/${study.project_id}/engineering/${input.studyId}/${randomUUID()}-${safeName(input.originalName)}`;
    const { data: revision, error: revisionError } = await this.db.rpc('engineering_study_document_create', {
      p_study_id: input.studyId, p_family_id: input.familyId ?? null,
      p_expected_revision_id: input.expectedRevisionId ?? null,
      p_object_path: path, p_original_name: input.originalName,
      p_mime_type: input.mimeType, p_size_bytes: input.sizeBytes,
      p_title: input.title ?? null, p_note: input.note ?? null,
      p_idempotency_key: input.idempotencyKey,
    });
    if (revisionError) throw revisionError;
    if (revision.replayed) throw new DomainError('Upload already prepared; refresh study documents', 'CONFLICT');
    const { data: signed, error: signedError } = await this.storage.from('dao-private').createSignedUploadUrl(path);
    if (signedError) throw signedError;
    return { ...revision, path, token: signed.token };
  }

  async signedEngineeringObservationUpload(input: { mandateId: string; awardItemId: string;
    originalName: string; mimeType: string; sizeBytes: number; uploadKey: string }) {
    assertFile(input.mimeType, input.sizeBytes, ['image/jpeg','image/png','image/webp']);
    if (input.sizeBytes > 10 * 1024 * 1024) throw new DomainError('File too large', 'INVALID_SIZE');
    const { data: mandate, error: mandateError } = await this.db.from('engineering_mandates')
      .select('project_id').eq('id', input.mandateId).single();
    if (mandateError || !mandate) throw new DomainError('Mandate access denied', 'FORBIDDEN');
    const path = `project/${mandate.project_id}/engineering/observations/${input.mandateId}/${input.uploadKey}/${randomUUID()}-${safeName(input.originalName)}`;
    const { data: documentId, error: createError } = await this.db.rpc('engineering_observation_document_create', {
      p_mandate_id: input.mandateId,p_award_item_id: input.awardItemId,
      p_object_path: path,p_original_name: input.originalName,p_mime_type: input.mimeType,
      p_size_bytes: input.sizeBytes,p_upload_key: input.uploadKey,
    });
    if (createError) throw createError;
    const { data: signed, error: signedError } = await this.storage.from('dao-private').createSignedUploadUrl(path);
    if (signedError) throw signedError;
    return { documentId, path, token: signed.token };
  }

  async signedInspectionEvidenceUpload(input: { findingId: string; originalName: string; mimeType: string;
    sizeBytes: number; idempotencyKey: string }) {
    assertFile(input.mimeType, input.sizeBytes);
    const { data: finding, error: findingError } = await this.db.from('engineering_inspection_findings')
      .select('project_id,inspection_id').eq('id', input.findingId).single();
    if (findingError || !finding) throw new DomainError('Finding access denied', 'FORBIDDEN');
    const path = `project/${finding.project_id}/inspection/${finding.inspection_id}/${randomUUID()}-${safeName(input.originalName)}`;
    const { data: evidence, error: evidenceError } = await this.db.rpc('engineering_inspection_evidence_create', {
      p_finding_id: input.findingId, p_object_path: path, p_original_name: input.originalName,
      p_mime_type: input.mimeType, p_size_bytes: input.sizeBytes,
      p_idempotency_key: input.idempotencyKey,
    });
    if (evidenceError) throw evidenceError;
    if (evidence.replayed) throw new DomainError('Evidence upload already prepared', 'CONFLICT');
    const { data: signed, error: signedError } = await this.storage.from('dao-private').createSignedUploadUrl(path);
    if (signedError) throw signedError;
    return { ...evidence, path, token: signed.token };
  }

  async setProjectSharing(documentId: string, shareScope: string) {
    if (!['owner_only','project_members'].includes(shareScope)) throw new DomainError('Partage du document invalide', 'BAD_REQUEST');
    const { data, error } = await this.db.rpc('set_project_document_sharing', { p_document_id: documentId, p_share_scope: shareScope });
    if (error) throw error;
    return data;
  }

  async signedProjectDownload(documentId: string, expiresIn = 300) {
    const { data: document, error } = await this.db
      .from('documents')
      .select('id,project_id,owner_id,object_path,original_name,mime_type,size_bytes,status')
      .eq('id', documentId)
      .single();
    if (error || !document) throw new DomainError('Document access denied', 'FORBIDDEN');
    // The JWT-scoped query above is the authorization check. Project owners
    // may consult their own files while they are pending or rejected; RLS
    // deliberately grants the owner visibility for every validation status.
    // Other users only receive rows when the existing RLS policy authorizes
    // them, so the privileged Storage client is used only after that check.
    // A DWG is always served as an attachment: no browser rendering of CAD content.
    const options = document.mime_type === DWG_MIME ? { download: safeName(document.original_name) } : undefined;
    const { data: signed, error: signedError } = await this.storage.from('dao-private').createSignedUrl(document.object_path, expiresIn, options);
    if (signedError) throw signedError;
    return signed.signedUrl;
  }

  async deleteProjectDocument(documentId: string) {
    const { data, error } = await this.db.rpc('delete_project_document', { p_document_id: documentId });
    if (error) throw error;
    if (data?.object_path) await this.storage.from('dao-private').remove([data.object_path]);
    return data;
  }
}
