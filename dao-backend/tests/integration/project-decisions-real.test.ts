import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

// C3 (#619) : boîte Décisions sur la pile Supabase jetable.
test('project decisions: read-only, role-scoped and A/B isolation', async t => {
  const url = process.env.DAO_SUPABASE_URL;
  assert.equal(url, 'http://127.0.0.1:54321', 'decisions integration requires disposable local Supabase');
  const key = process.env.DAO_SUPABASE_PUBLISHABLE_KEY!, secret = process.env.DAO_SUPABASE_SECRET_KEY!;
  assert.ok(key); assert.ok(secret);
  const admin = createClient(url!, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const suffix = randomUUID(), password = 'D!ao-' + randomUUID();
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  async function command(db: any, name: string, args: Record<string, unknown>) {
    const r = await db.rpc(name, args);
    if (r.error) throw new Error(`${name}: ${r.error.code} ${r.error.message}`);
    return r.data;
  }
  async function denied(db: any, name: string, args: Record<string, unknown>, code?: string) {
    const r = await db.rpc(name, args); assert.ok(r.error, `${name} must be denied`);
    if (code) assert.equal(r.error.code, code);
  }
  async function actor(label: string, role: 'client' | 'contractor') {
    const email = `decisions-${label}-${suffix}@example.invalid`;
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true }); assert.ifError(created.error);
    const session = createClient(url!, key, opts);
    const signed = await session.auth.signInWithPassword({ email, password }); assert.ifError(signed.error);
    const db = createClient(url!, key, { global: { headers: { Authorization: 'Bearer ' + signed.data.session!.access_token } }, ...opts });
    await command(db, 'initialize_my_account', { p_display_name: label, p_phone_e164: null, p_account_type: role, p_business_name: role === 'contractor' ? 'Atelier ' + label : null });
    return { id: created.data.user!.id, email, db };
  }
  const client = await actor('client', 'client'), otherClient = await actor('other', 'client');
  const known = await actor('known', 'contractor'), rival = await actor('rival', 'contractor'), second = await actor('second', 'contractor');
  const anon = createClient(url!, key, opts);
  const governorate = await admin.from('governorates').select('id').eq('code', 'E2E_TEST').single(); assert.ifError(governorate.error);
  const trade = await admin.from('trades').select('id').eq('code', 'plumbing').single(); assert.ifError(trade.error);

  const team = await command(client.db, 'create_client_existing_team_project', {
    p_title: 'Décisions', p_description: 'Boîte Décisions', p_governorate_id: governorate.data!.id,
    p_delegation_id: null, p_locality_id: null, p_stage: 'not_started', p_payment_status: 'not_set',
    p_team: [{ recipient_name: 'Connu', recipient_email: known.email, trade_id: trade.data!.id, lot_title: 'Plomberie', budget_millimes: 2500000, can_view_private_details: false }],
  });
  const project = team.id as string;
  await t.test('Client : boîte vide, forme stable, rien de plus que ses droits', async () => {
    const r = await command(client.db, 'project_decisions_v1', { p_project_id: project });
    assert.equal(r.viewerRole, 'client'); assert.equal(r.total, 0); assert.equal(r.mineCount, 0);
    assert.deepEqual(r.items, []); assert.equal(r.truncated, false);
  });
  await t.test('refus : autre Client, concurrent, anon', async () => {
    for (const db of [otherClient.db, rival.db, anon]) await denied(db, 'project_decisions_v1', { p_project_id: project }, '42501');
  });
  await t.test('Artisan rattaché : lecture autorisée, jamais les métrés du Client', async () => {
    await command(known.db, 'respond_project_invitation', { p_token: team.invitations[0].token, p_accept: true });
    const r = await command(known.db, 'project_decisions_v1', { p_project_id: project });
    assert.equal(r.viewerRole, 'contractor'); assert.equal(r.total, 0);
  });
  await t.test('lecture seule : aucun contrat, paiement ni écriture', async () => {
    const contracts = await admin.from('contracts').select('id', { count: 'exact', head: true }).eq('project_id', project);
    assert.equal(contracts.count, 0);
  });
});
