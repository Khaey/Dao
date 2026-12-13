import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

// #619 E2 — commandes groupées sur les ouvrages, avec de vrais JWT sur la pile jetable :
// tout ou rien, idempotence, compteurs, historique par ligne, refus Client B / Artisan / gestionnaire non affecté.
test('project work items: bulk commands are atomic, idempotent, traced and owner-only', async () => {
  const url = process.env.DAO_SUPABASE_URL!, key = process.env.DAO_SUPABASE_PUBLISHABLE_KEY!, secret = process.env.DAO_SUPABASE_SECRET_KEY!;
  assert.equal(url, 'http://127.0.0.1:54321', 'Only disposable Supabase is authorized'); assert.ok(key); assert.ok(secret);
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, secret, opts); const anon = createClient(url, key, opts);
  const password = 'Wi619!' + randomUUID(); const users: Record<string, { id: string; db: any }> = {};
  for (const [name, role] of Object.entries({ owner: 'client', stranger: 'client', pro: 'contractor', manager: 'dao_reviewer' })) {
    const email = `wi619b-${name}-${randomUUID()}@example.invalid`;
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true }); assert.ifError(created.error);
    const id = created.data.user!.id;
    assert.ifError((await admin.from('profiles').insert({ user_id: id, display_name: 'Synth ' + name })).error);
    assert.ifError((await admin.from('user_roles').insert({ user_id: id, role })).error);
    const db = createClient(url, key, opts); assert.ifError((await db.auth.signInWithPassword({ email, password })).error);
    users[name] = { id, db };
  }
  const rpc = async (who: string, name: string, args: Record<string, unknown>) => users[who].db.rpc(name, args);
  const gov = await admin.from('governorates').select('id').limit(1).single(); assert.ifError(gov.error);
  const trade = await admin.from('trades').select('id').eq('code', 'general_contractor').single(); assert.ifError(trade.error);
  const catalog = await admin.from('btp_catalog_versions').select('id').eq('country_code', 'TN').eq('status', 'published').single(); assert.ifError(catalog.error);
  const works = await admin.from('btp_works').select('id').eq('catalog_version_id', catalog.data.id).eq('active', true).limit(4); assert.ifError(works.error);
  assert.ok(works.data.length >= 3);

  const project = await rpc('owner', 'create_project_draft', { p_project_type: 'renovation', p_surface_m2: null, p_desired_start_date: null, p_indicative_budget_millimes: null, p_governorate_id: gov.data.id });
  assert.ifError(project.error); const projectId = project.data.id as string;
  const lotA = await rpc('owner', 'add_project_request', { p_project_id: projectId, p_trade_id: trade.data.id, p_title: 'Lot A', p_scope: 'Sans sous-lot', p_budget_millimes: null }); assert.ifError(lotA.error);
  const lotB = await rpc('owner', 'add_project_request', { p_project_id: projectId, p_trade_id: trade.data.id, p_title: 'Lot B', p_scope: 'Avec sous-lot', p_budget_millimes: null }); assert.ifError(lotB.error);
  const before = await rpc('owner', 'native_request_sub_lots_v1', { p_request_id: lotB.data.id }); assert.ifError(before.error);
  const subs = await rpc('owner', 'replace_client_request_sub_lots_v1', { p_request_id: lotB.data.id, p_expected_request_version_id: before.data.requestVersionId, p_items: [{ title: 'Cuisine', scope: 'Créé à la main' }] });
  assert.ifError(subs.error); const subLotId = subs.data.items[0].id as string;

  const bulk = (who: string, action: string, input: Record<string, unknown>, idem: string) => rpc(who, 'project_work_item_bulk_v1', { p_action: action, p_input: input, p_idempotency_key: idem });
  const added = await bulk('owner', 'add_many', { requestId: lotA.data.id, origin: 'import', source: { kind: 'csv', name: 'lot.csv' },
    items: [{ workId: works.data[0].id, line: 2 }, { label: 'Dalle  béton', unitCode: 'm2', line: 3 }, { label: 'Pergola', subLotId: null, line: 4 }] }, 'wi619b-add-0001');
  assert.ifError(added.error); assert.deepEqual(added.data.counts, { created: 3, updated: 0, removed: 0, unchanged: 0 });
  assert.equal(added.data.items.length, 3); assert.equal(added.data.items[1].label, 'Dalle béton'); assert.equal(added.data.items[1].origin, 'import');
  const ids = added.data.createdIds as string[];
  const replay = await bulk('owner', 'add_many', { requestId: lotA.data.id, origin: 'import', source: { kind: 'csv', name: 'lot.csv' },
    items: [{ workId: works.data[0].id, line: 2 }, { label: 'Dalle  béton', unitCode: 'm2', line: 3 }, { label: 'Pergola', subLotId: null, line: 4 }] }, 'wi619b-add-0001');
  assert.ifError(replay.error); assert.deepEqual(replay.data.createdIds, ids);
  assert.equal((await bulk('owner', 'add_many', { requestId: lotA.data.id, items: [{ label: 'Autre ligne' }] }, 'wi619b-add-0001')).error?.code, '22023');
  const count = async () => (await rpc('owner', 'project_work_items_summary_v1', { p_project_id: projectId })).data.totals.items as number;
  assert.equal(await count(), 3);

  // Tout ou rien : une unité inconnue refuse tout le lot, avec le numéro de ligne.
  const bad = await bulk('owner', 'add_many', { requestId: lotA.data.id, items: [{ label: 'Valide ok' }, { label: 'Inconnue', unitCode: 'pouce' }] }, 'wi619b-add-0002');
  assert.equal(bad.error?.code, '22023'); assert.equal(bad.error?.hint, 'unknown_unit'); assert.match(String(bad.error?.details), /item:2/);
  assert.equal(await count(), 3);

  // Déplacement : sous-lot dans le lot, puis vers un autre lot (retrait + recréation tracés, ligne source citée).
  const rev = async (id: string) => (await rpc('owner', 'project_work_item_v1', { p_item_id: id })).data.revision as number;
  const moved = await bulk('owner', 'move_many', { requestId: lotB.data.id, subLotId, items: [{ itemId: ids[0], expectedRevision: await rev(ids[0]) }, { itemId: ids[1], expectedRevision: await rev(ids[1]) }] }, 'wi619b-mv-0001');
  assert.ifError(moved.error); assert.equal(moved.data.counts.created, 2); assert.equal(moved.data.counts.removed, 2);
  assert.ok(moved.data.items.every((i: any) => i.requestId === lotB.data.id && i.subLotId === subLotId));
  const lotsAfter = Object.fromEntries(moved.data.lots.map((l: any) => [l.requestId, l]));
  assert.equal(lotsAfter[lotB.data.id].itemCount, 2); assert.equal(lotsAfter[lotA.data.id].itemCount, 1);
  const stale = await bulk('owner', 'move_many', { requestId: lotA.data.id, subLotId: null, items: [{ itemId: ids[2], expectedRevision: 99 }] }, 'wi619b-mv-0002');
  assert.equal(stale.error?.code, '40001');
  const hist = await rpc('owner', 'project_work_item_history_v1', { p_item_id: ids[0] }); assert.ifError(hist.error);
  assert.deepEqual(hist.data.events.map((e: any) => e.type), ['imported', 'removed']); assert.equal(hist.data.events[1].detail.command, 'move_many');

  // Duplication puis retrait groupé (ligne retirée conservée dans l'historique).
  const dup = await bulk('owner', 'duplicate', { items: [{ itemId: ids[2] }] }, 'wi619b-dup-0001');
  assert.ifError(dup.error); assert.equal(dup.data.counts.created, 1); assert.equal(await count(), 4);
  const rm = await bulk('owner', 'remove_many', { items: [{ itemId: dup.data.createdIds[0], expectedRevision: 1 }, { itemId: ids[2], expectedRevision: await rev(ids[2]) }] }, 'wi619b-rm-0001');
  assert.ifError(rm.error); assert.equal(rm.data.counts.removed, 2); assert.equal(await count(), 2);
  assert.equal((await rpc('owner', 'project_work_item_history_v1', { p_item_id: ids[2] })).data.events.at(-1).type, 'removed');
  assert.equal((await bulk('owner', 'remove_many', { items: [{ itemId: ids[2], expectedRevision: 3 }] }, 'wi619b-rm-0002')).error?.code, '23514');

  // Mêmes refus que la commande unitaire : autre Client, Artisan, gestionnaire non affecté, anonyme.
  const live = (await rpc('owner', 'project_work_items_page_v1', { p_project_id: projectId, p_query: { limit: 1 } })).data.items[0];
  for (const who of ['stranger', 'pro', 'manager']) {
    assert.equal((await bulk(who, 'remove_many', { items: [{ itemId: live.id, expectedRevision: live.revision }] }, 'wi619b-x-' + who)).error?.code, '42501', who);
    assert.equal((await bulk(who, 'add_many', { requestId: lotA.data.id, items: [{ label: 'Intrus ici' }] }, 'wi619b-y-' + who)).error?.code, '42501', who);
  }
  assert.ok((await anon.rpc('project_work_item_bulk_v1', { p_action: 'remove_many', p_input: { items: [{ itemId: live.id, expectedRevision: live.revision }] }, p_idempotency_key: 'wi619b-anon-01' })).error);
  assert.equal(await count(), 2);
});
