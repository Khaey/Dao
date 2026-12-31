// #1014 — Travail de l'architecte ou du bureau d'études : lectures seules, limitées par la base à ses propres missions.
import { supabaseBrowser } from './supabase-browser';
import { readFees, type EngineeringFee } from './engineering-fees';
import { needsOpinion, offersHref, offersText, readOffers, type AdvisedLot } from './offer-opinions';
import { controlTasks, taskHref, type ControlledLot } from './technical-controls';

export const ENGINEERING_ACTIVITIES = [
  { id: 'studies', label: 'Plans et études' },
  { id: 'control', label: 'Contrôle des travaux' },
] as const;
export type EngineeringActivity = typeof ENGINEERING_ACTIVITIES[number]['id'];
export const toggleActivity = (current: EngineeringActivity[], id: EngineeringActivity) => current.includes(id) ? current.filter(item => item !== id) : [...current, id];

export type Mandate = { id: string; project_id: string; responsibility: string; request_id: string | null; capabilities: string[]; status: string; ends_at: string | null; created_at: string; mandate_kind: string };
export type Study = { id: string; project_id: string; mandate_id: string; title: string; description: string; status: string; due_at: string | null; expected_deliverables: string[] };
export type ExpertMission = { id: string; project_id: string; mandate_id: string; title: string; scope: string; status: string; points_to_examine: string[]; evidence_required: string[]; due_at: string | null };
export type Visit = { id: string; mission_id: string; project_id: string; visited_at: string | null; status: string };
export type EngineeringWork = {
  userId: string; practiceName: string | null; activities: EngineeringActivity[]; engineer: boolean;
  mandates: Mandate[]; studies: Study[]; missions: ExpertMission[]; visits: Visit[]; sites: Record<string, string>; controlled: ControlledLot[]; fees: EngineeringFee[]; offers: AdvisedLot[];
};

export const mandateLive = (mandate: Mandate | undefined, now = Date.now()) => mandate?.status === 'active' && (!mandate.ends_at || Date.parse(mandate.ends_at) > now);
export const plannedVisit = (work: Pick<EngineeringWork, 'visits'>, missionId: string, now = Date.now()) => work.visits.find(visit => visit.mission_id === missionId && visit.status === 'draft' && visit.visited_at && Date.parse(visit.visited_at) > now);
export const siteName = (work: Pick<EngineeringWork, 'sites'>, projectId: string) => work.sites[projectId] || 'Chantier';

/** Une lecture refusée ou en panne fait tout échouer : une liste vide ne doit jamais cacher une erreur. */
export async function readEngineeringWork(): Promise<EngineeringWork> {
  const db = supabaseBrowser();
  const { data: auth } = await db.auth.getUser();
  if (!auth.user) throw new Error('Session expirée.');
  const id = auth.user.id;
  // Les invitations envoyées à son adresse avant la création du compte deviennent des missions à accepter.
  await db.rpc('engineering_claim_invitations_v1');
  const [roles, professional, mandates, studies, missions, visits, sites, controlled, fees, offers] = await Promise.all([
    db.from('user_roles').select('role').eq('user_id', id),
    db.from('engineering_professionals').select('practice_name,activities').eq('user_id', id).maybeSingle(),
    db.from('engineering_mandates').select('id,project_id,responsibility,request_id,capabilities,status,ends_at,created_at,mandate_kind').eq('professional_id', id).order('created_at', { ascending: false }),
    db.from('engineering_studies').select('id,project_id,mandate_id,title,description,status,due_at,expected_deliverables').eq('professional_id', id).order('created_at', { ascending: false }),
    db.from('engineering_expert_missions').select('id,project_id,mandate_id,title,scope,status,points_to_examine,evidence_required,due_at').eq('expert_id', id).order('created_at', { ascending: false }),
    db.from('engineering_inspections').select('id,mission_id,project_id,visited_at,status').eq('expert_id', id),
    db.rpc('my_engineering_sites_v1'),
    db.rpc('technical_controls_v1'),
    readFees(),
    readOffers(),
  ]);
  if ([roles, professional, mandates, studies, missions, visits, sites, controlled].some(result => result.error)) throw new Error('Vos missions sont momentanément indisponibles.');
  return {
    userId: id, practiceName: professional.data?.practice_name ?? null, activities: (professional.data?.activities ?? []) as EngineeringActivity[],
    engineer: (roles.data ?? []).some(row => row.role === 'engineering'),
    mandates: (mandates.data ?? []) as Mandate[], studies: (studies.data ?? []) as Study[], missions: (missions.data ?? []) as ExpertMission[], visits: (visits.data ?? []) as Visit[], controlled: (controlled.data ?? []) as ControlledLot[], fees, offers,
    sites: Object.fromEntries(((sites.data ?? []) as { project_id: string; title: string | null }[]).map(site => [site.project_id, site.title ?? ''])),
  };
}

export async function answerMandate(id: string, accept: boolean): Promise<string | null> {
  const { error } = await supabaseBrowser().rpc('engineering_mandate_command', { p_action: accept ? 'accept' : 'decline', p_mandate_id: id });
  if (!error) return null;
  return error.hint === 'subscription_limit' ? error.message : 'Cette proposition ne peut plus être acceptée ou refusée.';
}

export type EngineeringTask = { id: string; site: string; siteId: string; work: string; detail: string; kind: string; due: string | null; state: string; tone: 'action' | 'waiting' | 'neutral' | 'problem'; href: string };

/** Ce que l'architecte doit faire maintenant : rien de terminé, de transmis au Client, ni d'une mission arrêtée. */
export function engineeringTasks(work: EngineeringWork, now = Date.now()): EngineeringTask[] {
  const live = new Set(work.mandates.filter(mandate => mandateLive(mandate, now)).map(mandate => mandate.id));
  const row = (item: Study | ExpertMission) => ({ id: item.id, siteId: item.project_id, site: siteName(work, item.project_id), work: item.title, due: item.due_at });
  const tasks: EngineeringTask[] = [
    ...controlTasks(work.controlled).map(task => ({ id: task.id, siteId: task.lot.projectId, site: task.lot.site, work: task.work, detail: task.lot.lot, kind: 'Contrôle', due: null, href: taskHref(task),
      ...(task.kind === 'recheck' ? { state: 'À revérifier', tone: 'waiting' as const } : { state: 'À contrôler', tone: 'action' as const }) })),
    ...work.offers.filter(needsOpinion).map(lot => ({ id: lot.lotId, siteId: lot.projectId, site: lot.site, work: lot.lot, detail: offersText(lot), kind: 'Avis sur les offres', due: null, state: 'Avis à donner', tone: 'action' as const, href: offersHref(lot) })),
    ...work.missions.filter(item => live.has(item.mandate_id) && ['to_prepare', 'in_progress'].includes(item.status)).map(item => {
      const planned = plannedVisit(work, item.id, now);
      return { ...row(item), detail: item.scope, kind: 'Contrôle', due: planned?.visited_at ?? item.due_at, href: `/app/engineering/controls#engineering-mission-${item.id}`,
        ...(planned ? { state: 'Visite prévue', tone: 'neutral' as const } : item.status === 'to_prepare' ? { state: 'À contrôler', tone: 'action' as const } : { state: 'En cours', tone: 'waiting' as const }) };
    }),
    ...work.studies.filter(item => live.has(item.mandate_id) && ['to_prepare', 'in_progress', 'changes_requested'].includes(item.status)).map(item => ({
      ...row(item), detail: item.description, kind: 'Plans et études', href: `/app/engineering/studies#engineering-study-${item.id}`,
      ...(item.status === 'changes_requested' ? { state: 'À corriger', tone: 'problem' as const } : item.status === 'to_prepare' ? { state: 'À faire', tone: 'action' as const } : { state: 'En cours', tone: 'waiting' as const }),
    })),
  ];
  return tasks.sort((a, b) => a.site.localeCompare(b.site, 'fr') || a.siteId.localeCompare(b.siteId) || (a.due ?? '9').localeCompare(b.due ?? '9'));
}
