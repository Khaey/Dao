import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

// #619 R1 — recette à 20 000 ouvrages, uniquement sur la pile Supabase jetable (jamais sur DEV).
// Vérifie la lecture paginée (F2) et les commandes groupées (E2) à grande échelle :
// aucune ligne perdue ni doublée, ordre stable, seuils de durée larges (anti-flaky).
const TOTAL = 20000, BATCH = 500;

test('project work items: 20 000 ouvrages, pages stables et temps de lecture bornés', { timeout: 600_000 }, async () => {
  const url = process.env.DAO_SUPABASE_URL!, key = process.env.DAO_SUPABASE_PUBLISHABLE_KEY!, secret = process.env.DAO_SUPABASE_SECRET_KEY!;
  assert.equal(url, 'http://127.0.0.1:54321', 'Only disposable Supabase is authorized'); assert.ok(key); assert.ok(secret);
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, secret, opts);
  const password = 'Wi619v!' + randomUUID(); const email = `wi619v-${randomUUID()}@example.invalid`;
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true }); assert.ifError(created.error);
  const id = created.data.user!.id;
  assert.ifError((await admin.from('profiles').insert({ user_id: id, display_name: 'Synth volume' })).error);
  assert.ifError((await admin.from('user_roles').insert({ user_id: id, role: 'client' })).error);
  const db = createClient(url, key, opts); assert.ifError((await db.auth.signInWithPassword({ email, password })).error);

  const gov = await admin.from('governorates').select('id').limit(1).single(); assert.ifError(gov.error);
  const trade = await admin.from('trades').select('id').eq('code', 'general_contractor').single(); assert.ifError(trade.error);
  const project = await db.rpc('create_project_draft', { p_project_type: 'renovation', p_surface_m2: null, p_desired_start_date: null, p_indicative_budget_millimes: null, p_governorate_id: gov.data.id });
  assert.ifError(project.error); const projectId = project.data.id as string;
  const lots: string[] = [];
  for (const title of ['Lot V1', 'Lot V2', 'Lot V3', 'Lot V4']) {
    const lot = await db.rpc('add_project_request', { p_project_id: projectId, p_trade_id: trade.data.id, p_title: title, p_scope: 'Volume', p_budget_millimes: null });
    assert.ifError(lot.error); lots.push(lot.data.id as string);
  }

  // Création par commandes groupées de 500 lignes (limite documentée), clés d'idempotence distinctes.
  for (let start = 0; start < TOTAL; start += BATCH) {
    const items = Array.from({ length: BATCH }, (_, i) => ({ label: `Ouvrage volume ${String(start + i).padStart(5, '0')}`, unitCode: 'm2', line: start + i + 1 }));
    const res = await db.rpc('project_work_item_bulk_v1', { p_action: 'add_many', p_input: { requestId: lots[(start / BATCH) % lots.length], origin: 'import', source: { kind: 'csv', name: 'volume.csv' }, items }, p_idempotency_key: `wi619v-add-${String(start).padStart(6, '0')}` });
    assert.ifError(res.error); assert.equal(res.data.counts.created, BATCH);
  }

  const timed = async (fn: () => PromiseLike<any>) => { const t = Date.now(); const out = await fn(); return { out, ms: Date.now() - t }; };

  const summary = await timed(() => db.rpc('project_work_items_summary_v1', { p_project_id: projectId }));
  assert.ifError(summary.out.error); assert.equal(summary.out.data.totals.items, TOTAL);
  assert.ok(summary.out.data.lots.every((l: any) => !('items' in l)));
  assert.ok(summary.ms < 5000, `synthèse ${summary.ms} ms`);

  // Parcours complet par pages de 200 : total constant, aucun doublon, aucune perte, durée par page bornée.
  const seen = new Set<string>(); let cursor: unknown = null; let pages = 0; let worst = 0;
  do {
    const page = await timed(() => db.rpc('project_work_items_page_v1', { p_project_id: projectId, p_query: { limit: 200, cursor } }));
    assert.ifError(page.out.error); assert.equal(page.out.data.total, TOTAL);
    for (const item of page.out.data.items) { assert.ok(!seen.has(item.id), 'ligne doublée'); seen.add(item.id); }
    cursor = page.out.data.nextCursor; pages += 1; worst = Math.max(worst, page.ms);
  } while (cursor && pages < 200);
  assert.equal(seen.size, TOTAL); assert.equal(pages, TOTAL / 200);
  assert.ok(worst < 3000, `page la plus lente ${worst} ms`);

  // Filtre texte et filtre par lot à grande échelle.
  const one = await timed(() => db.rpc('project_work_items_page_v1', { p_project_id: projectId, p_query: { q: 'volume 12345' } }));
  assert.ifError(one.out.error); assert.equal(one.out.data.total, 1); assert.ok(one.ms < 3000, `recherche ${one.ms} ms`);
  const byLot = await timed(() => db.rpc('project_work_items_page_v1', { p_project_id: projectId, p_query: { requestId: lots[0], limit: 200 } }));
  assert.ifError(byLot.out.error); assert.equal(byLot.out.data.total, TOTAL / lots.length); assert.ok(byLot.ms < 3000, `filtre lot ${byLot.ms} ms`);

  console.log(`R1 volume: synthèse ${summary.ms} ms, ${pages} pages, page max ${worst} ms, recherche ${one.ms} ms, filtre lot ${byLot.ms} ms`);
});
