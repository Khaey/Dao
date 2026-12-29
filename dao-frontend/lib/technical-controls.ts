'use client';
// #1014 — Contrôle des travaux par l'architecte du Client : une seule lecture pour l'architecte, l'Artisan et le Client.
import { uploadPhoto, type JournalPhoto } from './site-photos';
import { supabaseBrowser } from './supabase-browser';
import { timedFetch } from './timed-fetch';

export type ControlPoint = { label: string; ok: boolean; note: string | null };
export type Control = { id: string; title: string | null; note: string | null; status: 'requested' | 'in_progress' | 'technical_check_complete'; createdAt: string; controlledAt: string | null; points: ControlPoint[] | null };
export type ControlPhoto = Omit<JournalPhoto, 'name'>;
export type ControlReserve = {
  id: string; controlId: string | null; title: string; description: string; status: 'open' | 'correction_declared' | 'recheck_requested' | 'resolved_confirmed' | 'reopened'; revision: number;
  createdAt: string; updatedAt: string; byController: boolean; photos: ControlPhoto[]; note: string | null; correctionPhotos: ControlPhoto[]; canCorrect: boolean; canLift: boolean; canRecheck: boolean;
};
export type ControlledLot = {
  awardItemId: string; projectId: string; role: 'client' | 'contractor' | 'manager' | 'controller'; site: string; lot: string; contractorName: string; controllerName: string | null; accordRequired: boolean;
  finishedAt: string | null; news: { id: string; at: string; note: string; photos: ControlPhoto[] }[]; controls: Control[]; reserves: ControlReserve[];
};
export type DraftPhoto = { id: string; blob: Blob };
export type ReserveStep = 'declare_correction' | 'request_recheck' | 'confirm_resolved';

const PATH = '/api/projects/technical-controls';
async function call<T>(query: string, body?: object): Promise<T> {
  const { data } = await supabaseBrowser().auth.getSession();
  if (!data.session) throw new Error('Session expirée. Reconnectez-vous.');
  const response = await timedFetch(PATH + query, { method: body ? 'POST' : 'GET', cache: 'no-store', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session.access_token}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'Le contrôle des travaux est momentanément indisponible. Réessayez dans un instant.');
  return payload.data;
}
/** Sans chantier : tous les lots que je contrôle. */
export const readControls = (projectId?: string) => call<ControlledLot[]>(projectId ? `?${new URLSearchParams({ project_id: projectId })}` : '');

const upload = (awardItemId: string, photos: DraftPhoto[]) => Promise.all(photos.map(photo => uploadPhoto(awardItemId, photo.blob, photo.id)));
export async function sendControl(input: { awardItemId: string; inspectionId: string | null; title: string; key: string; points: { label: string; ok: boolean; note: string; photos: DraftPhoto[] }[] }) {
  const points = [];
  for (const point of input.points) points.push({ label: point.label.trim(), ok: point.ok, note: point.ok ? null : point.note.trim(), documentIds: point.ok ? [] : await upload(input.awardItemId, point.photos) });
  return call('', { action: 'control', awardItemId: input.awardItemId, inspectionId: input.inspectionId, title: input.title.trim(), points, key: input.key });
}
export async function answerReserve(input: { awardItemId: string; reserve: ControlReserve; step: ReserveStep; note?: string; photos?: DraftPhoto[]; key: string }) {
  const documentIds = await upload(input.awardItemId, input.photos ?? []);
  return call('', { action: 'reserve', reserveId: input.reserve.id, step: input.step, note: input.note?.trim() || null, documentIds, revision: input.reserve.revision, key: input.key });
}

export const MISSIONS = [
  { id: 'plans', label: 'Plans et études' }, { id: 'quantities', label: 'Métrés et estimation' }, { id: 'offers', label: 'Avis sur les offres reçues' }, { id: 'planning', label: 'Planning et coordination' },
  { id: 'reception', label: 'Aide à la réception' }, { id: 'permit', label: 'Dossier de permis de construire' },
] as const;
export const CONTROL_LABEL = 'Contrôle des travaux';
export const DAO_OFFICE = 'Le bureau d’études de D.A.O.';
export const PRICES_LABEL = 'Il peut voir les prix';
export const missionLabel = (id: string) => id === 'control' ? CONTROL_LABEL : id === 'offer_prices' ? 'Prix des offres visibles' : MISSIONS.find(item => item.id === id)?.label ?? id;
export type TeamMission = { id: string; professionalId?: string; name: string; daoOffice?: boolean; status: 'proposed' | 'active' | 'declined'; missions: string[]; accordRequired: boolean; createdAt: string };
export type WaitingInvitation = { id: string; email: string; missions: string[]; accordRequired: boolean; createdAt: string };
/** `daoOffice` : D.A.O. a désigné un compte et peut contrôler ce chantier. */
export type EngineeringTeamView = { daoOffice?: boolean; wish?: 'architect' | 'dao' | null; missions: TeamMission[]; waiting: WaitingInvitation[] };
export async function readTeam(projectId: string): Promise<EngineeringTeamView> {
  const { data, error } = await supabaseBrowser().rpc('engineering_team_v1', { p_project_id: projectId });
  if (error) throw new Error('L’équipe technique est momentanément indisponible.');
  return data as EngineeringTeamView;
}
/** Demande sans engagement : la mission ne s'ouvre qu'avec un prix accepté par le Client. */
export const forgetWish = async (projectId: string) => { await supabaseBrowser().rpc('forget_project_controller_wish_v1', { p_project_id: projectId }); };
export async function askDaoPrice(projectId: string) {
  const { error } = await supabaseBrowser().rpc('engineering_dao_request_v1', { p_project_id: projectId });
  if (error) throw new Error(['office_unavailable', 'mission_paused'].includes(error.hint ?? '') ? 'D.A.O. ne peut pas contrôler ce chantier pour le moment.' : error.hint === 'mission_control_taken' ? 'Quelqu’un contrôle déjà ce chantier. Actualisez la page.' : 'La demande n’est pas partie. Réessayez.');
}
/** Compte qui contrôle les chantiers pour D.A.O. ; sans argument, lecture seule. Réservé à l'Admin. */
export async function daoOffice(input: { userId: string; active: boolean } | null = null): Promise<string | null> {
  const { data, error } = await supabaseBrowser().rpc('engineering_dao_office_v1', { p_input: input });
  if (error) throw new Error('Bureau d’études de D.A.O. indisponible.');
  return data?.userId ?? null;
}
export const inviteArchitect = (input: { projectId: string; email: string | null; professionalId: string | null; missions: string[]; accordRequired: boolean }) =>
  call<{ state: 'proposed' } | { state: 'waiting'; sent: boolean }>('', { action: 'invite', ...input });

export const controlTitle = (control: Control, lot: ControlledLot) => control.title || control.note || lot.lot;
export const isOpen = (reserve: ControlReserve) => reserve.status !== 'resolved_confirmed';
export const reservesOf = (lot: ControlledLot, controlId: string) => lot.reserves.filter(reserve => reserve.controlId === controlId);

export type ControlTask = { id: string; lot: ControlledLot; work: string; kind: 'check' | 'recheck'; control: Control | null; since: string };
/** Ce que l'architecte doit faire : contrôles demandés, lots déclarés terminés sans contrôle depuis, corrections à revérifier. */
export function controlTasks(lots: ControlledLot[]): ControlTask[] {
  return lots.filter(lot => lot.role === 'controller').flatMap(lot => {
    const asked = lot.controls.filter(control => control.status === 'requested' && !control.controlledAt);
    const finished = lot.finishedAt && !asked.length && !lot.controls.some(control => control.controlledAt && control.controlledAt > lot.finishedAt!);
    return [
      ...lot.reserves.filter(reserve => reserve.status === 'correction_declared' && reserve.canRecheck).map(reserve => ({ id: reserve.id, lot, work: reserve.title, kind: 'recheck' as const, control: lot.controls.find(item => item.id === reserve.controlId) ?? null, since: reserve.updatedAt })),
      ...asked.map(control => ({ id: control.id, lot, work: controlTitle(control, lot), kind: 'check' as const, control, since: control.createdAt })),
      ...(finished ? [{ id: lot.awardItemId, lot, work: lot.lot, kind: 'check' as const, control: null, since: lot.finishedAt! }] : []),
    ];
  });
}
export const taskHref = (task: ControlTask) => `/app/engineering/controls?${new URLSearchParams({ lot: task.lot.awardItemId, ...(task.id !== task.lot.awardItemId ? { controle: task.id } : {}) })}`;
