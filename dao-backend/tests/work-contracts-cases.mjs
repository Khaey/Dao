// #900 — Contrat Client–Artisan facultatif : parties seules, dépôt papier confirmé par l'autre partie, essai en ligne jamais « signé ».
import { randomUUID } from 'node:crypto';

export async function workContractsCases(db, test, { U, as }) {
  const eq = (a, b, label = '') => { if (a !== b) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const rejects = async (fn, code, hint) => { try { await fn(); } catch (e) { eq(e.code, code, `[${e.message}] `); if (hint) eq(e.hint, hint, `[${e.message}] `); return; } throw Error('Unexpected success'); };
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const key = () => `ctr-${randomUUID()}`;
  const send = (action, input, k = key()) => one('select public.work_contract_command_v1($1,$2::jsonb,$3)', [action, JSON.stringify(input), k]);
  const read = (who, awardId) => as(who, () => one('select public.work_contracts_v1($1)', [awardId]));
  const award = (await db.query(`select a.id, a.project_id from public.awards a join public.contractor_profiles cp on cp.id=a.contractor_id
    join public.projects p on p.id=a.project_id where a.status<>'cancelled' and p.status<>'archived' and cp.user_id=$1 and p.client_id=$2
    and exists(select 1 from public.award_items ai where ai.award_id=a.id and ai.active) order by a.created_at limit 1`, [U.proA, U.clientA])).rows[0];
  const doc = async (who, status = 'quarantined') => one(`insert into public.documents(project_id,owner_id,object_path,original_name,mime_type,size_bytes,status)
    values($1,$2,$3,'contrat-signe.pdf','application/pdf',1000,$4) returning id`, [award.project_id, U[who], `project/${award.project_id}/${randomUUID()}`, status]);
  const steps = async () => JSON.stringify([await one('select status from public.awards where id=$1', [award.id]), await one('select count(*)::int from public.contracts'), await one('select count(*)::int from public.lot_payments')]);
  const before = await steps();
  let contract;

  await test('work contracts: nothing is required and only the two parties see the award', async () => {
    const snap = await read('clientA', award.id);
    eq(snap.contract, null); eq(snap.optional, true); eq(snap.canPrepare, true); eq(snap.esign.available, false); eq(snap.viewerRole, 'client');
    eq(BigInt(snap.basis.totalMillimes) > 0n, true); eq(snap.basis.contractorName.length > 0, true);
    const mine = (await read('proA', null)).find(a => a.awardId === award.id); eq(mine.state, 'none'); eq(mine.viewerRole, 'contractor');
    for (const who of ['clientB', 'proB', 'admin']) {
      await rejects(() => read(who, award.id), '42501');
      eq((await read(who, null)).some(a => a.awardId === award.id), false);
      await as(who, () => rejects(() => send('prepare', { awardId: award.id }), '42501'));
    }
    await as('clientA', () => rejects(() => db.query('select * from public.work_contracts'), '42501'));
    await as('clientA', () => rejects(() => db.query('select public.work_contract_esign_context_v1($1,$2,$3)', [randomUUID(), U.clientA, 'start']), '42501'));
  });

  await test('work contracts: either party prepares, the content is frozen and can be replaced before signing', async () => {
    await as('proA', async () => {
      for (const bad of [{ clauses: 'x'.repeat(4001) }, { signed: true }]) await rejects(() => send('prepare', { awardId: award.id, ...bad }), '22023');
      await rejects(() => send('prepare', { awardId: randomUUID() }), 'P0002');
    });
    const k = key(); const first = (await as('proA', () => send('prepare', { awardId: award.id, clauses: 'Accès au chantier dès 7 h.' }, k))).contract;
    eq((await as('proA', () => send('prepare', { awardId: award.id, clauses: 'Accès au chantier dès 7 h.' }, k))).contract.id, first.id, 'replay ');
    eq(first.state, 'draft'); eq(first.content.clauses, 'Accès au chantier dès 7 h.'); eq(/^[0-9a-f]{64}$/.test(first.contentHash), true);
    const next = await as('clientA', () => send('prepare', { awardId: award.id }));
    contract = next.contract; eq(contract.id !== first.id, true); eq(next.previous[0].state, 'replaced');
    await as('proA', () => rejects(() => send('withdraw', { contractId: first.id }), '23514', 'contract_closed'));
    await rejects(() => db.query("update public.work_contracts set content='{}'::jsonb"), '23514');
  });

  await test('work contracts: the paper copy is private, and only the other party confirms it once checked', async () => {
    const foreign = await doc('proB'); const file = await doc('clientA');
    await as('clientA', () => rejects(() => send('deposit', { contractId: contract.id, documentId: foreign }), '42501'));
    await as('clientB', () => rejects(() => send('deposit', { contractId: contract.id, documentId: file }), '42501'));
    let snap = await as('clientA', () => send('deposit', { contractId: contract.id, documentId: file }));
    eq(snap.contract.state, 'to_confirm'); eq(snap.contract.canConfirm, false); eq(snap.contract.canDeposit, true);
    eq((await db.query('select user_id from public.document_grants where document_id=$1', [file])).rows.map(r => r.user_id).join(), U.proA);
    await as('clientA', () => rejects(() => send('confirm', { contractId: contract.id }), '42501', 'contract_other_party'));
    await as('proA', () => rejects(() => send('confirm', { contractId: contract.id }), '23514', 'contract_document_pending'));
    await as('proA', () => rejects(() => send('dispute', { contractId: contract.id }), '22023'));
    // L'Artisan retenu sur offre n'est pas forcément membre du chantier : son contrat suffit, et rien de plus.
    const upload = (id = contract.id, mime = 'application/pdf', size = 1000) => one('select public.work_contract_document_v1($1,$2,$3,$4)', [id, 'contrat signé.pdf', mime, size]);
    await as('proA', () => rejects(() => upload(), '23514', 'contract_closed'));
    snap = await as('proA', () => send('dispute', { contractId: contract.id, reason: 'Ma signature manque en page 2.' }));
    eq(snap.contract.state, 'disputed'); eq(snap.contract.canDeposit, true);
    let copy;
    await db.exec('begin');
    try {
      await db.query("update public.project_members set status='revoked' where project_id=$1 and user_id=$2", [award.project_id, U.proA]);
      const guarded = async (fn, code) => { await db.exec('savepoint s'); await rejects(fn, code); await db.exec('rollback to s'); };
      for (const who of ['clientB', 'proB', 'admin']) await as(who, () => guarded(() => upload(), '42501'));
      await as('proA', async () => {
        await guarded(() => one('select public.create_project_document($1,$2,$3,$4,$5)', [award.project_id, `project/${award.project_id}/x`, 'x.pdf', 'application/pdf', 1000]), '42501');
        for (const bad of [['image/vnd.dwg', 10], ['application/pdf', 0], ['application/pdf', 20971521]]) await guarded(() => upload(contract.id, ...bad), '22023');
        await guarded(() => upload(randomUUID()), 'P0002');
        const made = await upload(); eq(made.path.startsWith(`project/${award.project_id}/`), true);
        eq((await send('deposit', { contractId: contract.id, documentId: made.documentId })).contract.document.status, 'quarantined');
        await guarded(() => one('select public.work_contract_document_check_v1($1,$2,$3,$4)', [contract.id, made.documentId, U.proA, 'approve']), '42501');
        copy = made.documentId;
      });
      // Contrôle du fichier par le serveur seul : un document d'une partie, privé et non classé, tant que le contrat est ouvert.
      const check = (step, who = U.proA, id = copy, on = contract.id) => one('select public.work_contract_document_check_v1($1,$2,$3,$4)', [on, id, who, step]);
      for (const [step, who, id] of [['read', U.proB], ['read', U.clientA], ['approve', U.clientA], ['approve', U.proA, file]]) await guarded(() => check(step, who, id), '42501');
      await guarded(() => check('refuse'), '22023'); await guarded(() => check('read', U.proA, copy, randomUUID()), 'P0002');
      eq((await check('read')).status, 'quarantined'); eq((await check('approve')).status, 'approved'); eq((await check('approve')).status, 'approved', 'replay ');
      eq((await read('clientA', award.id)).contract.canConfirm, true, 'the other party can answer without a manager ');
      await as('clientA', () => send('dispute', { contractId: contract.id, reason: 'Signature à refaire' }));
      await as('clientA', () => send('withdraw', { contractId: contract.id, reason: 'Fin du contrôle' }));
      await db.query("update public.documents set status='quarantined' where id=$1", [copy]);
      await guarded(() => check('approve'), '23514');
    } finally { await db.exec('rollback'); }
    const second = await doc('proA', 'approved');
    await as('proA', () => send('deposit', { contractId: contract.id, documentId: second }));
    eq((await read('clientA', null)).find(a => a.awardId === award.id).mine, true);
    snap = await as('clientA', () => send('confirm', { contractId: contract.id }));
    eq(snap.contract.state, 'confirmed'); eq(snap.contract.canEdit || snap.contract.canWithdraw || snap.contract.canDeposit, false);
    await as('clientA', () => rejects(() => send('prepare', { awardId: award.id }), '23514', 'contract_closed'));
    eq(await steps(), before, 'no effect on award, tripartite contracts or payments ');
    const kinds = (await db.query(`select kind, user_id from public.notifications where kind like 'contract\\_%' order by created_at`)).rows;
    eq(kinds.some(n => ![U.clientA, U.proA].includes(n.user_id)), false); eq(kinds.filter(n => n.kind === 'contract_answered').length, 2);
  });

  await test('work contracts: D.A.O. signs last, through the one signer account the Admin ticked', async () => {
    await db.exec('begin');
    try {
      const guarded = async (fn, code, hint) => { await db.exec('savepoint s'); await rejects(fn, code, hint); await db.exec('rollback to s'); };
      const no = (who, fn, code, hint) => as(who, () => guarded(fn, code, hint));
      const setSigner = (input = null) => one('select public.dao_signer_v1($1::jsonb)', [input && JSON.stringify(input)]);
      const signerRpc = (who, input) => as(who, () => setSigner(input));
      const dao = (action, input, k = key()) => one('select public.work_contract_dao_command_v1($1,$2::jsonb,$3)', [action, JSON.stringify(input), k]);
      const rows = () => one('select public.work_contracts_dao_v1()'); const list = who => as(who, rows);
      U.reviewer = randomUUID();
      await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())', [U.reviewer, 'signataire@example.invalid']);
      await db.query("insert into public.user_roles(user_id,role) values($1,'dao_reviewer')", [U.reviewer]);
      await db.query(`insert into public.work_contract_events(contract_id,actor_id,actor_role,event_type) values($1,$2,'client','withdrawn')`, [contract.id, U.clientA]);
      eq((await read('clientA', award.id)).daoSigner, null);
      await no('clientA', () => send('prepare', { awardId: award.id, parties: 'three' }), '23514', 'contract_no_signer');

      // Seul l'Admin choisit, et seulement un compte de l'équipe.
      const signer = { userId: U.reviewer, name: ' Nadia  Exemple ', quality: 'Gérante', company: 'Société exemple', taxId: '0000000/A', address: '1 rue de l’Exemple' };
      for (const who of ['clientA', 'proA']) await no(who, () => setSigner(), '42501');
      await no('reviewer', () => setSigner(signer), '42501');
      for (const bad of [{ userId: U.clientA }, { company: '' }, { rib: 'x' }, { userId: 'x' }]) await no('admin', () => setSigner({ ...signer, ...bad }), '22023');
      eq((await signerRpc('admin', signer)).signer.name, 'Nadia Exemple'); await signerRpc('admin', signer);
      eq(await one('select count(*)::int from public.dao_contract_signers'), 1, 'same signer, no new line ');
      await no('admin', () => db.query('select * from public.dao_contract_signers'), '42501');
      eq(JSON.stringify((await read('proA', award.id)).daoSigner).includes('0000000'), false, 'tax id stays out of the choice ');

      await no('clientA', () => send('prepare', { awardId: award.id, parties: 'two' }), '22023');
      const made = (await as('clientA', () => send('prepare', { awardId: award.id, parties: 'three' }))).contract; const id = made.id;
      eq(made.content.dao.taxId, '0000000/A'); eq(made.content.dao.userId, undefined); eq(made.canEsign, false); eq(made.dao.signedAt, null);
      eq((await list('reviewer')).rows.find(r => r.contractId === id).state, 'parties');
      for (const who of ['clientA', 'proB']) await no(who, rows, '42501');
      // Le serveur agit sans identité : aucun droit de l'équipe ne l'aide ni ne le gêne.
      const server = () => db.query("select set_config('request.jwt.claim.sub','',false)");
      const signed = async () => { await server(); const file = await doc('clientA', 'approved'); await as('clientA', () => send('deposit', { contractId: id, documentId: file })); return (await as('proA', () => send('confirm', { contractId: id }))).contract; };
      await no('reviewer', () => dao('dao_return', { contractId: id, reason: 'Trop tôt pour répondre' }), '23514', 'contract_closed');
      eq((await signed()).state, 'dao_review');

      // Personne d'autre ne signe : ni l'Admin, ni les parties, ni D.A.O. avec le document d'une partie.
      const upload = () => one('select public.work_contract_document_v1($1,$2,$3,$4)', [id, 'final.pdf', 'application/pdf', 1000]);
      for (const who of ['admin', 'clientB']) await no(who, upload, '42501');
      for (const who of ['clientA', 'proA']) await no(who, upload, '23514', 'contract_closed');
      for (const who of ['admin', 'clientA', 'proA']) await no(who, () => dao('dao_return', { contractId: id, reason: 'Je ne suis pas le signataire' }), '42501', 'contract_signer_only');
      await no('reviewer', () => send('confirm', { contractId: id }), '42501');
      await no('reviewer', () => dao('dao_return', { contractId: id, reason: 'non' }), '22023');
      await as('reviewer', () => dao('dao_return', { contractId: id, reason: 'La CIN du Client manque.' }));
      let now = (await read('proA', award.id)).contract; eq(now.state, 'dao_to_fix'); eq(now.dao.note, 'La CIN du Client manque.'); eq(now.canDeposit && now.canEdit, true);
      eq((await signed()).state, 'dao_review', 'a second copy can be confirmed ');

      const final = await as('reviewer', upload);
      const check = async step => { await server(); return one('select public.work_contract_document_check_v1($1,$2,$3,$4)', [id, final.documentId, U.reviewer, step]); };
      await no('reviewer', () => dao('dao_sign', { contractId: id, documentId: final.documentId }), '42501');
      eq((await check('approve')).status, 'approved');
      await no('reviewer', () => dao('dao_sign', { contractId: id, documentId: now.document.id }), '42501');
      await signerRpc('admin', { ...signer, name: 'Autre Gérant' });
      await no('reviewer', () => dao('dao_sign', { contractId: id, documentId: final.documentId }), '23514', 'contract_signer_changed'); await signerRpc('admin', signer);
      eq((await one('select dao_private.award_cancellation_blockers($1,array[]::uuid[])', [award.id])).includes('signed_contract'), true);
      const k = key(); eq((await as('reviewer', () => dao('dao_sign', { contractId: id, documentId: final.documentId }, k))).state, 'dao_signed');
      eq((await as('reviewer', () => dao('dao_sign', { contractId: id, documentId: final.documentId }, k))).state, 'dao_signed', 'replay ');
      now = (await read('clientA', award.id)).contract; eq(now.state, 'dao_signed'); eq(now.dao.documentId, final.documentId); eq(now.canEdit || now.canDeposit || now.canWithdraw, false);
      for (const who of ['clientA', 'proA']) eq(await as(who, () => one('select count(*)::int from public.documents where id=$1', [final.documentId])), 1, `${who} reads the final copy `);
      eq(await as('proB', () => one('select count(*)::int from public.documents where id=$1', [final.documentId])), 0);
      const told = (await db.query(`select n.user_id from public.notifications n join public.work_contract_events e on e.id::text=n.payload->>'event_id' where e.contract_id=$1 and e.actor_role='dao'`, [id])).rows.map(r => r.user_id);
      eq(told.length, 4); eq(told.every(u => [U.clientA, U.proA].includes(u)), true);
      // Avenant au contrat à trois : le contrat signé ne bouge pas, D.A.O. signe encore en dernier.
      const origin = await one('select content_hash from public.work_contracts where id=$1', [id]);
      const amend = (input = {}) => send('amend', { awardId: award.id, changes: 'Dalle agrandie de 12 m².', ...input });
      const withAmendment = await as('proA', () => amend({ extraDays: '6' })); const av = withAmendment.amendments[0]; const avId = av.id;
      eq(withAmendment.contract.id, id); eq(withAmendment.contract.state, 'dao_signed'); eq(withAmendment.canAmend, false); eq(av.state, 'draft'); eq(av.content.dao.name, 'Nadia Exemple');
      eq(av.content.amendment.number, 1); eq(av.content.amendment.extraDays, 6); eq(av.content.amendment.contractReference, now.reference); eq(av.reference.startsWith('AV-'), true); eq(withAmendment.previous.some(p => p.id === avId), false);
      await server(); const paper = await doc('proA', 'approved'); await as('proA', () => send('deposit', { contractId: avId, documentId: paper }));
      eq((await read('clientA', null)).find(a => a.awardId === award.id).amendment.mine, true); eq((await read('proA', null)).find(a => a.awardId === award.id).amendment.mine, false);
      await no('proA', () => send('confirm', { contractId: avId }), '42501', 'contract_other_party');
      eq((await as('clientA', () => send('confirm', { contractId: avId }))).amendments[0].state, 'dao_review');
      const waiting = (await list('reviewer')).rows.find(r => r.contractId === avId); eq(waiting.state, 'dao_review'); eq(waiting.amendment.changes, 'Dalle agrandie de 12 m².');
      await no('reviewer', () => dao('dao_sign', { contractId: avId, documentId: final.documentId }), '42501');
      const copy = await as('reviewer', () => one('select public.work_contract_document_v1($1,$2,$3,$4)', [avId, 'avenant.pdf', 'application/pdf', 1000]));
      await server(); await one('select public.work_contract_document_check_v1($1,$2,$3,$4)', [avId, copy.documentId, U.reviewer, 'approve']);
      eq((await as('reviewer', () => dao('dao_sign', { contractId: avId, documentId: copy.documentId }))).state, 'dao_signed');
      const after = await read('clientA', award.id); eq(after.canAmend, true); eq(after.amendmentBasis.number, 2); eq(after.contract.dao.documentId, final.documentId);
      eq(await one('select content_hash from public.work_contracts where id=$1', [id]), origin, 'the signed contract is untouched ');
      for (const action of ['withdraw', 'confirm']) await no('clientA', () => send(action, { contractId: avId }), '23514', 'contract_closed');
      await signerRpc('admin', { userId: U.reviewer, remove: true }); await no('clientA', () => amend(), '23514', 'amendment_no_signer'); await signerRpc('admin', signer);
      const row = (await list('admin')).rows.find(r => r.contractId === id); eq(row.state, 'dao_signed'); eq(row.finalDocumentId, final.documentId); eq((await list('admin')).canSign, false);
      eq((await signerRpc('admin', { userId: U.reviewer, remove: true })).signer, null); eq((await list('reviewer')).canSign, false);
      eq(await steps(), before, 'no effect on award or payments ');
    } finally { await db.exec('rollback'); delete U.reviewer; }
  });

  await test('work contracts: an amendment needs a signed contract, takes its price from accepted changes and never touches the contract', async () => {
    await db.exec('begin');
    try {
      const guarded = async (fn, code, hint) => { await db.exec('savepoint s'); await rejects(fn, code, hint); await db.exec('rollback to s'); };
      const no = (who, fn, code, hint) => as(who, () => guarded(fn, code, hint));
      const amend = (input = {}) => send('amend', { awardId: award.id, changes: 'Début décalé au 12 janvier.', ...input });
      for (const who of ['clientB', 'proB', 'admin']) await no(who, () => amend(), '42501');
      for (const bad of [{ changes: 'non' }, { changes: 'x'.repeat(4001) }, { changes: null }, { extraDays: '0' }, { extraDays: '1000' }, { extraDays: '-2' }, { totalMillimes: '1' }]) await no('clientA', () => amend(bad), '22023');
      const total = (await read('clientA', award.id)).contract.content.totalMillimes;
      const k = key(); const input = { awardId: award.id, changes: 'Début décalé au 12 janvier.' };
      const first = (await as('clientA', () => send('amend', input, k))).amendments[0]; eq((await as('clientA', () => send('amend', input, k))).amendments[0].id, first.id, 'replay ');
      eq(first.content.totalMillimes, total); eq(first.content.amendment.previousMillimes, total); eq(first.content.amendment.extraDays, null); eq(first.content.dao, undefined); eq(first.canEsign, false);
      const second = await as('proA', () => amend({ extraDays: '3' })); eq(second.amendments.length, 1); eq(second.amendments[0].id !== first.id, true); eq(second.amendments[0].content.amendment.number, 1);
      await no('clientA', () => send('withdraw', { contractId: first.id }), '23514', 'contract_closed');
      // Un prix accepté dans le chantier se retrouve dans l'avenant suivant, et nulle part ailleurs.
      const id = second.amendments[0].id; const file = await doc('clientA', 'approved');
      await as('clientA', () => send('deposit', { contractId: id, documentId: file })); await no('clientA', () => amend(), '23514', 'contract_closed'); await no('proA', () => amend(), '23514', 'contract_closed');
      const done = await as('proA', () => send('confirm', { contractId: id })); eq(done.amendments[0].state, 'confirmed'); eq(done.contract.state, 'confirmed'); eq(done.contract.id, contract.id);
      const def = await one("select pg_get_functiondef('dao_private.work_contract_basis(uuid)'::regprocedure)");
      await db.exec(def.replace(/changes\.net/g, '(changes.net + 1500000)'));
      const priced = (await as('clientA', () => amend())).amendments[1].content; eq(priced.amendment.number, 2); eq(BigInt(priced.totalMillimes) - BigInt(priced.amendment.previousMillimes), 1500000n);
      const last = await as('clientA', async () => send('withdraw', { contractId: (await one('select public.work_contracts_v1($1)', [award.id])).amendments[1].id }));
      eq(last.amendments.length, 1); eq(last.canAmend, true); eq(last.contract.content.totalMillimes, total);
      await guarded(() => db.query("update public.work_contracts set amends=null where id=$1", [id]), '23514');
      eq(await steps(), before, 'no effect on award or payments ');
      await db.query(`insert into public.work_contract_events(contract_id,actor_id,actor_role,event_type) values($1,$2,'client','withdrawn')`, [contract.id, U.clientA]);
      await no('clientA', () => amend(), '23514', 'contract_not_signed'); await no('clientA', () => send('withdraw', { contractId: id }), '23514', 'contract_closed');
    } finally { await db.exec('rollback'); }
  });

  await test('work contracts: an online trial is reserved once, limited, and never counts as signed', async () => {
    await db.exec('begin');
    try {
      // Repart d'une attribution sans contrat confirmé, avec une connexion d'essai vérifiée (coffre simulé).
      await db.exec('alter table public.work_contract_events disable trigger work_contract_events_append_only');
      await db.query(`delete from public.work_contract_events where contract_id=$1 and event_type='confirmed'`, [contract.id]);
      await db.query(`insert into public.work_contract_events(contract_id,actor_id,actor_role,event_type,reason) values($1,$2,'client','disputed','Reprise pour essai')`, [contract.id, U.clientA]);
      await db.exec(`create schema if not exists vault; create table if not exists vault.decrypted_secrets(name text, decrypted_secret text)`);
      const manifest = await one(`select manifest_version from dao_private.provider_manifests where provider_id='dropbox_sign_test' order by manifest_version desc limit 1`);
      const connection = await one(`insert into dao_private.provider_connections(provider_id,manifest_version,alias,country,legal_entity_id,environment,params,lifecycle_state,created_by)
        values('dropbox_sign_test',$1,'Essai contrat','TN',$2,'sandbox','{}'::jsonb,'configured',$3) returning id`, [manifest, 'dao_tn_sandbox', U.admin]);
      eq((await read('clientA', award.id)).esign.available, false, 'unchecked connection ');
      await db.query(`insert into dao_private.provider_checks(connection_id,status,reason_code,checked_by) values($1,'verified','provider_reachable',$2)`, [connection, U.admin]);
      await db.query(`insert into vault.decrypted_secrets values($1,'cle-essai')`, [`dao-provider/${connection}/api_key`]);
      const context = (actor, step) => one('select public.work_contract_esign_context_v1($1,$2,$3)', [contract.id, actor, step]);
      const record = (event, ref = null) => db.query('select public.work_contract_esign_record_v1($1,$2,$3,$4)', [contract.id, U.clientA, event, ref]);
      const guarded = async (fn, code, hint) => { await db.exec('savepoint s'); await rejects(fn, code, hint); await db.exec('rollback to s'); };
      await guarded(() => context(U.proB, 'start'), '42501');
      const ctx = await context(U.clientA, 'start');
      eq(ctx.apiKey, 'cle-essai'); eq(ctx.contractor.userId, U.proA); eq(ctx.client.userId, U.clientA);
      await guarded(() => context(U.proA, 'start'), '23514', 'contract_closed');
      await record('esign_sent', 'a'.repeat(40)); eq((await context(U.proA, 'read')).providerRef, 'a'.repeat(40));
      const visible = JSON.stringify(await read('proA', award.id)); eq(/cle-essai|@example/.test(visible), false, 'leak ');
      await record('esign_completed');
      const tested = (await read('clientA', award.id)).contract; eq(tested.state, 'esign_tested'); eq(tested.canDeposit, true, 'paper stays open ');
      for (let i = 0; i < 2; i++) { await context(U.clientA, 'start'); await record('esign_cancelled'); }
      await guarded(() => context(U.clientA, 'start'), '23514', 'contract_esign_limit');
    } finally { await db.exec('rollback'); }
    eq((await read('clientA', award.id)).contract.state, 'confirmed');
  });
}
