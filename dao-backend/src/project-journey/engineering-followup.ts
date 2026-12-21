// Read-only presentation of the existing engineering and C8 authorities.
export type EngineeringTab = 'today' | 'decisions' | 'works' | 'planning' | 'budget' | 'proofs';
type Mandate = { id: string; kind: string; status: string; professionalName?: string; responsibility: string;
  startsAt: string; endsAt: string | null; requestId: string | null };
type Study = { id: string; mandateId: string; title: string; status: string; requestId: string | null;
  dueAt: string | null; deliverables: string[]; revisions: { revisionId: string; revisionNo: number; status: string }[] };
type Mission = { id: string; mandateId: string; title: string; status: string; requestId: string | null; dueAt: string | null };
type Finding = { id: string; position: number; result: string; observation: string | null;
  reserveIds?: string[]; evidence?: { documentId: string; name: string }[] };
type Inspection = { id: string; missionId: string; status: string; visitedAt: string | null; findings: Finding[] };
type Decision = { id: string; kind: string; title: string; detail: string | null };
export type EngineeringFollowup = { version: string; projectId: string; viewerRole: string; truncated: boolean;
  mandates: Mandate[]; studies: Study[]; missions: Mission[]; inspections: Inspection[];
  decisions: { items: Decision[] } | null };
export type EngineeringRow = { key: string; title: string; detail: string; source: 'mandate' | 'study' | 'mission' | 'decision';
  sourceId: string; requestId?: string | null; date?: string | null };
export type EngineeringGroup = { title: string; rows: EngineeringRow[] };
export type EngineeringPresentation = { groups: EngineeringGroup[]; note?: string };

const states: Record<string, string> = {
  to_prepare: 'À préparer', in_progress: 'En cours', submitted: 'Soumis', changes_requested: 'Correction demandée',
  technically_received: 'Reçu techniquement', completed: 'Terminé', conflicted: 'Conflit déclaré', recused: 'Récusé',
};
const kinds: Record<string, string> = { technical: 'Intervenant technique', coordinator: 'Coordinateur',
  local_representative: 'Représentant local' };
const findings: Record<string, string> = { satisfactory_observed: 'Observé satisfaisant',
  adverse_observation: 'Constat défavorable', to_check: 'À vérifier', not_verifiable: 'Non vérifiable',
  not_applicable: 'Sans objet' };
const join = (...values: (string | null | undefined)[]) => values.filter(Boolean).join(' · ');
const status = (value: string) => states[value] ?? 'État non renseigné';

export function isEngineeringFollowup(value: unknown, projectId: string): value is EngineeringFollowup {
  if (!value || typeof value !== 'object') return false;
  const v = value as EngineeringFollowup;
  return v.version === 'engineering_followup_v1' && v.projectId === projectId && v.viewerRole === 'client'
    && Array.isArray(v.mandates) && Array.isArray(v.studies) && Array.isArray(v.missions)
    && Array.isArray(v.inspections);
}

export function engineeringPresentation(data: EngineeringFollowup, tab: EngineeringTab, now = Date.now()): EngineeringPresentation {
  const people = new Map(data.mandates.map(m => [m.id, m]));
  const person = (id: string) => people.get(id)?.professionalName || 'Intervenant';
  const study = (s: Study): EngineeringRow => ({ key: 'study-' + s.id, title: s.title,
    detail: join(status(s.status), person(s.mandateId), ...(s.deliverables ?? [])),
    source: 'study', sourceId: s.id, requestId: s.requestId, date: s.dueAt });
  const mission = (m: Mission): EngineeringRow => ({ key: 'mission-' + m.id, title: m.title,
    detail: join(status(m.status), person(m.mandateId)), source: 'mission', sourceId: m.id,
    requestId: m.requestId, date: m.dueAt });
  const active = data.mandates.filter(m => m.status === 'active' && Date.parse(m.startsAt) <= now
    && (!m.endsAt || Date.parse(m.endsAt) > now));
  const mandate = (m: Mandate): EngineeringRow => ({ key: 'mandate-' + m.id,
    title: m.professionalName || 'Intervenant', detail: join(kinds[m.kind] ?? 'Mandat technique', m.responsibility),
    source: 'mandate', sourceId: m.id, requestId: m.requestId });
  const submitted = data.inspections.filter(i => i.status === 'submitted');
  const linked = new Set(submitted.flatMap(i => (i.findings ?? []).flatMap(f => f.reserveIds ?? [])));
  const decisions = (data.decisions?.items ?? []).filter(d => d.kind === 'reserve' && linked.has(d.id))
    .map((d): EngineeringRow => ({ key: 'decision-' + d.id, title: d.title, detail: d.detail ?? 'Réserve ouverte',
      source: 'decision', sourceId: d.id }));
  const proofRows: EngineeringRow[] = [];
  for (const s of data.studies) for (const r of s.revisions ?? []) {
    if (r.status !== 'approved') continue;
    proofRows.push({ key: 'revision-' + r.revisionId, title: s.title,
      detail: 'Document approuvé · révision ' + r.revisionNo, source: 'study', sourceId: s.id, requestId: s.requestId });
  }
  for (const i of submitted) for (const f of i.findings ?? []) {
    proofRows.push({ key: 'finding-' + f.id, title: 'Point ' + f.position + ' · ' + (findings[f.result] ?? 'Constat'),
      detail: join('Constat de l’expert', f.observation, ...(f.evidence ?? []).map(e => e.name)),
      source: 'mission', sourceId: i.missionId });
  }
  let groups: EngineeringGroup[] = [];
  let note: string | undefined;
  if (tab === 'today') groups = [
    { title: 'Intervenants actifs', rows: active.map(mandate) },
    { title: 'Études et corrections', rows: data.studies.filter(s => !['completed','technically_received'].includes(s.status)).map(study) },
    { title: 'Visites et rapports soumis', rows: submitted.map(i => ({ key: 'visit-' + i.id, title: 'Rapport de visite',
      detail: 'Soumis par l’expert', source: 'mission', sourceId: i.missionId } as EngineeringRow)) },
  ];
  if (tab === 'works') groups = [
    { title: 'Études techniques', rows: data.studies.map(study) },
    { title: 'Missions d’expertise', rows: data.missions.map(mission) },
  ];
  if (tab === 'decisions') groups = [
    { title: 'Réserves liées aux constats', rows: decisions },
    { title: 'Études soumises ou à corriger', rows: data.studies.filter(s => ['submitted','changes_requested'].includes(s.status)).map(study) },
  ];
  if (tab === 'planning') {
    const dated = [...data.studies.map(study), ...data.missions.map(mission),
      ...data.inspections.filter(i => i.visitedAt).map((i): EngineeringRow => ({
        key: 'visit-' + i.id, title: 'Visite technique', detail: i.status === 'submitted' ? 'Rapport soumis' : 'Visite prévue',
        source: 'mission', sourceId: i.missionId, date: i.visitedAt }))].filter(r => r.date && Number.isFinite(Date.parse(r.date)));
    dated.sort((a,b) => Date.parse(a.date!) - Date.parse(b.date!));
    groups = [{ title: 'Échéances et visites renseignées', rows: dated }];
  }
  if (tab === 'proofs') groups = [{ title: 'Documents et constats techniques', rows: proofRows }];
  if (tab === 'budget' && (data.mandates.length || data.studies.length || data.missions.length)) {
    note = 'Un mandat ou un constat technique ne vaut pas autorisation de paiement. Les montants restent ceux du budget du projet.';
  }
  return { groups: groups.filter(g => g.rows.length), note };
}

export function isEngineeringTab(value: string): value is EngineeringTab {
  return ['today','decisions','works','planning','budget','proofs'].includes(value);
}
