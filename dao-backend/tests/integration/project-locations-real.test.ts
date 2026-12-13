import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

// #619 S1 — emplacements d'un chantier avec de vrais JWT sur la pile jetable : arbre sans limite de niveaux,
// déplacement de sous-arbre, retrait tracé, idempotence, classement des ouvrages, filtre `locationId`
// rétrocompatible, instantané publié sans identifiant, et AUCUNE extension de droits par l'axe spatial
// (autre Client, Artisan, gestionnaire non affecté refusés ; gestionnaire affecté écrit l'arbre mais ne classe pas).
test('project locations: tree commands, work item filter, publication snapshot and rights A/B', async () => {
  const url = process.env.DAO_SUPABASE_URL!, key = process.env.DAO_SUPABASE_PUBLISHABLE_KEY!, secret = process.env.DAO_SUPABASE_SECRET_KEY!;
  assert.equal(url, 'http://127.0.0.1:54321', 'Only disposable Supabase is authorized'); assert.ok(key); assert.ok(secret);
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, secret, opts); const anon = createClient(url, key, opts);
  const password = 'Wi619s1!' + randomUUID(); const users: Record<string, { id: string; db: any }> = {};
  for (const [name, role] of Object.entries({ owner: 'client', stranger: 'client', pro: 'contractor', manager: 'dao_reviewer', other: 'dao_reviewer' })) {
    const email = `loc619-${name}-${randomUUID()}@example.invalid`;
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true }); assert.ifError(created.error);
    const id = created.data.user!.id;
    assert.ifError((await admin.from('profiles').insert({ user_id: id, display_name: 'Synth ' + name })).error);
    assert.ifError((await admin.from('user_roles').insert({ user_id: id, role })).error);
    const db = createClient(url, key, opts); assert.ifError((await db.auth.signInWithPassword({ email, password })).error);
    users[name] = { id, db };
  }
  const rpc = (who: string, name: string, args: Record<string, unknown>) => users[who].db.rpc(name, args);
  const gov = await admin.from('governorates').select('id').limit(1).single(); assert.ifError(gov.error);
  const trade = await admin.from('trades').select('id').eq('code', 'general_contractor').single(); assert.ifError(trade.error);

  const project = await rpc('owner', 'create_project_draft', { p_project_type: 'construction', p_surface_m2: null, p_desired_start_date: null, p_indicative_budget_millimes: null, p_governorate_id: gov.data.id });
  assert.ifError(project.error); const projectId = project.data.id as string;
  assert.ifError((await admin.from('review_assignments').insert({ project_id: projectId, reviewer_id: users.manager.id, assigned_at: new Date().toISOString() })).error);
  const lotA = await rpc('owner', 'add_project_request', { p_project_id: projectId, p_trade_id: trade.data.id, p_title: 'Gros œuvre', p_scope: 'Bâtiments', p_budget_millimes: null }); assert.ifError(lotA.error);
  const lotB = await rpc('owner', 'add_project_request', { p_project_id: projectId, p_trade_id: trade.data.id, p_title: 'Second lot', p_scope: 'Autre', p_budget_millimes: null }); assert.ifError(lotB.error);
  const add = (request: string, labels: string[], idem: string) => rpc('owner', 'project_work_item_command_v1', { p_action: 'add', p_input: { requestId: request, items: labels.map(label => ({ label })) }, p_idempotency_key: idem });
  assert.ifError((await add(lotA.data.id, ['Dalle', 'Mur', 'Poteau', 'Poutre'], 'loc619-add-a')).error);
  assert.ifError((await add(lotB.data.id, ['Peinture', 'Carrelage'], 'loc619-add-b')).error);
  const page = async (who: string, query: Record<string, unknown> = {}) => rpc(who, 'project_work_items_page_v1', { p_project_id: projectId, p_query: query });
  const all = await page('owner'); assert.ifError(all.error); assert.equal(all.data.total, 6);
  const item = (label: string) => all.data.items.find((i: any) => i.label === label).id as string;
  assert.ok(all.data.items.every((i: any) => i.locationId === null), 'items start unlocated (axis is optional)');

  const cmd = (who: string, action: string, input: Record<string, unknown>, idem: string) => rpc(who, 'project_location_command_v1', { p_action: action, p_input: input, p_idempotency_key: idem });
  const create = async (who: string, parentId: string | null, names: string[], idem: string) => {
    const r = await cmd(who, 'create', { projectId, parentId, names }, idem); assert.ifError(r.error); return r.data.createdIds as string[];
  };
  // Hiérarchie générique : site → bâtiments → niveau → espaces, puis 8 niveaux de plus (aucune limite à 4).
  const [site] = await create('owner', null, ['Campus'], 'loc619-create-site');
  const [batA, batB] = await create('owner', site, ['Bâtiment A', 'Bâtiment B'], 'loc619-create-bats');
  const [rdc] = await create('owner', batA, ['RDC'], 'loc619-create-rdc');
  const [salle1, salle2] = await create('owner', rdc, ['Salle 1', 'Salle 2'], 'loc619-create-salles');
  let deepParent = salle2; for (let i = 0; i < 8; i++) [deepParent] = await create('owner', deepParent, ['Niveau profond ' + i], 'loc619-deep-' + i);
  const tree = await rpc('owner', 'project_locations_v1', { p_project_id: projectId, p_query: {} }); assert.ifError(tree.error);
  assert.equal(tree.data.canEdit, true); assert.equal(tree.data.canAssign, true);
  assert.deepEqual(tree.data.children.map((c: any) => c.name), ['Campus']); assert.equal(tree.data.children[0].childCount, 2);
  assert.equal(tree.data.levels[0].label, 'Site'); assert.equal(tree.data.totals.locations, 1 + 2 + 1 + 2 + 8);

  // Idempotence : même clé, même corps = même résultat sans doublon ; même clé, autre corps refusée.
  const again = await cmd('owner', 'create', { projectId, parentId: rdc, names: ['Salle 1', 'Salle 2'] }, 'loc619-create-salles'); assert.ifError(again.error);
  assert.deepEqual(again.data.createdIds, [salle1, salle2]);
  assert.equal((await cmd('owner', 'create', { projectId, parentId: rdc, names: ['Autre'] }, 'loc619-create-salles')).error?.code, '22023');
  assert.equal((await rpc('owner', 'project_locations_v1', { p_project_id: projectId, p_query: {} })).data.totals.locations, 14);

  // Classement des ouvrages (Client propriétaire) et filtre de sous-arbre rétrocompatible.
  assert.ifError((await cmd('owner', 'assign_items', { projectId, locationId: salle1, itemIds: [item('Dalle'), item('Mur')] }, 'loc619-assign-1')).error);
  assert.ifError((await cmd('owner', 'assign_items', { projectId, locationId: batB, itemIds: [item('Peinture')] }, 'loc619-assign-2')).error);
  assert.ifError((await cmd('owner', 'assign_items', { projectId, locationId: rdc, itemIds: [item('Poteau')] }, 'loc619-assign-3')).error);
  const total = async (locationId: string) => (await page('owner', { locationId })).data.total;
  assert.equal(await total(site), 4); assert.equal(await total(batA), 3); assert.equal(await total(rdc), 3); assert.equal(await total(salle1), 2);
  assert.equal(await total(salle2), 0); assert.equal(await total('none'), 2);
  assert.equal((await page('owner', { locationId: 'pas-un-uuid' })).error?.code, '22P02');
  assert.equal((await page('owner')).data.total, 6, 'sans clé locationId la lecture est inchangée');
  const kids = await rpc('owner', 'project_locations_v1', { p_project_id: projectId, p_query: { parentId: site } });
  const byName = Object.fromEntries(kids.data.children.map((c: any) => [c.name, c]));
  assert.equal(byName['Bâtiment A'].subtreeItemCount, 3); assert.equal(byName['Bâtiment B'].subtreeItemCount, 1);
  assert.equal(kids.data.parent.name, 'Campus');
  const search = await rpc('owner', 'project_locations_v1', { p_project_id: projectId, p_query: { q: 'salle 1' } });
  assert.deepEqual(search.data.matches[0].pathNames, ['Campus', 'Bâtiment A', 'RDC', 'Salle 1']);

  // Déplacement d'un sous-arbre : chemins réécrits, ouvrages suivent ; cycle et révision périmée refusés.
  const rdcRev = (await rpc('owner', 'project_locations_v1', { p_project_id: projectId, p_query: { parentId: batA } })).data.children[0].revision;
  assert.equal((await cmd('owner', 'move', { locationId: batA, expectedRevision: 1, parentId: salle1 }, 'loc619-move-cycle')).error?.code, '22023');
  const moved = await cmd('owner', 'move', { locationId: rdc, expectedRevision: rdcRev, parentId: batB }, 'loc619-move-1'); assert.ifError(moved.error);
  assert.equal(moved.data.affected, 11);
  assert.equal(await total(batA), 0); assert.equal(await total(batB), 4);
  assert.equal((await cmd('owner', 'rename', { locationId: rdc, expectedRevision: rdcRev, name: 'Rez-de-chaussée' }, 'loc619-rename-stale')).error?.code, '40001');
  assert.ifError((await cmd('owner', 'rename', { locationId: rdc, expectedRevision: rdcRev + 1, name: 'Rez-de-chaussée' }, 'loc619-rename-1')).error);
  assert.deepEqual((await rpc('owner', 'project_locations_v1', { p_project_id: projectId, p_query: { q: 'salle 1' } })).data.matches[0].pathNames, ['Campus', 'Bâtiment B', 'Rez-de-chaussée', 'Salle 1']);
  assert.ifError((await cmd('owner', 'rename_level', { projectId, depth: 1, label: 'Aile' }, 'loc619-level-1')).error);
  assert.equal((await rpc('owner', 'project_locations_v1', { p_project_id: projectId, p_query: {} })).data.levels[1].label, 'Aile');
  // Réordonnancement : l'ordre doit couvrir exactement les enfants actifs.
  assert.ifError((await cmd('owner', 'reorder', { projectId, parentId: site, orderedIds: [batB, batA] }, 'loc619-reorder-1')).error);
  assert.deepEqual((await rpc('owner', 'project_locations_v1', { p_project_id: projectId, p_query: { parentId: site } })).data.children.map((c: any) => c.name), ['Bâtiment B', 'Bâtiment A']);
  assert.equal((await cmd('owner', 'reorder', { projectId, parentId: site, orderedIds: [batB] }, 'loc619-reorder-bad')).error?.code, '40001');

  // Droits : aucune extension par l'axe spatial. Lecture refusée à l'autre Client, l'Artisan, le gestionnaire non affecté et l'anonyme.
  for (const who of ['stranger', 'pro', 'other']) {
    assert.equal((await rpc(who, 'project_locations_v1', { p_project_id: projectId, p_query: {} })).error?.code, '42501', `${who} read`);
    assert.equal((await rpc(who, 'project_location_history_v1', { p_location_id: batA })).error?.code, '42501', `${who} history`);
    assert.equal((await cmd(who, 'create', { projectId, names: ['Intrus'] }, `loc619-intrus-${who}`)).error?.code, '42501', `${who} create`);
    assert.equal((await cmd(who, 'rename', { locationId: batA, expectedRevision: 1, name: 'Hack' }, `loc619-hack-${who}`)).error?.code, '42501', `${who} rename`);
    assert.equal((await cmd(who, 'assign_items', { projectId, locationId: batA, itemIds: [item('Mur')] }, `loc619-asg-${who}`)).error?.code, '42501', `${who} assign`);
    assert.equal((await page(who, { locationId: site })).error?.code, '42501', `${who} filtered page`);
    assert.equal((await users[who].db.from('project_locations').select('id')).data?.length ?? 0, 0, `${who} direct table`);
  }
  assert.ok((await anon.rpc('project_locations_v1', { p_project_id: projectId, p_query: {} })).error);
  // Gestionnaire affecté : lit et écrit l'arbre, mais le classement des ouvrages reste au Client propriétaire.
  const mt = await rpc('manager', 'project_locations_v1', { p_project_id: projectId, p_query: {} }); assert.ifError(mt.error);
  assert.equal(mt.data.canEdit, true); assert.equal(mt.data.canAssign, false);
  assert.ifError((await cmd('manager', 'create', { projectId, parentId: site, names: ['Bâtiment C'] }, 'loc619-mgr-create')).error);
  assert.equal((await cmd('manager', 'assign_items', { projectId, locationId: batA, itemIds: [item('Mur')] }, 'loc619-mgr-assign')).error?.code, '42501');

  // Retrait tracé : jamais d'effacement ; les ouvrages gardent leur rattachement ; l'historique reste lisible.
  const salle2Rev = (await rpc('owner', 'project_locations_v1', { p_project_id: projectId, p_query: { parentId: rdc } })).data.children.find((c: any) => c.id === salle2).revision;
  const retired = await cmd('owner', 'retire', { locationId: salle2, expectedRevision: salle2Rev }, 'loc619-retire-1'); assert.ifError(retired.error);
  assert.equal(retired.data.affected, 9);
  assert.equal((await rpc('owner', 'project_locations_v1', { p_project_id: projectId, p_query: { parentId: rdc } })).data.children.length, 1);
  assert.equal((await rpc('owner', 'project_locations_v1', { p_project_id: projectId, p_query: { parentId: rdc, includeRetired: true } })).data.children.length, 2);
  assert.equal((await cmd('owner', 'move', { locationId: salle2, expectedRevision: salle2Rev + 1, parentId: batA }, 'loc619-move-retired')).error?.code, '23514');
  const hist = await rpc('owner', 'project_location_history_v1', { p_location_id: salle2 }); assert.ifError(hist.error);
  assert.deepEqual(hist.data.events.map((e: any) => e.type), ['created', 'retired']);
  assert.ok((await admin.from('project_location_events').update({ detail: {} }).eq('location_id', salle2)).error, 'history is append-only');
  assert.ok((await admin.from('project_locations').delete().eq('id', salle2)).error, 'no physical delete');

  // Instantané publié : noms du chemin seulement pour les ouvrages classés, jamais d'identifiant ; lot ensuite figé.
  const pv = await admin.from('project_versions').select('id').eq('project_id', projectId).order('version_no', { ascending: false }).limit(1).single(); assert.ifError(pv.error);
  const latest = (await admin.from('project_request_versions').select('id').eq('request_id', lotA.data.id).order('version_no', { ascending: false }).limit(1).single()).data!.id;
  const pub = await admin.from('publications').insert({ project_id: projectId, project_version_id: pv.data.id, visibility: 'public', safe_title: 'Test 619 S1', safe_description: 'test', governorate_id: gov.data.id, project_type: 'construction' }).select('id').single(); assert.ifError(pub.error);
  const pr = await admin.from('publication_requests').insert({ publication_id: pub.data.id, request_version_id: latest, trade_id: trade.data.id, safe_title: 'Gros œuvre', safe_scope: 'test' }).select('works_scope').single(); assert.ifError(pr.error);
  const located = pr.data!.works_scope.find((w: any) => w.label === 'Dalle');
  assert.deepEqual(located.location, ['Campus', 'Bâtiment B', 'Rez-de-chaussée', 'Salle 1']);
  assert.ok(!JSON.stringify(pr.data!.works_scope).includes(salle1), 'no location id in the commercial snapshot');
  const unlocated = pr.data!.works_scope.find((w: any) => w.label === 'Poutre');
  assert.deepEqual(Object.keys(unlocated).sort(), ['custom', 'id', 'label', 'subLotId', 'toConfirm', 'unitCode', 'workCode']);
  const locked = await cmd('owner', 'assign_items', { projectId, locationId: batB, itemIds: [item('Poutre')] }, 'loc619-assign-locked');
  assert.equal(locked.error?.code, '23514'); assert.match(String(locked.error?.hint), /work_items_locked:published/);
});
