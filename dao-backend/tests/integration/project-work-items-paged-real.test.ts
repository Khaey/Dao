import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

// #619 F2 — lecture paginée des ouvrages, avec de vrais JWT sur la pile jetable :
// mêmes occurrences et même ordre que l'instantané historique (conservé), curseur stable,
// filtres, compteurs, occurrence seule et mêmes refus que l'instantané.
test('project work items: paged read is backward compatible with the snapshot and keeps the same refusals', async () => {
  const url = process.env.DAO_SUPABASE_URL!, key = process.env.DAO_SUPABASE_PUBLISHABLE_KEY!, secret = process.env.DAO_SUPABASE_SECRET_KEY!;
  assert.equal(url, 'http://127.0.0.1:54321', 'Only disposable Supabase is authorized'); assert.ok(key); assert.ok(secret);
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, secret, opts); const anon = createClient(url, key, opts);
  const password = 'Wi619!' + randomUUID(); const users: Record<string, { id: string; db: any }> = {};
  for (const [name, role] of Object.entries({ owner: 'client', stranger: 'client', pro: 'contractor', manager: 'dao_reviewer' })) {
    const email = `wi619-${name}-${randomUUID()}@example.invalid`;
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

  const command = (input: Record<string, unknown>, idem: string) => rpc('owner', 'project_work_item_command_v1', { p_action: 'add', p_input: input, p_idempotency_key: idem });
  assert.ifError((await command({ requestId: lotA.data.id, items: works.data.slice(0, 3).map((w: any) => ({ workId: w.id })) }, 'wi619-paged-add-a')).error);
  assert.ifError((await command({ requestId: lotB.data.id, items: [{ subLotId, workId: works.data[0].id }, { subLotId, label: 'Ouvrage libre spécial' }] }, 'wi619-paged-add-b')).error);

  // Référence : l'instantané historique, inchangé.
  const snapshot = await rpc('owner', 'project_work_items_snapshot_v1', { p_project_id: projectId }); assert.ifError(snapshot.error);
  const snapshotIds = snapshot.data.lots.flatMap((l: any) => l.items.map((i: any) => i.id));
  assert.equal(snapshotIds.length, 5);

  // Synthèse : lots, sous-lots et compteurs, sans aucun ouvrage.
  const summary = await rpc('owner', 'project_work_items_summary_v1', { p_project_id: projectId }); assert.ifError(summary.error);
  assert.equal(summary.data.totals.items, 5); assert.equal(summary.data.totals.custom, 1);
  const sumLots = Object.fromEntries(summary.data.lots.map((l: any) => [l.requestId, l]));
  assert.equal(sumLots[lotA.data.id].itemCount, 3); assert.equal(sumLots[lotB.data.id].itemCount, 2);
  assert.equal(sumLots[lotB.data.id].subLots[0].itemCount, 2); assert.equal(sumLots[lotA.data.id].withoutSubLotCount, 3);
  assert.ok(summary.data.lots.every((l: any) => !('items' in l)));
  assert.deepEqual(summary.data.lots.map((l: any) => l.requestId), snapshot.data.lots.map((l: any) => l.requestId));

  // Pages de 2 : même ordre que l'instantané, curseur stable, aucune ligne perdue ni doublée.
  const paged: string[] = []; let cursor: unknown = null; let pages = 0;
  do {
    const page = await rpc('owner', 'project_work_items_page_v1', { p_project_id: projectId, p_query: { limit: 2, cursor } });
    assert.ifError(page.error); assert.equal(page.data.total, 5);
    paged.push(...page.data.items.map((i: any) => i.id)); cursor = page.data.nextCursor; pages += 1;
  } while (cursor && pages < 10);
  assert.equal(pages, 3); assert.deepEqual(paged, snapshotIds);

  // Filtres : lot, sans sous-lot, texte (échappement des jokers), limites refusées.
  const onlyB = await rpc('owner', 'project_work_items_page_v1', { p_project_id: projectId, p_query: { requestId: lotB.data.id } });
  assert.ifError(onlyB.error); assert.equal(onlyB.data.total, 2); assert.ok(onlyB.data.items.every((i: any) => i.subLotId === subLotId && i.subLotCurrent));
  const noSub = await rpc('owner', 'project_work_items_page_v1', { p_project_id: projectId, p_query: { subLotId: 'none' } });
  assert.ifError(noSub.error); assert.equal(noSub.data.total, 3);
  const text = await rpc('owner', 'project_work_items_page_v1', { p_project_id: projectId, p_query: { q: 'libre spé' } });
  assert.ifError(text.error); assert.equal(text.data.total, 1); assert.equal(text.data.items[0].custom, true);
  const joker = await rpc('owner', 'project_work_items_page_v1', { p_project_id: projectId, p_query: { q: '%' } });
  assert.ifError(joker.error); assert.equal(joker.data.total, 0);
  assert.equal((await rpc('owner', 'project_work_items_page_v1', { p_project_id: projectId, p_query: { limit: 501 } })).error?.code, '22023');

  // Occurrence seule, identique à sa ligne de l'instantané.
  const first = snapshot.data.lots[0].items[0];
  const one = await rpc('owner', 'project_work_item_v1', { p_item_id: first.id }); assert.ifError(one.error);
  assert.equal(one.data.id, first.id); assert.equal(one.data.label, first.label); assert.equal(one.data.revision, first.revision);

  // Mêmes refus que l'instantané : autre Client, Artisan, gestionnaire non affecté, anonyme.
  for (const who of ['stranger', 'pro', 'manager']) {
    const legacy = await rpc(who, 'project_work_items_snapshot_v1', { p_project_id: projectId });
    const sum = await rpc(who, 'project_work_items_summary_v1', { p_project_id: projectId });
    const page = await rpc(who, 'project_work_items_page_v1', { p_project_id: projectId, p_query: {} });
    const item = await rpc(who, 'project_work_item_v1', { p_item_id: first.id });
    assert.equal(sum.error?.code, legacy.error?.code, `${who} summary`);
    assert.equal(page.error?.code, legacy.error?.code, `${who} page`);
    assert.equal(item.error?.code, legacy.error?.code, `${who} item`);
    if (who !== 'manager') assert.equal(legacy.error?.code, '42501', `${who} refused`);
  }
  assert.ok((await anon.rpc('project_work_items_summary_v1', { p_project_id: projectId })).error);
  assert.ok((await anon.rpc('project_work_items_page_v1', { p_project_id: projectId, p_query: {} })).error);
  assert.ok((await anon.rpc('project_work_item_v1', { p_item_id: first.id })).error);
});
