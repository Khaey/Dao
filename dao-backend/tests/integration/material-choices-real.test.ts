import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

// #936 — choix des matériaux, vrais JWT et vrai stockage sur la pile Supabase jetable : l'Artisan titulaire propose avec une
// photo contrôlée, le Client choisit, Client B / Artisan concurrent / gestionnaire non affecté / anonyme refusés, attribution inchangée.
test('material choices: real JWT, parties only, private photo, award untouched', async () => {
  const url = process.env.DAO_SUPABASE_URL!;
  assert.equal(url, 'http://127.0.0.1:54321', 'Only disposable Supabase is authorized');
  const key = process.env.DAO_SUPABASE_PUBLISHABLE_KEY!, secret = process.env.DAO_SUPABASE_SECRET_KEY!;
  assert.ok(key); assert.ok(secret);
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, secret, opts);
  const insert = async (table: string, data: any) => { const r = await admin.from(table).insert(data).select('*').single(); assert.ifError(r.error); return r.data; };
  const users: any = {};
  for (const role of ['client', 'clientB', 'pro', 'competitor', 'manager']) {
    const email = `mat-${role}-${randomUUID()}@example.invalid`, password = 'Mat!' + randomUUID();
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true }); assert.ifError(created.error);
    const db = createClient(url, key, opts); assert.ifError((await db.auth.signInWithPassword({ email, password })).error);
    const isPro = ['pro', 'competitor'].includes(role);
    assert.ifError((await db.rpc('initialize_my_account', { p_display_name: role, p_phone_e164: null, p_account_type: isPro ? 'contractor' : 'client', p_business_name: isPro ? role : null })).error);
    if (isPro) assert.ifError((await admin.from('contractor_profiles').update({ verification_status: 'verified' }).eq('user_id', created.data.user!.id)).error);
    if (role === 'manager') assert.ifError((await admin.from('user_roles').insert({ user_id: created.data.user!.id, role: 'dao_reviewer' })).error);
    users[role] = { db, id: created.data.user!.id };
  }
  const gov = (await admin.from('governorates').select('id').eq('code', 'E2E_TEST').single()).data!.id;
  const trade = (await admin.from('trades').select('id').eq('code', 'plumbing').single()).data!.id;
  const p = await insert('projects', { client_id: users.client.id });
  const v = await insert('project_versions', { project_id: p.id, version_no: 1, title: 'Mat ' + randomUUID(), description: 'safe', governorate_id: gov, status: 'approved' });
  const pub = await insert('publications', { project_id: p.id, project_version_id: v.id, visibility: 'public', safe_title: v.title, safe_description: 'safe', governorate_id: gov, project_type: 'renovation', published_at: new Date().toISOString() });
  const lot = await insert('project_requests', { project_id: p.id });
  const rv = await insert('project_request_versions', { project_id: p.id, request_id: lot.id, version_no: 1, title: 'Lot Mat', scope: 'safe', trade_id: trade });
  const pr = await insert('publication_requests', { publication_id: pub.id, request_version_id: rv.id, safe_title: rv.title, safe_scope: 'safe', trade_id: trade });
  const rpc = async (who: string, name: string, args: any) => users[who].db.rpc(name, args);
  const draft = await rpc('pro', 'create_bid_draft', { p_publication_id: pub.id }); assert.ifError(draft.error);
  const item = await rpc('pro', 'upsert_bid_item', { p_publication_id: pub.id, p_version_id: draft.data.id, p_publication_request_id: pr.id, p_price_millimes: 1001000, p_duration_days: 2, p_inclusions: 'x', p_exclusions: null }); assert.ifError(item.error);
  assert.ifError((await rpc('pro', 'submit_bid_version', { p_version_id: draft.data.id })).error);
  const awarded = await rpc('client', 'award_bid_item_atomic', { p_idempotency_key: randomUUID(), p_bid_item_id: item.data.id }); assert.ifError(awarded.error);
  const awardItemId = awarded.data.award_item_id as string;
  const before = (await admin.from('award_items').select('agreed_millimes').eq('id', awardItemId).single()).data!.agreed_millimes;

  const run = (who: string, action: string, input: any) => rpc(who, 'material_choice_command_v1', { p_action: action, p_input: input, p_idempotency_key: 'mat-' + randomUUID() });
  const read = (who: string) => rpc(who, 'material_choices_v1', { p_project_id: p.id });
  const options = [{ name: 'Grès sable' }, { name: 'Grès bois', supplementMillimes: '480000' }];

  for (const who of ['client', 'clientB', 'competitor', 'manager']) assert.equal((await run(who, 'propose', { awardItemId, title: 'Carrelage', options })).error?.code, '42501', who);
  for (const who of ['clientB', 'competitor', 'manager']) assert.equal((await read(who)).error?.code, '42501', who);
  assert.ok((await createClient(url, key, opts).rpc('material_choices_v1', { p_project_id: p.id })).error);
  assert.ok((await users.client.db.from('material_choices').select('*')).error);

  // Photo : envoi privé par lien signé, contrôle réservé au serveur, jamais lisible par un concurrent.
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70]);
  const photo = await rpc('pro', 'material_photo_upload_v1', { p_award_item_id: awardItemId, p_mime_type: 'image/jpeg', p_size_bytes: bytes.length, p_upload_key: 'mat-photo-1' }); assert.ifError(photo.error);
  assert.equal((await rpc('competitor', 'material_photo_upload_v1', { p_award_item_id: awardItemId, p_mime_type: 'image/jpeg', p_size_bytes: 10, p_upload_key: 'mat-photo-2' })).error?.code, '42501');
  const signed = await admin.storage.from('dao-private').createSignedUploadUrl(photo.data.path, { upsert: true }); assert.ifError(signed.error);
  assert.ifError((await users.pro.db.storage.from('dao-private').uploadToSignedUrl(photo.data.path, signed.data!.token, new Blob([bytes], { type: 'image/jpeg' }), { contentType: 'image/jpeg', upsert: true })).error);
  const withPhoto = [{ ...options[0], documentId: photo.data.documentId }, options[1]];
  assert.equal((await run('pro', 'propose', { awardItemId, title: 'Carrelage', options: withPhoto })).error?.code, '22023', 'photo not checked yet');
  const check = { p_document_id: photo.data.documentId, p_actor: users.pro.id, p_step: 'approve' };
  assert.ok((await rpc('pro', 'material_photo_check_v1', check)).error, 'server only');
  assert.ifError((await admin.rpc('material_photo_check_v1', check)).error);
  const sent = await run('pro', 'propose', { awardItemId, title: 'Carrelage', options: withPhoto }); assert.ifError(sent.error);
  assert.ok((await users.competitor.db.storage.from('dao-private').download(photo.data.path)).error);
  assert.equal((await users.competitor.db.from('documents').select('id').eq('id', photo.data.documentId)).data!.length, 0);

  // Le Client voit la décision, choisit ; l'Artisan confirme la commande ; le Client ne peut plus changer.
  const choiceId = sent.data.choiceId as string;
  const decisions = await rpc('client', 'project_decisions_v1', { p_project_id: p.id }); assert.ifError(decisions.error);
  assert.ok(decisions.data.items.some((item: any) => item.kind === 'material_choice' && item.id === choiceId && item.mine));
  const seen = await read('client'); assert.ifError(seen.error); assert.equal(seen.data.canPropose, false);
  const optionId = seen.data.choices[0].options[1].id;
  assert.equal((await run('pro', 'choose', { choiceId, optionId })).error?.code, '42501');
  assert.equal((await run('competitor', 'choose', { choiceId, optionId })).error?.code, '42501');
  assert.ifError((await run('client', 'choose', { choiceId, optionId })).error);
  assert.ifError((await run('pro', 'order', { choiceId })).error);
  assert.equal((await run('client', 'reopen', { choiceId })).error?.code, '23514');
  assert.ok((await admin.from('material_choice_events').update({ detail: 'x' }).eq('choice_id', choiceId)).error, 'append-only');
  assert.equal((await admin.from('award_items').select('agreed_millimes').eq('id', awardItemId).single()).data!.agreed_millimes, before);
});
