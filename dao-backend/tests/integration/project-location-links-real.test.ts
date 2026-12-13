import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

// #619 S3 — emplacement sur métrés, événements du carnet et activités natives, avec de vrais JWT sur la pile jetable :
// rattachement groupé idempotent, filtre de sous-arbre, historique append-only et AUCUNE extension de droits
// (Artisan : noms seulement et jamais les métrés ; autre Client, concurrent, gestionnaire non affecté refusés).
test('project location links: takeoff, journal and activity subjects, subtree filter and rights A/B', async () => {
  const url = process.env.DAO_SUPABASE_URL!, publishable = process.env.DAO_SUPABASE_PUBLISHABLE_KEY!, secret = process.env.DAO_SUPABASE_SECRET_KEY!;
  assert.equal(url, 'http://127.0.0.1:54321', 'Only disposable Supabase is authorized'); assert.ok(publishable); assert.ok(secret);
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, secret, opts);
  const password = 'L619s3!' + randomUUID();
  async function actor(label: string, role: string) {
    const email = `l619s3-${label}-${randomUUID()}@example.invalid`;
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true }); assert.ifError(created.error);
    const id = created.data.user!.id;
    assert.ifError((await admin.from('profiles').insert({ user_id: id, display_name: label, last_workspace: role === 'contractor' ? 'contractor' : 'client' })).error);
    assert.ifError((await admin.from('user_roles').insert({ user_id: id, role })).error);
    const db = createClient(url, publishable, opts); assert.ifError((await db.auth.signInWithPassword({ email, password })).error);
    return { id, db };
  }
  const owner = await actor('client-a', 'client'), otherClient = await actor('client-b', 'client');
  const contractor = await actor('artisan-a', 'contractor'), competitor = await actor('artisan-b', 'contractor');
  const staff = await actor('gestionnaire', 'dao_reviewer'), unassigned = await actor('non-affecte', 'dao_reviewer');
  const profile = await admin.from('contractor_profiles').insert({ user_id: contractor.id, business_name: 'Atelier attributaire', verification_status: 'verified', contractor_type: 'artisan', public_identity_status: 'approved' }).select('id').single(); assert.ifError(profile.error);
  assert.ifError((await admin.from('contractor_profiles').insert({ user_id: competitor.id, business_name: 'Atelier concurrent', verification_status: 'verified', contractor_type: 'artisan', public_identity_status: 'approved' })).error);

  // Chantier attribué (même fixture que le carnet réel) + équipe de l'Artisan attributaire.
  const project = await admin.from('projects').insert({ client_id: owner.id, initiator_id: owner.id, project_origin: 'client_marketplace' }).select('id').single(); assert.ifError(project.error);
  const projectId = project.data!.id as string;
  const gov = await admin.from('governorates').select('id').limit(1).single(); const trade = await admin.from('trades').select('id').limit(1).single();
  assert.ifError(gov.error); assert.ifError(trade.error);
  assert.ifError((await admin.from('project_versions').insert({ project_id: projectId, version_no: 1, title: 'Chantier emplacements', description: 'S3', governorate_id: gov.data!.id })).error);
  const request = await admin.from('project_requests').insert({ project_id: projectId, status: 'awarded' }).select('id').single(); assert.ifError(request.error);
  const rv = await admin.from('project_request_versions').insert({ project_id: projectId, request_id: request.data!.id, version_no: 1, trade_id: trade.data!.id, title: 'Lot attribué', scope: 'Travaux', budget_millimes: 100000 }).select('id').single(); assert.ifError(rv.error);
  assert.ifError((await admin.from('project_members').insert({ project_id: projectId, user_id: competitor.id, participation_role: 'contractor', status: 'accepted' })).error);
  assert.ifError((await admin.from('project_invitations').insert({ project_id: projectId, created_by: owner.id, expected_role: 'contractor', principal_request_id: request.data!.id, token_hash: randomUUID().replaceAll('-', '').padEnd(64, '0'), expires_at: '2099-01-01T00:00:00Z', status: 'pending' })).error);
  const bid = await admin.from('bids').insert({ project_id: projectId, contractor_id: profile.data!.id }).select('id').single(); assert.ifError(bid.error);
  const bv = await admin.from('bid_versions').insert({ bid_id: bid.data!.id, project_id: projectId, contractor_id: profile.data!.id, version_no: 1, status: 'draft', validity: 'current', expires_at: '2099-01-01' }).select('id').single(); assert.ifError(bv.error);
  const bi = await admin.from('bid_items').insert({ bid_version_id: bv.data!.id, project_id: projectId, contractor_id: profile.data!.id, request_version_id: rv.data!.id, request_id: request.data!.id, price_millimes: 100000, duration_days: 5, inclusions: 'Pose', exclusions: null }).select('id').single(); assert.ifError(bi.error);
  assert.ifError((await admin.from('bid_sub_lots').insert({ bid_version_id: bv.data!.id, bid_item_id: bi.data!.id, project_id: projectId, request_id: request.data!.id, contractor_id: profile.data!.id, node_key: randomUUID(), position: 1, title: 'Pose', scope: 'Sous-lot' })).error);
  assert.ifError((await admin.from('bid_quote_lines').insert({ bid_version_id: bv.data!.id, bid_item_id: bi.data!.id, position: 1, section: 'labor', designation: 'Pose', unit: 'm', quantity_milli: 10_000, unit_price_millimes: 1_000 })).error);
  assert.ifError((await admin.from('bid_versions').update({ status: 'submitted', submitted_at: new Date().toISOString() }).eq('id', bv.data!.id)).error);
  const award = await admin.from('awards').insert({ project_id: projectId, contractor_id: profile.data!.id, status: 'confirmed' }).select('id').single(); assert.ifError(award.error);
  const awardItem = await admin.from('award_items').insert({ award_id: award.data!.id, project_id: projectId, contractor_id: profile.data!.id, request_id: request.data!.id, bid_item_id: bi.data!.id, agreed_millimes: 100000, active: true }).select('id').single(); assert.ifError(awardItem.error);
  assert.ifError((await admin.from('review_assignments').insert({ project_id: projectId, reviewer_id: staff.id, assigned_at: new Date().toISOString() })).error);

  // Sujets : une activité native et un événement du carnet (par l'Artisan), un métré (privé).
  const activity = await contractor.db.rpc('native_execution_activity_write', { p_award_item_id: awardItem.data!.id, p_activity_id: null, p_action: 'create', p_parent_activity_id: null, p_kind: 'activity', p_title: 'Coulage dalle', p_scope: null, p_position: 1, p_planned_start: null, p_planned_end: null, p_duration_days: null, p_expected_revision: null, p_idempotency_key: randomUUID() });
  assert.ifError(activity.error); const activityId = activity.data.id as string;
  const event = await contractor.db.rpc('record_native_activity_event_v1', { p_award_item_id: awardItem.data!.id, p_native_activity_id: activityId, p_event_kind: 'progress', p_status: 'in_progress', p_percent: 30, p_work_date: null, p_title: null, p_target_date: null, p_note: 'Début', p_quote_line_id: null, p_executed_quantity_milli: null, p_quantity_unit: null, p_document_ids: [], p_idempotency_key: randomUUID() });
  assert.ifError(event.error); const eventId = event.data.id as string;
  // Métré privé : créé par le Client sur un second lot, non attribué (le prévisionnel d'un lot attribué est gelé).
  const catalog = await admin.from('btp_catalog_versions').select('id').eq('country_code', 'TN').eq('status', 'published').order('effective_from', { ascending: false }).limit(1).single(); assert.ifError(catalog.error);
  const work = await admin.from('btp_works').select('id').eq('catalog_version_id', catalog.data!.id).eq('code', 'btp_work_terrace').single(); assert.ifError(work.error);
  const draftLot = await admin.from('project_requests').insert({ project_id: projectId }).select('id').single(); assert.ifError(draftLot.error);
  const workItem = await admin.from('project_work_items').insert({ project_id: projectId, request_id: draftLot.data!.id, catalog_version_id: catalog.data!.id, work_id: work.data!.id, work_code: 'btp_work_terrace', label: 'Terrasse', unit_code: 'm2', origin: 'manual', created_by: owner.id }).select('id').single(); assert.ifError(workItem.error);
  const source = { kind: 'manual', reference: 'Mesure intégration confirmée' };
  const takeoff = await owner.db.rpc('btp_takeoff_command_v1', { p_action: 'calculate', p_input: { projectId, workId: work.data!.id, workItemId: workItem.data!.id, scopeKey: 'zone-a', label: 'Métré zone A', canonicalInputs: { length_m: { value: '10', unit: 'm', source, original: { value: '10', unit: 'm' } } } }, p_idempotency_key: 'l619s3-takeoff-1' });
  assert.ifError(takeoff.error);
  const takeoffId = takeoff.data.id as string;
  const takeoffBefore = (await admin.from('btp_takeoffs').select('scope_key,status,current_revision').eq('id', takeoffId).single()).data!;

  // Arbre (S1) : Campus › Bâtiment A › RDC, et Bâtiment B à part.
  const create = async (parentId: string | null, names: string[], key: string) => {
    const r = await owner.db.rpc('project_location_command_v1', { p_action: 'create', p_input: { projectId, parentId, names }, p_idempotency_key: key }); assert.ifError(r.error); return r.data.createdIds as string[];
  };
  const [campus] = await create(null, ['Campus'], 'l619s3-create-1');
  const [batA, batB] = await create(campus, ['Bâtiment A', 'Bâtiment B'], 'l619s3-create-2');
  const [rdc] = await create(batA, ['RDC'], 'l619s3-create-3');
  const link = (who: { db: any }, kind: string, subjectIds: string[], locationId: string | null, key: string) =>
    who.db.rpc('project_location_link_command_v1', { p_input: { projectId, kind, subjectIds, locationId }, p_idempotency_key: key });
  const read = (who: { db: any }, query: Record<string, unknown> = {}) => who.db.rpc('project_location_links_v1', { p_project_id: projectId, p_query: query });

  // Rattachement par le Client propriétaire ; idempotence ; relecture sans changement = 0 effet.
  const first = await link(owner, 'native_activity', [activityId], rdc, 'l619s3-link-1'); assert.ifError(first.error); assert.equal(first.data.affected, 1);
  assert.ifError((await link(owner, 'site_log_event', [eventId], batB, 'l619s3-link-2')).error);
  assert.ifError((await link(owner, 'takeoff', [takeoffId], rdc, 'l619s3-link-3')).error);
  const replay = await link(owner, 'native_activity', [activityId], rdc, 'l619s3-link-1'); assert.ifError(replay.error); assert.equal(replay.data.affected, 1, 'same key = same stored result');
  assert.equal((await link(owner, 'native_activity', [activityId], rdc, 'l619s3-link-4')).data.affected, 0, 'already there = no change, no event');
  assert.equal((await link(owner, 'native_activity', [activityId], batB, 'l619s3-link-1')).error?.code, '22023', 'same key, other body');
  assert.equal((await link(owner, 'technical_reserve', [randomUUID()], rdc, 'l619s3-link-5')).error?.code, 'P0002', 'unknown subject');
  assert.equal((await link(owner, 'invoice', [activityId], rdc, 'l619s3-link-6')).error?.code, '22023', 'unknown kind');

  // Lecture complète du Client : filtre de sous-arbre (Campus = tout, Bâtiment A = activité + métré, RDC idem).
  const all = await read(owner); assert.ifError(all.error); assert.equal(all.data.total, 3);
  assert.equal((await read(owner, { locationId: campus })).data.total, 3);
  assert.equal((await read(owner, { locationId: batA })).data.total, 2);
  assert.equal((await read(owner, { locationId: batB })).data.total, 1);
  assert.equal((await read(owner, { locationId: rdc, kind: 'takeoff' })).data.total, 1);
  const one = await read(owner, { locationId: rdc, kind: 'native_activity' });
  assert.deepEqual(one.data.items[0].pathNames, ['Campus', 'Bâtiment A', 'RDC']); assert.equal(one.data.items[0].locationId, rdc);
  const paged = await read(owner, { limit: 2 }); assert.equal(paged.data.items.length, 2); assert.ok(paged.data.nextCursor);
  const rest = await read(owner, { limit: 2, cursor: paged.data.nextCursor }); assert.equal(rest.data.items.length, 1); assert.equal(rest.data.nextCursor, null);

  // Droits : le gestionnaire affecté lit et rattache ; l'Artisan lit les NOMS de SES lots, jamais les métrés ni les identifiants.
  assert.equal((await read(staff)).data.total, 3);
  assert.ifError((await link(staff, 'native_activity', [activityId], batB, 'l619s3-mgr-link')).error);
  assert.ifError((await link(staff, 'native_activity', [activityId], rdc, 'l619s3-mgr-back')).error);
  const artisan = await read(contractor); assert.ifError(artisan.error);
  assert.equal(artisan.data.total, 2); assert.ok(artisan.data.items.every((i: any) => i.kind !== 'takeoff' && !('locationId' in i) && !('pathIds' in i)));
  assert.ok(artisan.data.items.every((i: any) => i.pathNames.length >= 2));
  assert.equal((await read(contractor, { kind: 'takeoff' })).data.total, 0);
  for (const who of [contractor, competitor, otherClient, unassigned]) {
    assert.equal((await link(who, 'native_activity', [activityId], batB, `l619s3-pirate-${randomUUID().slice(0, 8)}`)).error?.code, '42501', 'no write outside owner and assigned manager');
  }
  for (const who of [competitor, otherClient, unassigned]) assert.equal((await read(who)).error?.code, '42501', 'no read outside the project actors');
  const anon = createClient(url, publishable, opts);
  assert.ok((await anon.rpc('project_location_links_v1', { p_project_id: projectId, p_query: {} })).error);
  assert.equal((await owner.db.from('project_location_links').select('subject_id')).data?.length ?? 0, 0, 'no direct table access');

  // Détachement et historique append-only (pose, changements, retrait) ; le métré et son scope_key sont inchangés.
  assert.equal((await link(owner, 'native_activity', [activityId], null, 'l619s3-unlink')).data.affected, 1);
  assert.equal((await read(owner, { kind: 'native_activity' })).data.total, 0);
  const history = await admin.from('project_location_link_events').select('location_id,previous_location_id').eq('subject_id', activityId).order('created_at');
  assert.ifError(history.error); assert.equal(history.data!.length, 4);
  assert.equal(history.data![3].location_id, null); assert.equal(history.data![3].previous_location_id, rdc);
  assert.ok((await admin.from('project_location_link_events').delete().eq('subject_id', activityId)).error, 'history is append-only');
  const kept = (await admin.from('btp_takeoffs').select('scope_key,status,current_revision').eq('id', takeoffId).single()).data!;
  assert.deepEqual(kept, takeoffBefore, 'linking a takeoff never changes its scope_key, status or revision');
});
