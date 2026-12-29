// #900 — Contrat Client–Artisan facultatif. Les droits et les états viennent de la base ; l'écran n'ajoute aucune règle.
import type { StatusTone } from '../components/ui';
import { supabaseBrowser } from './supabase-browser';
import { timedFetch } from './timed-fetch';

export type ContractRole = 'client' | 'contractor';
export type WorkContractState = 'draft' | 'to_confirm' | 'confirmed' | 'disputed' | 'esign_sending' | 'esign_sent' | 'esign_tested' | 'dao_review' | 'dao_to_fix' | 'dao_signed' | 'withdrawn' | 'replaced';
export type WorkContractContent = {
  projectTitle: string | null; clientName: string | null; contractorName: string | null; agreedMillimes: string; changesMillimes: string; totalMillimes: string;
  lots: Array<{ title: string; amountMillimes: string; durationDays: number | null }>; termsVersion: number | null; clauses?: string | null; amendment?: Amendment | null;
};
/** Avenant : modifie un contrat déjà signé, qui reste intact. Le montant vient des modifications acceptées, jamais d'une saisie. */
export type Amendment = { number: number; changes: string; extraDays: number | null; previousMillimes: string };
/** Troisième signature : le compte signataire vérifie le contrat signé par les deux parties, puis dépose l'exemplaire final. */
export type DaoSigner = { userId: string; name: string; quality: string; company: string; taxId: string; address: string };
export type DaoSignature = { signer: Pick<DaoSigner, 'name' | 'quality' | 'company'>; signedAt: string | null; documentId: string | null; note: string | null };
export type WorkContract = {
  dao?: DaoSignature | null;
  id: string; reference: string; state: WorkContractState; content: WorkContractContent; preparedAt: string;
  document: { id: string; status: 'quarantined' | 'approved' | 'rejected'; name: string; role: ContractRole; at: string } | null;
  events: Array<{ event: string; role: ContractRole | 'dao'; at: string; reason: string | null }>;
  canEdit: boolean; canDeposit: boolean; canConfirm: boolean; canDispute: boolean; canWithdraw: boolean; canEsign: boolean; canEsignRefresh: boolean; canEsignCancel: boolean;
};
export type WorkContractSnapshot = {
  awardId: string; projectId: string; viewerRole: ContractRole; open: boolean; basis: WorkContractContent; contract: WorkContract | null;
  esign: { available: boolean; test: boolean }; esignSigned?: number; canPrepare: boolean; daoSigner?: Pick<DaoSigner, 'name' | 'quality' | 'company'> | null; previous: Array<{ id: string; reference: string; state: WorkContractState; preparedAt: string }>;
  canAmend?: boolean; amendments?: WorkContract[]; amendmentBasis?: { number: number; previousMillimes: string; totalMillimes: string } | null;
};
export type WorkContractRow = {
  awardId: string; projectId: string; projectTitle: string | null; viewerRole: ContractRole; otherParty: string | null; lots: string[] | null;
  totalMillimes: string; reference: string | null; state: WorkContractState | 'none'; mine: boolean; open: boolean; amendment?: { number: number; state: WorkContractState; mine: boolean } | null;
};

export const WORK_CONTRACTS_API = '/api/contracts/work';
export const contractState: Record<WorkContractState | 'none', { label: string; short?: string; tone: StatusTone }> = {
  none: { label: 'Sans contrat', tone: 'neutral' }, draft: { label: 'À signer', tone: 'waiting' }, to_confirm: { label: 'Signé déposé, à confirmer', short: 'À confirmer', tone: 'waiting' },
  confirmed: { label: 'Confirmé par les deux', short: 'Confirmé', tone: 'success' }, disputed: { label: 'Document contesté', short: 'Contesté', tone: 'problem' },
  esign_sending: { label: 'Envoi de l’essai', tone: 'waiting' }, esign_sent: { label: 'Essai en ligne en cours', short: 'Essai en cours', tone: 'waiting' },
  esign_tested: { label: 'Essai terminé, à signer', short: 'À signer', tone: 'waiting' }, dao_review: { label: 'D.A.O. vérifie avant de signer', short: 'Chez D.A.O.', tone: 'waiting' }, dao_to_fix: { label: 'À corriger avant la signature de D.A.O.', short: 'À corriger', tone: 'problem' },
  dao_signed: { label: 'Signé par les trois parties', short: 'Signé', tone: 'success' }, withdrawn: { label: 'Retiré', tone: 'neutral' }, replaced: { label: 'Remplacé', tone: 'neutral' },
};
export const contractEvent: Record<string, string> = {
  prepared: 'a préparé le contrat', replaced: 'a modifié ce contrat', withdrawn: 'a retiré le contrat', deposited: 'a déposé le document signé',
  confirmed: 'a confirmé le document signé', disputed: 'a contesté le document déposé', esign_started: 'a lancé un essai en ligne',
  esign_sent: 'Essai envoyé par e-mail', esign_completed: 'Essai en ligne terminé, sans valeur juridique', esign_cancelled: 'Essai en ligne arrêté',
  dao_returned: 'a demandé une correction', dao_signed: 'a vérifié et signé le contrat',
};
export const amendmentEvent: Record<string, string> = { prepared: 'a préparé l’avenant', replaced: 'a modifié cet avenant', withdrawn: 'a retiré l’avenant', dao_signed: 'a vérifié et signé l’avenant' };
export const roleName: Record<ContractRole | 'dao', string> = { client: 'Le Client', contractor: 'L’Artisan', dao: 'D.A.O.' };

/** Compte qui signe pour D.A.O. ; sans argument, lecture seule. `null` : aucun signataire, les nouveaux contrats restent à deux parties. */
export async function daoSigner(input: DaoSigner | { userId: string; remove: true } | null = null): Promise<DaoSigner | null> {
  const { data, error } = await supabaseBrowser().rpc('dao_signer_v1', { p_input: input });
  if (error) throw new Error('Signataire de D.A.O. indisponible.');
  return data?.signer ?? null;
}

/** Le PDF demande la session : il est lu puis enregistré, jamais ouvert par une adresse publique. */
export async function downloadContractPdf(awardId: string, reference: string, amendmentId?: string) {
  const { data } = await supabaseBrowser().auth.getSession();
  if (!data.session) throw new Error('Session expirée. Reconnectez-vous.');
  const response = await timedFetch(`${WORK_CONTRACTS_API}?award_id=${encodeURIComponent(awardId)}&format=pdf${amendmentId ? `&amendment_id=${encodeURIComponent(amendmentId)}` : ''}`, { headers: { Authorization: 'Bearer ' + data.session.access_token } });
  if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error ?? 'Le PDF n’est pas disponible.');
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url; link.download = `${amendmentId ? 'avenant' : 'contrat'}-${reference.toLowerCase()}.pdf`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
