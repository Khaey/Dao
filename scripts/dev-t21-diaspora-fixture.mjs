// Protected, idempotent T21 fixture. Run only from the DEV environment workflow.
// Auth administration is limited to creating the six synthetic identities.
// All project and engineering writes use normal authenticated RPCs.
import { appendFileSync } from 'node:fs';

const marker = 'dao_t21_diaspora_v1';
const title = 'TEST DEV — T21 Diaspora';
const description = 'DAO synthetic fixture ' + marker + '. No commercial publication or real contacts.';
const expectedUrl = 'https://nmbpjdltirotoifwuzat.supabase.co';
const identities = {
  client: ['client', 'client'], architect: ['architect', 'contractor'],
  coordinator: ['coordinator', 'contractor'], local: ['local', 'client'],
  expert: ['expert', 'contractor'], outsider: ['outsider', 'client'],
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function required(name) {
  const v = process.env[name];
  if (!v) throw Error('Missing protected configuration: ' + name);
  return v;
}
function config() {
  const url = required('DAO_SUPABASE_URL').replace(/\/$/, '');
  if (process.env.DAO_FIXTURE_TARGET !== 'dev' || url !== expectedUrl)
    throw Error('Refused: target must be the approved DEV project');
  return { url, pub: required('DAO_SUPABASE_PUBLISHABLE_KEY'),
    service: required('DAO_SUPABASE_SECRET_KEY'),
    clientPassword: required('DAO_TEST_CLIENT_PASSWORD'),
    contractorPassword: required('DAO_TEST_CONTRACTOR_PASSWORD') };
}
export function fixtureEmail(role) {
  if (!Object.hasOwn(identities, role)) throw Error('Unknown fixture role');
  return 'dao-t21-' + identities[role][0] + '@fixtures.invalid';
}
export function fixturePassword(role) {
  if (!Object.hasOwn(identities, role)) throw Error('Unknown fixture role');
  return required(identities[role][1] === 'client' ? 'DAO_TEST_CLIENT_PASSWORD' : 'DAO_TEST_CONTRACTOR_PASSWORD');
}
async function request(c, path, { token, service = false, method = 'GET', body } = {}) {
  const key = service ? c.service : c.pub;
  const response = await fetch(c.url + path, { method,
    headers: { apikey: key, Authorization: 'Bearer ' + (token || key), 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  let data = null;
  try { const t = await response.text(); if (t) data = JSON.parse(t); } catch { throw Error('Invalid DEV response'); }
  if (!response.ok) {
    const err = Error('DEV request failed: ' + method + ' ' + path.split('?')[0] + ' (' + response.status + ')');
    err.code = data?.code || String(response.status);
    throw err;
  }
  return data;
}
async function authUsers(c) {
  const users = [];
  for (let page = 1; page <= 100; page++) {
    const data = await request(c, '/auth/v1/admin/users?page=' + page + '&per_page=1000', { service: true });
    if (!Array.isArray(data?.users)) throw Error('Invalid Auth user list');
    users.push(...data.users);
    if (data.users.length < 1000) return users;
  }
  throw Error('Auth user inventory exceeds safety limit');
}
async function adminRows(c, table, filter) {
  return request(c, '/rest/v1/' + table + '?' + filter, { service: true });
}
async function ensureIdentity(c, role, users) {
  const email = fixtureEmail(role), expectedRole = identities[role][1];
  const matches = users.filter(u => String(u.email || '').toLowerCase() === email);
  if (matches.length > 1) throw Error('Duplicate fixture identity: ' + role);
  let user = matches[0];
  if (user && user.app_metadata?.dao_fixture !== marker) throw Error('Identity collision: ' + role);
  if (!user) {
    const created = await request(c, '/auth/v1/admin/users', { service: true, method: 'POST',
      body: { email, password: fixturePassword(role), email_confirm: true, app_metadata: { dao_fixture: marker } } });
    user = created?.user || created;
    if (!uuid.test(user?.id || '') || user.app_metadata?.dao_fixture !== marker)
      throw Error('Invalid created fixture identity: ' + role);
  }
  const login = await request(c, '/auth/v1/token?grant_type=password', {
    method: 'POST', body: { email, password: fixturePassword(role) } });
  if (!login?.access_token || login.user?.id !== user.id) throw Error('Fixture login failed: ' + role);
  const roles = await adminRows(c, 'user_roles', 'user_id=eq.' + user.id + '&select=role');
  if (!Array.isArray(roles) || roles.some(r => r.role !== expectedRole)) throw Error('Unexpected fixture role: ' + role);
  if (!roles.length) await request(c, '/rest/v1/user_roles', { service: true, method: 'POST',
    body: { user_id: user.id, role: expectedRole } });
  const profiles = await adminRows(c, 'profiles', 'user_id=eq.' + user.id + '&select=user_id');
  if (!profiles.length) await request(c, '/rest/v1/profiles', { service: true, method: 'POST',
    body: { user_id: user.id, display_name: 'TEST DEV T21 ' + role } });
  return { id: user.id, token: login.access_token };
}
async function rpc(c, actor, name, args) {
  return request(c, '/rest/v1/rpc/' + name, { token: actor.token, method: 'POST', body: args });
}
async function read(c, actor, table, filter) {
  return request(c, '/rest/v1/' + table + '?' + filter, { token: actor.token });
}
function one(rows, label) {
  if (!Array.isArray(rows) || rows.length > 1) throw Error('Ambiguous fixture: ' + label);
  return rows[0] || null;
}
async function expectDenied(c, actor, name, args) {
  try { await rpc(c, actor, name, args); }
  catch (e) { if (e.code === '42501') return; throw e; }
  throw Error('Unexpected permission granted: ' + name);
}
async function main() {
  const c = config(), users = await authUsers(c), actors = {};
  for (const role of Object.keys(identities)) actors[role] = await ensureIdentity(c, role, users);
  for (const [role, specialty] of [['architect','architecture'], ['coordinator','coordination'], ['expert','structure']]) {
    const existing = one(await read(c, actors[role], 'engineering_qualifications',
      'user_id=eq.' + actors[role].id + '&specialty=eq.' + specialty + '&select=id,review_status'), role + ' qualification');
    if (!existing) await rpc(c, actors[role], 'engineering_qualification_command', {
      p_action: 'declare', p_user_id: actors[role].id, p_specialty: specialty, p_label: 'TEST DEV T21 — déclaration synthétique' });
    else if (existing.review_status !== 'declared') throw Error('Unexpected qualification review state: ' + role);
  }
  const client = actors.client;
  const version = one(await read(c, client, 'project_versions',
    'select=project_id,title,description,projects!inner(id,client_id,status)&title=eq.' + encodeURIComponent(title) +
    '&projects.client_id=eq.' + client.id), 'project');
  let project;
  if (version) {
    if (version.description !== description || version.projects?.status !== 'draft')
      throw Error('Existing project does not match the dedicated draft fixture');
    project = version.project_id;
  } else {
    const gov = one(await read(c, client, 'governorates', 'name_fr=eq.Sousse&select=id'), 'governorate');
    if (!gov) throw Error('Sousse governorate unavailable');
    const created = await rpc(c, client, 'create_collaborative_project', {
      p_origin: 'client_existing_team', p_title: title, p_description: description, p_governorate_id: gov.id,
      p_delegation_id: null, p_locality_id: null, p_stage: 'not_started', p_payment_status: 'not_set' });
    project = (Array.isArray(created) ? created[0] : created)?.id;
  }
  if (!uuid.test(project || '')) throw Error('Invalid fixture project id');
  async function mandate(role, action, responsibility, capabilities) {
    let m = one(await read(c, client, 'engineering_mandates', 'project_id=eq.' + project +
      '&professional_id=eq.' + actors[role].id + '&select=id,status,mandate_kind,responsibility,capabilities'), role + ' mandate');
    if (!m) {
      const id = await rpc(c, client, 'engineering_mandate_command', { p_action: action,
        p_project_id: project, p_professional_id: actors[role].id, p_responsibility: responsibility,
        p_capabilities: capabilities });
      m = { id, status: 'proposed' };
    }
    if (m.status === 'proposed') await rpc(c, actors[role], 'engineering_mandate_command', { p_action: 'accept', p_mandate_id: m.id });
    else if (m.status !== 'active') throw Error('Unexpected mandate state: ' + role);
    return m.id;
  }
  const studyMandate = await mandate('architect','propose','Architecture du chantier',['submit_study']);
  await mandate('coordinator','propose_coordinator','Coordination locale',['propose_schedule']);
  await mandate('local','propose_local_representative','Représentation du Client',['submit_observation']);
  const expertMandate = await mandate('expert','propose','Contrôle indépendant',['inspect']);
  const key = suffix => marker + '-' + suffix;
  const study = await rpc(c, client, 'engineering_study_command', { p_action: 'create',
    p_input: { mandate_id: studyMandate, study_type: 'architecture', title: 'Étude diaspora',
      description: 'Plans du dossier synthétique', expected_deliverables: ['Plan'], due_at: '2030-01-02T12:00:00Z' },
    p_idempotency_key: key('study-create') });
  for (const action of ['start','submit']) await rpc(c, actors.architect, 'engineering_study_command', {
    p_action: action, p_input: { study_id: study }, p_idempotency_key: key('study-' + action) });
  await rpc(c, client, 'engineering_study_command', { p_action: 'request_changes',
    p_input: { study_id: study, note: 'Préciser le plan synthétique' }, p_idempotency_key: key('study-correction') });
  const mission = await rpc(c, client, 'engineering_expert_command', { p_action: 'create',
    p_input: { mandate_id: expertMandate, mission_type: 'technical_opinion', title: 'Contrôle diaspora',
      scope: 'Périmètre synthétique', points_to_examine: ['Point visible'], evidence_required: [],
      expected_result: 'Rapport', due_at: '2030-01-03T12:00:00Z' }, p_idempotency_key: key('mission-create') });
  await rpc(c, actors.expert, 'engineering_expert_command', { p_action: 'start',
    p_input: { mission_id: mission }, p_idempotency_key: key('mission-start') });
  const template = await rpc(c, client, 'engineering_checklist_create', {
    p_project_id: project, p_family: 'structure', p_title: 'Contrôle T21', p_source_template_id: null,
    p_points: [{ description: 'Point visible', observation_method: 'Observation visuelle' }],
    p_idempotency_key: key('checklist') });
  const visit = await rpc(c, actors.expert, 'engineering_inspection_command', { p_action: 'create',
    p_input: { mission_id: mission, template_id: template, visited_at: '2026-12-15T12:00:00Z' },
    p_idempotency_key: key('visit-create') });
  await rpc(c, actors.expert, 'engineering_inspection_command', { p_action: 'record_point',
    p_input: { inspection_id: visit, position: 1, result: 'adverse_observation', observation: 'Écart synthétique' },
    p_idempotency_key: key('visit-point') });
  await rpc(c, actors.expert, 'engineering_inspection_command', { p_action: 'submit',
    p_input: { inspection_id: visit, limits: 'Inspection visuelle' }, p_idempotency_key: key('visit-submit') });
  const projection = await rpc(c, client, 'engineering_followup_v1', { p_project_id: project, p_limit: 100 });
  if (projection?.viewerRole !== 'client' || !projection.mandates?.length ||
      !projection.studies?.length || !projection.missions?.length || !projection.inspections?.length)
    throw Error('Incomplete client projection');
  await expectDenied(c, actors.outsider, 'engineering_followup_v1', { p_project_id: project, p_limit: 100 });
  await expectDenied(c, actors.local, 'engineering_mandate_command', { p_action: 'propose',
    p_project_id: project, p_professional_id: actors.expert.id, p_responsibility: 'TEST refusal',
    p_capabilities: ['inspect'] });
  await expectDenied(c, actors.local, 'engineering_study_command', { p_action: 'request_changes',
    p_input: { study_id: study, note: 'TEST refusal' }, p_idempotency_key: key('denied-local') });
  console.log('T21_FIXTURE project_id=' + project + ' identities=6 projection=PASS outsider=42501 local_limits=42501');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT,
    'project_id=' + project + '\nmission_id=' + mission + '\n');
}
if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
  main().catch(e => { console.error('T21_FIXTURE_FAILED ' + e.message); process.exitCode = 1; });
}
