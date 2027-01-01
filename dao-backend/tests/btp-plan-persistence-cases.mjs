// #1010 — synthetic PostgreSQL fixtures; authenticated SQL claims, not real JWTs.
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

export async function btpPlanPersistenceCases(db, test, { U, gov, as }) {
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0] ?? {})[0];
  const insert = async (table, data) => {
    const keys = Object.keys(data);
    return one(`insert into public.${table}(${keys.join(',')}) values(${keys.map((_, i) => '$' + (i + 1)).join(',')}) returning id`, Object.values(data));
  };
  const equal = (a, b) => { if (!isDeepStrictEqual(a, b)) throw Error(`Expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
  const rejects = async (fn, code) => {
    try { await fn(); } catch (e) { equal(e.code, code); return; }
    throw Error('Expected rejection ' + code);
  };
  const call = (name, args) => one(`select public.${name}(${args.map((_, i) => '$' + (i + 1)).join(',')})`, args);
  const save = (p, lot, expected, work) => call('btp_plan_save_v1', [p, lot, expected, JSON.stringify(work)]);
  const read = (id, rev = null) => call('btp_plan_read_v1', [id, rev]);
  const integrate = (id, rev, trace, key, item, expected = null) => call('btp_plan_integrate_v1', [id, rev, trace, key, item, expected]);
  const command = (action, input) => call('btp_takeoff_command_v1', [action, JSON.stringify(input), 'test-' + randomUUID()]);
  const trace = (id, kind, points, extra = {}) => ({ id, kind, name: 'Contour ' + id, points, height: '2.5',
    heightConfirmed: true, thickness: '15', openings: [
      { type: 'Porte', width: '1', height: '2' }, { type: 'Fenêtre', width: '2', height: '1.5' }
    ], openingsConfirmed: true, ...extra });
  const pt = (x, y) => ({ x, y });
  let project, lot, otherLot, family, doc, rev, doc2, rev2, privateDoc, privateRev, scopedDoc, scopedRev, staffDoc, staffRev, floor, walls, foreignItem, saved, linked;
  await test('plan: create independent fixture as Client', () => as('clientA', async () => {
    project = await one("select (public.create_project_draft('renovation',null,null,null,$1)).id", [gov]);
    const trade = await one("select id from public.trades order by id limit 1");
    lot = await one('select (public.add_project_request($1,$2,$3,$4,null::bigint)).id', [project, trade, 'RDC', 'Métré test']);
    otherLot = await one('select (public.add_project_request($1,$2,$3,$4,null::bigint)).id', [project, trade, 'Autre lot', 'Test']);
    const templates = (await db.query(`select w.id,w.unit_code from public.btp_works w
      join public.btp_measurement_templates m on m.work_id=w.id and m.catalog_version_id=w.catalog_version_id and m.active
      join public.btp_catalog_versions v on v.id=w.catalog_version_id and v.status='published'
      where w.active and w.unit_code in ('m','m2','m3') order by w.code`)).rows;
    const add = async (request, unit) => {
      const workId = templates.find(t => t.unit_code === unit)?.id;
      if (!workId) throw Error('Missing published template ' + unit);
      const r = await call('project_work_item_command_v1', ['add', JSON.stringify({ requestId: request, items: [{ workId }] }), 'test-' + randomUUID()]);
      return r.createdIds[0];
    };
    floor = await add(lot, 'm2'); walls = await add(lot, 'm2');
    foreignItem = await add(otherLot, 'm2');
  }));
  await test('plan: register approved revisions without changing existing files', async () => {
    const document = () => insert('documents', { project_id: project, owner_id: U.clientA,
      object_path: 'project/' + project + '/' + randomUUID() + '.pdf', original_name: 'plan.pdf',
      mime_type: 'application/pdf', size_bytes: 10, status: 'approved', share_scope: 'owner_only' });
    doc = await document(); privateDoc = await document();
    family = await insert('document_families', { project_id: project, created_by: U.clientA, title: 'RDC', category: 'plan', visibility: 'project' });
    rev = await insert('document_revisions', { project_id: project, family_id: family, document_id: doc, revision_no: 1, created_by: U.clientA });
    const privateFamily = await insert('document_families', { project_id: project, created_by: U.proA, title: 'Privé', category: 'plan', visibility: 'private' });
    privateRev = await insert('document_revisions', { project_id: project, family_id: privateFamily, document_id: privateDoc, revision_no: 1, created_by: U.proA });
    scopedDoc = await document();
    const scopedFamily = await insert('document_families', { project_id: project, created_by: U.clientA, title: 'Lot seul', category: 'plan', visibility: 'lots' });
    scopedRev = await insert('document_revisions', { project_id: project, family_id: scopedFamily, document_id: scopedDoc, revision_no: 1, created_by: U.clientA });
    await insert('document_family_lots', { project_id: project, family_id: scopedFamily, request_id: lot, created_by: U.clientA });
    staffDoc = await insert('documents', { project_id: project, owner_id: U.admin,
      object_path: 'project/' + project + '/' + randomUUID() + '.pdf', original_name: 'private.pdf',
      mime_type: 'application/pdf', size_bytes: 10, status: 'approved', share_scope: 'owner_only' });
    const staffFamily = await insert('document_families', { project_id: project, created_by: U.admin, title: 'Privé gestion', category: 'plan', visibility: 'private' });
    staffRev = await insert('document_revisions', { project_id: project, family_id: staffFamily, document_id: staffDoc, revision_no: 1, created_by: U.admin });
  });
  const work = () => ({ documentId: doc, revisionId: rev, page: 1, marks: [pt(0,0),pt(100,0),pt(0,10),pt(100,10)],
    zone: [], multipleScales: false, first: '5', second: '5', acceptedScale: true, traces: [
      trace('1','piece',[pt(0,20),pt(100,20),pt(100,100),pt(0,100)]),
      trace('2','slab',[pt(0,20),pt(100,20),pt(100,100),pt(0,100)]),
      trace('3','line',[pt(0,20),pt(100,20)]),
      trace('4','piece',[pt(0,20),pt(100,20),pt(100,60),pt(40,60),pt(40,100),pt(0,100)]),
    ] });
  await test('plan: save, close, reopen in another authorized SQL session and replay without duplicate', async () => {
    await as('clientA', async () => { saved = await save(project, lot, 0, work()); equal(saved.currentRevision, 1); });
    await as('clientA', async () => {
      const reopened = await read(saved.id); equal(reopened.work, saved.work);
      const replay = await save(project, lot, 0, work()); equal(replay.id, saved.id); equal(replay.currentRevision, 1);
      equal((await call('btp_plan_list_v1', [project])).length, 1);
    });
  });
  await test('plan: geometry, wall deductions, slab, line and L computed on the server', async () => {
    const quantity = (id, key) => one('select dao_private.btp_plan_quantity($1::jsonb,$2,$3)', [JSON.stringify(work()), id, key]);
    equal(await quantity('1','floor'), { unit: 'm2', value: 20 });
    equal(await quantity('1','walls'), { unit: 'm2', value: 40 });
    equal(await quantity('1','baseboards'), { unit: 'm', value: 17 });
    equal(await quantity('2','slab-volume'), { unit: 'm3', value: 3 });
    equal(await quantity('3','line'), { unit: 'm', value: 5 });
    equal(await quantity('4','floor'), { unit: 'm2', value: 14 });
    const broken = work(); broken.traces[0].points = [pt(0,0),pt(100,100),pt(0,100),pt(100,0)];
    await rejects(() => one('select dao_private.btp_plan_quantity($1::jsonb,$2,$3)', [JSON.stringify(broken),'1','floor']), '22023');
    const noScale = work(); noScale.acceptedScale = false;
    await rejects(() => one('select dao_private.btp_plan_quantity($1::jsonb,$2,$3)', [JSON.stringify(noScale),'1','floor']), '22023');
  });
  await test('plan: project, document, lot and anonymous permissions cannot be bypassed', async () => {
    await as('clientB', async () => {
      await rejects(() => read(saved.id), '42501'); await rejects(() => save(project, lot, 1, work()), '42501');
      await rejects(() => integrate(saved.id, 1, '1', 'floor', floor), '42501');
    });
    await as('proA', () => rejects(() => read(saved.id), '42501'));
    await as('clientA', async () => {
      await rejects(() => integrate(saved.id, 1, '1', 'floor', foreignItem), '42501');
      await rejects(() => integrate(saved.id, 1, '1', 'line', floor), '22023');
      const privateWork = { ...work(), documentId: privateDoc, revisionId: privateRev };
      await rejects(() => save(project, lot, 1, privateWork), '42501');
      const scopedWork = { ...work(), documentId: scopedDoc, revisionId: scopedRev };
      await rejects(() => save(project, otherLot, 0, scopedWork), '42501');
      equal((await save(project, lot, 0, scopedWork)).currentRevision, 1);
      await rejects(() => db.query('select * from dao_private.btp_plan_revisions'), '42501');
    });
    await db.exec('set role anon');
    try { await rejects(() => read(saved.id), '42501'); } finally { await db.exec('reset role'); }
    await as('admin', async () => {
      const privateWork = { ...work(), documentId: staffDoc, revisionId: staffRev };
      const privateSaved = await save(project, lot, 0, privateWork);
      await rejects(() => integrate(privateSaved.id, 1, '1', 'floor', floor), '42501');
    });
  });
  await test('plan: explicit integration is idempotent and uses the existing takeoff validation history', async () => {
    await as('clientA', async () => {
      linked = await integrate(saved.id, 1, '1', 'floor', floor);
      const again = await integrate(saved.id, 1, '1', 'floor', floor);
      equal(again.links.length, 1); equal(again.links[0].takeoffId, linked.links[0].takeoffId);
      await rejects(() => integrate(saved.id, 1, '1', 'floor', walls), '40001');
      await command('submit', { takeoffId: linked.links[0].takeoffId, expectedRevision: 1 });
    });
    await as('admin', () => command('validate', { takeoffId: linked.links[0].takeoffId, expectedRevision: 1 }));
    equal(await one('select count(*)::int from public.btp_takeoffs where project_id=$1', [project]), 1);
  });
  await test('plan: stale edits and new document revisions require explicit review; validated result survives', async () => {
    await as('clientA', async () => {
      const changed = work(); changed.traces[0].name = 'Séjour';
      const v2 = await save(project, lot, 1, changed); equal(v2.currentRevision, 2);
      const stale = work(); stale.first = '6';
      await rejects(() => save(project, lot, 1, stale), '40001');
      const removed = { ...changed, traces: changed.traces.slice(1) };
      await rejects(() => save(project, lot, 2, removed), '40001');
      await rejects(() => integrate(saved.id, 1, '1', 'floor', floor), '40001');
      // Register a new document revision; the former plan can no longer be integrated.
      await db.exec('reset role');
      doc2 = await insert('documents', { project_id: project, owner_id: U.clientA,
        object_path: 'project/' + project + '/' + randomUUID() + '.pdf', original_name: 'plan-v2.pdf',
        mime_type: 'application/pdf', size_bytes: 10, status: 'approved', share_scope: 'owner_only' });
      rev2 = await insert('document_revisions', { project_id: project, family_id: family, document_id: doc2, revision_no: 2, created_by: U.clientA });
      await db.exec('set role authenticated');
      await rejects(() => integrate(saved.id, 2, '1', 'floor', floor, 1), '40001');
      const newPlan = { ...changed, documentId: doc2, revisionId: rev2 };
      const v3 = await save(project, lot, 2, newPlan); equal(v3.currentRevision, 3);
      equal((await read(saved.id, 1)).work.revisionId, rev);
      await rejects(() => save(project, lot, 3, changed), '40001');
      const next = await integrate(saved.id, 3, '1', 'floor', floor, 1);
      equal(next.links.at(-1).takeoffId, linked.links[0].takeoffId);
      equal(next.links.at(-1).takeoffRevision, 2);
      equal((await integrate(saved.id, 3, '1', 'floor', floor, 1)).links.length, 2);
    });
    equal(await one('select validated_revision from public.btp_takeoffs where id=$1', [linked.links[0].takeoffId]), 1);
    equal(await one('select count(*)::int from public.btp_takeoffs where project_id=$1', [project]), 1);
    equal(await one('select count(*)::int from public.btp_takeoff_revisions where takeoff_id=$1', [linked.links[0].takeoffId]), 2);
  });
}
