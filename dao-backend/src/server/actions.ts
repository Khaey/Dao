import { requireActor, type AuthenticatedActor } from './auth.js';
import { ProjectService } from '../services/ProjectService.js';
import { PublicationService } from '../services/PublicationService.js';
import { BidService } from '../services/BidService.js';
import { AwardService } from '../services/AwardService.js';
import { DocumentService } from '../services/DocumentService.js';
import { ProfileService } from '../services/ProfileService.js';
import { AIService } from '../services/AIService.js';
import { MessageService } from '../services/MessageService.js';
import { ContractReadService } from '../services/ContractReadService.js';
import { ContractConfigurationService } from '../services/ContractConfigurationService.js';
import { PrecontractAgreementService } from '../services/PrecontractAgreementService.js';
import { SiteExecutionService } from '../services/SiteExecutionService.js';
import { SiteTechnicalQualityService } from '../services/SiteTechnicalQualityService.js';
import { QuotePdfService } from '../services/QuotePdfService.js';
import { DomainError } from '../lib/errors.js';
import { normalizeOptionalPhone } from '../lib/phone.js';

export type BackendServices = {
  projects: ProjectService;
  publications: PublicationService;
  bids: BidService;
  awards: AwardService;
  documents: DocumentService;
  profiles: ProfileService;
  ai: AIService;
  messages: MessageService;
  contracts: ContractReadService;
  contractConfiguration: ContractConfigurationService;
  precontractAgreements: PrecontractAgreementService;
  siteExecution: SiteExecutionService;
  siteTechnicalQuality: SiteTechnicalQualityService;
  quotePdf: QuotePdfService;
};

export async function createProject(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown>) {
  requireActor(actor);
  const { client_id: _clientId, initiator_id: _initiatorId, user_id: _userId, contractor_id: _contractorId, ...safeInput } = input;
  return s.projects.create(safeInput);
}
export async function updateProjectDraft(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown>) {
  requireActor(actor);
  return s.projects.updateDraft(input);
}
export async function addProjectRequest(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown>) {
  requireActor(actor);
  return s.projects.addRequest(input);
}
export async function updateProjectRequest(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown>) {
  requireActor(actor);
  return s.projects.updateRequest(input);
}
export async function withdrawProjectRequest(s: BackendServices, actor: AuthenticatedActor, requestId: string) {
  requireActor(actor);
  return s.projects.withdrawRequest(requestId);
}
export async function restoreProjectRequest(s: BackendServices, actor: AuthenticatedActor, requestId: string) {
  requireActor(actor);
  return s.projects.restoreRequest(requestId);
}
export async function submitProjectForReview(s: BackendServices, actor: AuthenticatedActor, id: string) {
  requireActor(actor);
  return s.projects.submitForReview(id);
}
export async function reviewProject(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown>) {
  requireActor(actor);
  return s.projects.review(String(input.project_id), Boolean(input.approve), input.comment as string | undefined);
}
export async function createProjectCorrection(s: BackendServices, actor: AuthenticatedActor, id: string) {
  requireActor(actor);
  return s.projects.createCorrection(id);
}
export async function archiveProject(s: BackendServices, actor: AuthenticatedActor, id: string) {
  requireActor(actor);
  return s.projects.archive(id);
}
export async function upsertProjectPrivateDetails(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown>) {
  requireActor(actor);
  return s.projects.upsertPrivateDetails({
    ...input,
    contact_phone: normalizeOptionalPhone(input.contact_phone, 'Téléphone du chantier'),
  });
}
export async function publishProject(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown>) {
  requireActor(actor);
  return s.publications.publish(input);
}
export async function createBid(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown>) {
  requireActor(actor);
  return s.bids.createDraft({ publication_id: input.publication_id });
}
export async function addBidItem(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown>) {
  requireActor(actor);
  return s.bids.addItem(input);
}
export async function submitBid(s: BackendServices, actor: AuthenticatedActor, versionId: string) {
  requireActor(actor);
  return s.bids.submitForActor(versionId);
}
export async function withdrawBid(s: BackendServices, actor: AuthenticatedActor, versionId: string) {
  requireActor(actor);
  return s.bids.withdraw(versionId);
}
export async function awardRequest(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown>) {
  requireActor(actor);
  return s.awards.award(input);
}
export async function projectContractConfiguration(s: BackendServices, actor: AuthenticatedActor, projectId: string) {
  requireActor(actor);
  return s.contractConfiguration.project(projectId);
}
export async function setProjectContractConfiguration(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown>) {
  requireActor(actor);
  return s.contractConfiguration.setProject(input);
}
export async function configureContractRuntime(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown>) {
  requireActor(actor);
  return s.contractConfiguration.configureRuntime(input);
}
export async function signedUpload(s: BackendServices, actor: AuthenticatedActor, input: { bidVersionId: string; originalName: string; mimeType: string; sizeBytes: number }) {
  requireActor(actor);
  return s.documents.signedUploadForActor(actor.id, input);
}
export async function completeBidQuoteUpload(s: BackendServices, actor: AuthenticatedActor, documentId: string) {
  requireActor(actor);
  return s.documents.completeBidQuoteUpload(actor.id, documentId);
}
export async function deleteBidQuote(s: BackendServices, actor: AuthenticatedActor, documentId: string) {
  requireActor(actor);
  return s.documents.deleteBidQuote(actor.id, documentId);
}
export async function updateBidQuoteMetadata(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown>) {
  requireActor(actor);
  return s.bids.updateQuoteMetadata(input);
}
export async function replaceBidQuoteLines(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown>) {
  requireActor(actor);
  return s.bids.replaceQuoteLines(input);
}
export async function replaceBidSubLots(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown>) {
  requireActor(actor);
  return s.bids.replaceSubLots(input);
}
export async function replaceBidSubLotLinks(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown>) {
  requireActor(actor);
  return s.bids.replaceSubLotLinks(input);
}
export async function signedDownload(s: BackendServices, actor: AuthenticatedActor, id: string, expiresIn?: number) {
  requireActor(actor);
  return s.documents.signedDownloadForActor(actor.id, id, expiresIn);
}
export async function listProjectDocuments(s: BackendServices, actor: AuthenticatedActor, projectId: string) {
  requireActor(actor);
  return s.documents.listProjectDocuments(projectId);
}
export async function signedProjectUpload(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown>) {
  requireActor(actor);
  return s.documents.signedProjectUpload({
    projectId: String(input.project_id),
    originalName: String(input.original_name),
    mimeType: String(input.mime_type),
    sizeBytes: Number(input.size_bytes),
    shareScope: input.share_scope == null ? 'owner_only' : String(input.share_scope),
  });
}
export async function signedEngineeringStudyUpload(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown>) {
  requireActor(actor);
  return s.documents.signedEngineeringStudyUpload({
    studyId: String(input.study_id), familyId: input.family_id == null ? undefined : String(input.family_id),
    expectedRevisionId: input.expected_revision_id == null ? undefined : String(input.expected_revision_id),
    title: input.title == null ? undefined : String(input.title), note: input.note == null ? undefined : String(input.note),
    originalName: String(input.original_name), mimeType: String(input.mime_type),
    sizeBytes: Number(input.size_bytes), idempotencyKey: String(input.idempotency_key),
  });
}
export async function signedEngineeringObservationUpload(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown>) {
  requireActor(actor);
  return s.documents.signedEngineeringObservationUpload({
    mandateId: String(input.mandate_id),awardItemId: String(input.award_item_id),
    originalName: String(input.original_name),mimeType: String(input.mime_type),
    sizeBytes: Number(input.size_bytes),uploadKey: String(input.upload_key),
  });
}
export async function signedInspectionEvidenceUpload(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown>) {
  requireActor(actor);
  return s.documents.signedInspectionEvidenceUpload({
    findingId: String(input.finding_id), originalName: String(input.original_name),
    mimeType: String(input.mime_type), sizeBytes: Number(input.size_bytes),
    idempotencyKey: String(input.idempotency_key),
  });
}
export async function signedProjectDownload(s: BackendServices, actor: AuthenticatedActor, documentId: string, expiresIn?: number) {
  requireActor(actor);
  return s.documents.signedProjectDownload(documentId, expiresIn);
}
export async function deleteProjectDocument(s: BackendServices, actor: AuthenticatedActor, documentId: string) {
  requireActor(actor);
  return s.documents.deleteProjectDocument(documentId);
}

const isEngineeringActivity = (value: unknown): value is 'studies' | 'control' => value === 'studies' || value === 'control';

export async function initializeProfile(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown> = {}) {
  requireActor(actor);
  if (input.account_type === 'engineering') {
    const activities = Array.isArray(input.activities) ? [...new Set(input.activities)].filter(isEngineeringActivity) : [];
    if (!activities.length) throw new DomainError('Cochez au moins une activité : plans et études, ou contrôle des travaux', 'BAD_REQUEST');
    return s.profiles.initializeEngineering({
      display_name: input.display_name,
      phone_e164: normalizeOptionalPhone(input.phone_e164),
      practice_name: typeof input.business_name === 'string' ? input.business_name.trim() || null : null,
      activities,
    });
  }
  if (input.account_type === 'supplier') {
    const activities = Array.isArray(input.activities) ? [...new Set(input.activities)].filter(value => value === 'sale' || value === 'rent') : [];
    const name = typeof input.business_name === 'string' ? input.business_name.trim() : '';
    if (!name) throw new DomainError('Le nom du magasin ou du dépôt est obligatoire', 'BAD_REQUEST');
    if (!activities.length) throw new DomainError('Cochez au moins une activité : vente ou location', 'BAD_REQUEST');
    return s.profiles.initializeSupplier({ display_name: input.display_name, phone_e164: normalizeOptionalPhone(input.phone_e164), business_name: name, activities });
  }
  if (input.account_type !== 'client' && input.account_type !== 'contractor') {
    throw new DomainError('Type de compte invalide', 'BAD_REQUEST');
  }
  const accountType = input.account_type;
  const businessName = typeof input.business_name === 'string' ? input.business_name.trim() : '';
  if (accountType === 'contractor' && !businessName) {
    throw new DomainError('Le nom de l’activité ou de l’entreprise est obligatoire', 'BAD_REQUEST');
  }
  if (accountType === 'client' && input.business_name != null && businessName) {
    throw new DomainError('Le nom d’activité est réservé au compte artisan ou entreprise', 'BAD_REQUEST');
  }
  return s.profiles.initialize({
    display_name: input.display_name,
    phone_e164: normalizeOptionalPhone(input.phone_e164),
    account_type: accountType,
    business_name: accountType === 'contractor' ? businessName : null,
  });
}
export async function updateProfile(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown>) {
  requireActor(actor);
  return s.profiles.update({
    ...input,
    phone_e164: normalizeOptionalPhone(input.phone_e164),
  });
}
export async function generateAiProposal(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown>) {
  requireActor(actor);
  return s.ai.generate(input);
}
export async function acceptAiProposal(s: BackendServices, actor: AuthenticatedActor, proposalId: string) {
  requireActor(actor);
  return s.ai.accept(proposalId);
}
export async function rejectAiProposal(s: BackendServices, actor: AuthenticatedActor, proposalId: string) {
  requireActor(actor);
  return s.ai.reject(proposalId);
}

export async function cancelAward(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown>) {
  requireActor(actor);
  return s.awards.cancel(input);
}
export async function configureBidPackage(s: BackendServices, actor: AuthenticatedActor, input: Record<string, unknown>) {
  requireActor(actor);
  return s.bids.configurePackage(input);
}
