// #1014, étape 2 — Le Client confie le contrôle à un architecte : droits limités au lot, réserves de la chaîne P11, décision finale au Client.
import { randomUUID } from 'node:crypto';

export async function engineeringControlCases(db, test, { U, as }) {
  const eq = (a, b, label = '') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const rejects = async (fn, code, hint) => { await db.exec('savepoint s'); try { await fn(); } catch (e) { eq(e.code, code, `[${e.message}] `); if (hint) eq(e.hint, hint, `[${e.message}] `); await db.exec('rollback to s'); return; } throw Error('Unexpected success'); };
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const lot = (await db.query(`select ai.id, ai.project_id, ai.request_id from public.award_items ai join public.awards a on a.id=ai.award_id join public.contractor_profiles cp on cp.id=ai.contractor_id
    join public.projects p on p.id=ai.project_id
    where ai.active and a.status<>'cancelled' and p.status<>'archived' and p.confirmed_at is not null and cp.user_id=$1 and p.client_id=$2 order by ai.created_at limit 1`, [U.proA, U.clientA])).rows[0];
  const key = () => `control-${randomUUID()}`;
  const email = who => `${who.toLowerCase()}@example.invalid`;
  const invite = (o = {}) => one('select public.engineering_invite_v1($1,$2,$3,$4,$5)', [lot.project_id, o.email ?? email('archi'), o.id ?? null, o.missions ?? ['control'], o.accord ?? false]);
  const mandate = (action, id) => one('select public.engineering_mandate_command($1,$2)', [action, id]);
  const board = (project = null) => one('select public.technical_controls_v1($1)', [project]);
  const mine = async (project = lot.project_id) => (await board(project)).find(item => item.awardItemId === lot.id);
  const submit = (points, o = {}, k = key()) => one('select public.submit_technical_control_v1($1,$2)', [{ awardItemId: lot.id, inspectionId: o.inspection ?? null, title: o.title ?? 'Ferraillage de la dalle', points }, k]);
  const reserve = (item, action, note = null, docs = []) => one('select public.record_native_technical_reserve_event_v1($1,$2,$3,$4::uuid[],$5,$6)', [item.id, action, note, docs, item.revision, key()]);
  const photo = async who => {
    const doc = await as(who, () => one('select public.site_photo_upload_v1($1,$2,$3,$4)', [lot.id, 'image/jpeg', 1000, key()]));
    eq((await one('select public.site_photo_check_v1($1,$2,$3)', [doc.documentId, U[who], 'approve'])).status, 'approved');
    return doc.documentId;
  };
  const kinds = who => as(who, () => one(`select coalesce(string_agg(kind,',' order by kind),'') from public.notifications n where kind like 'technical_control_%' or kind='decision_expected' and payload->>'decision_kind'='reserve'`));
  const add = async name => { if (U[name]) return; U[name] = randomUUID(); await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())', [U[name], email(name)]); };
  const isolated = (name, fn) => test(name, async () => { await db.exec('begin'); try {
    await db.query("update public.project_requests set status='awarded' where id=$1", [lot.request_id]);
    await db.query('delete from public.notifications');
    await fn();
  } finally { await db.exec('rollback'); } });
  const engage = async (o = {}) => { const { mandateId } = await as('clientA', () => invite(o)); await as('archi', () => mandate('accept', mandateId)); return mandateId; };
  const two = [{ label: 'Dimensions conformes au plan', ok: true }, { label: 'Cales sous les aciers', ok: false, note: 'Ajouter les cales côté entrée.' }];

  await isolated('control: only the project client invites; one controller at a time, never the project contractor', async () => {
    for (const who of ['proA', 'clientB', 'archi', 'admin']) await as(who, () => rejects(() => invite(), '42501'));
    await as('clientA', async () => {
      await rejects(() => invite({ missions: [] }), '22023', 'mission_empty');
      await rejects(() => invite({ missions: ['offer_prices'] }), '22023', 'mission_empty');
      await rejects(() => invite({ email: 'pas-une-adresse' }), '22023', 'mission_email');
      eq((await invite({ missions: ['control', 'plans'], accord: true })).state, 'proposed');
      await rejects(() => invite(), '23514', 'mission_exists');
      await rejects(() => invite({ email: 'autre@example.invalid' }), '23514', 'mission_control_taken');
      const team = await one('select public.engineering_team_v1($1)', [lot.project_id]);
      eq([team.missions[0].missions, team.missions[0].accordRequired, team.waiting.length], [['control', 'plans'], true, 0]);
    });
    await db.query(`insert into public.engineering_professionals(user_id) values($1) on conflict do nothing`, [U.proA]);
    await db.query(`insert into public.engineering_qualifications(user_id,specialty,declared_label) values($1,'quality_control','X') on conflict do nothing`, [U.proA]);
    await db.query(`update public.engineering_mandates set status='revoked',responded_at=now(),closed_at=now() where project_id=$1`, [lot.project_id]);
    await as('clientA', () => rejects(() => invite({ id: U.proA }), '42501', 'mission_conflict'));
  });

  await isolated('control: an architect already on the site receives the control as a second mission, accepted on its own', async () => {
    const first = await engage({ missions: ['plans', 'offers'] });
    const second = await as('clientA', async () => {
      await rejects(() => invite({ missions: ['plans', 'permit'] }), '23514', 'mission_exists');
      const { mandateId } = await invite({ missions: ['control'], accord: true });
      const team = await one('select public.engineering_team_v1($1)', [lot.project_id]);
      eq(team.missions.map(item => [item.id, item.status, item.professionalId]).sort((a, b) => a[1].localeCompare(b[1])), [[first, 'active', U.archi], [mandateId, 'proposed', U.archi]]);
      await rejects(() => invite({ missions: ['control'] }), '23514', 'mission_exists');
      return mandateId;
    });
    await as('archi', async () => { eq(await board(), []); await mandate('accept', second); eq((await board()).length > 0, true); });
  });

  await isolated('control: an e-mail without account waits, then becomes a mission for that confirmed address only', async () => {
    await as('clientA', async () => { eq((await invite({ email: 'Nouveau@Example.invalid ' })).state, 'waiting'); await rejects(() => invite(), '23514', 'mission_control_taken'); });
    await add('nouveau');
    const claim = () => one('select public.engineering_claim_invitations_v1()');
    await as('archi', async () => eq(await claim(), 0));
    await as('nouveau', async () => {
      eq(await claim(), 0);
      await db.query(`select public.initialize_my_engineering_account('Nouveau',null,null,'{control}')`);
      eq(await claim(), 1); eq(await claim(), 0);
      eq(await one('select count(*)::int from public.engineering_mandates where status=$1', ['proposed']), 1);
      eq(await board(), []);
    });
    await as('clientA', async () => eq((await one('select public.engineering_team_v1($1)', [lot.project_id])).waiting, []));
  });

  await isolated('control: rights start with acceptance, stay on the works, and stop with the mission', async () => {
    const { mandateId } = await as('clientA', () => invite());
    const seen = () => as('archi', async () => [await one('select count(*)::int from public.projects'), await one('select count(*)::int from public.bids'), await one('select count(*)::int from public.award_items'), (await board()).length > 0]);
    eq(await seen(), [0, 0, 0, false]);
    await as('archi', () => rejects(() => submit(two), '42501'));
    await as('archi', () => mandate('accept', mandateId));
    eq(await seen(), [0, 0, 0, true]);
    await as('archi', async () => { const text = JSON.stringify(await board()); if (/price|millimes|amount|address/i.test(text)) throw Error('commercial data exposed'); });
    for (const who of ['proA', 'clientA', 'proB', 'clientB', 'admin']) await as(who, () => rejects(() => submit(two), '42501'));
    await as('clientB', async () => eq(await board(lot.project_id), []));
    await as('clientA', () => mandate('revoke', mandateId));
    eq(await seen(), [0, 0, 0, false]);
    await as('archi', () => rejects(() => submit(two), '42501'));
  });

  await isolated('control: an older inspection mandate gains nothing', async () => {
    const id = await as('clientA', () => one(`select public.engineering_mandate_command('propose',null,$1,$2,'Inspection',null,'{inspect,view_shared_evidence}',null)`, [lot.project_id, U.archi]));
    await as('archi', async () => { await mandate('accept', id); eq(await board(), []); await rejects(() => submit(two), '42501'); });
  });

  await isolated('control: a defect becomes one reserve, the correction goes to the architect, the last lift closes the control', async () => {
    await engage();
    const asked = await as('proA', () => one('select public.request_native_technical_inspection_v1($1,$2,$3::uuid[],$4)', [lot.id, 'Ferraillage terminé', [], key()]));
    eq(await kinds('archi'), 'technical_control_requested');
    const doc = await photo('archi'); const k = key(); const points = [two[0], { ...two[1], documentIds: [doc] }];
    await as('archi', async () => {
      await rejects(() => submit([{ label: 'Sans note', ok: false }]), '22023');
      const done = await submit(points, { inspection: asked.inspectionId }, k);
      eq([done.status, done.toCorrect], ['in_progress', 1]);
      eq((await submit(points, { inspection: asked.inspectionId }, k)).replayed, true);
      await rejects(() => submit(two, { inspection: asked.inspectionId }), '23514', 'control_closed');
    });
    eq(await one('select count(*)::int from public.site_technical_reserves where inspection_id=$1', [asked.inspectionId]), 1);
    eq([await kinds('proA'), await kinds('clientA')], ['technical_control_result', 'technical_control_result']);
    const fix = await photo('proA');
    await as('proA', async () => {
      const item = await mine(); const [r] = item.reserves;
      eq([item.role, r.title, r.photos.length, r.canCorrect, r.canLift, item.news], ['contractor', 'Cales sous les aciers', 1, true, false, []]);
      await reserve(r, 'declare_correction', 'Cales ajoutées', [fix]);
    });
    eq([await kinds('archi'), await kinds('clientA')], ['technical_control_correction,technical_control_requested', 'technical_control_result']);
    await as('archi', async () => { const [r] = (await mine(null)).reserves; eq([r.correctionPhotos.length, r.note, r.canLift, r.canRecheck], [1, 'Cales ajoutées', true, true]); await reserve(r, 'request_recheck', 'Il manque deux cales'); });
    await as('proA', async () => { const [r] = (await mine()).reserves; await reserve(r, 'declare_correction', 'Deux cales ajoutées'); });
    await as('archi', async () => { const [r] = (await mine()).reserves; await reserve(r, 'confirm_resolved'); eq((await mine()).controls[0].status, 'technical_check_complete'); });
    eq(await one('select actor_role from public.site_technical_inspection_events where inspection_id=$1 order by revision desc limit 1', [asked.inspectionId]), 'controller');
  });

  await isolated('control: the client may lift without waiting, unless he made the agreement compulsory', async () => {
    const id = await engage({ accord: true });
    await as('archi', () => submit(two));
    await as('clientA', async () => { const item = await mine(); eq([item.accordRequired, item.reserves[0].canLift], [true, false]); await rejects(() => reserve(item.reserves[0], 'confirm_resolved'), '42501'); });
    await db.query('update public.engineering_mandates set accord_required=false where id=$1', [id]);
    await as('proA', async () => rejects(async () => reserve((await mine()).reserves[0], 'confirm_resolved'), '42501'));
    await as('clientA', async () => { const [r] = (await mine()).reserves; eq(r.canLift, true); await reserve(r, 'confirm_resolved', 'Je prends la responsabilité'); eq((await mine()).controls[0].status, 'technical_check_complete'); });
  });

  await isolated('control: private site photos open to the controller only, and close with the mission', async () => {
    const doc = await photo('proA');
    const read = who => as(who, () => one('select dao_private.site_can_read_document($1,$2)', [doc, lot.project_id]));
    await db.exec('grant execute on function dao_private.site_can_read_document(uuid,uuid) to authenticated');
    eq(await read('archi'), false);
    const id = await engage();
    eq([await read('archi'), await read('clientA'), await read('proB')], [true, true, false]);
    await as('clientA', () => mandate('revoke', id));
    eq(await read('archi'), false);
  });

  await isolated('control: the same architect may draw the plans and control; without him the client decides as before', async () => {
    const id = await engage({ missions: ['control', 'plans'] });
    await as('clientA', () => one('select public.engineering_study_command($1,$2,$3)', ['create', { mandate_id: id, study_type: 'structure', title: 'Plan', description: 'Plan de structure', expected_deliverables: ['Plan'] }, key()]));
    await as('archi', async () => eq((await submit(two)).toCorrect, 1));
    await as('clientA', () => mandate('revoke', id));
    await as('proA', async () => { const [r] = (await mine()).reserves; await reserve(r, 'declare_correction', 'Corrigé'); });
    if (!(await kinds('clientA')).includes('decision_expected')) throw Error('client must be asked again');
  });
}
