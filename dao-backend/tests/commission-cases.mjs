// Commission par chantier : réglée par l'Admin, acceptée par le Client, invisible pour l'Artisan, confirmée à la main, sans jamais bloquer un paiement.
import { randomUUID } from 'node:crypto';

export async function commissionCases(db, test, { U }) {
  const eq = (a, b, label = '') => { if (a !== b) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const rejects = async (fn, code, hint) => { await db.exec('savepoint refused'); try { await fn(); } catch (e) { await db.exec('rollback to savepoint refused'); eq(e.code, code, `[${e.message}] `); if (hint) eq(e.hint, hint, `[${e.message}] `); return; } throw Error('Unexpected success'); };
  const as = async (who, fn) => { await db.exec(`set local role authenticated; select set_config('request.jwt.claim.sub','${U[who]}',true)`); const r = await fn(); await db.exec('reset role'); return r; };
  const isolated = (name, fn) => test(`commission: ${name}`, async () => { await db.exec('begin'); try { await fn(); } finally { await db.exec('rollback'); } });
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const key = () => `com-${randomUUID()}`;
  const lot = (await db.query(`select ai.id, ai.project_id from public.award_items ai join public.awards a on a.id=ai.award_id and a.status<>'cancelled'
    join public.contractor_profiles cp on cp.id=ai.contractor_id join public.projects p on p.id=ai.project_id
    where ai.active and cp.user_id=$1 and p.client_id=$2 order by ai.created_at limit 1`, [U.proA, U.clientA])).rows[0];
  const projectId = lot.project_id;
  const read = (who = 'clientA') => as(who, () => one('select public.commission_v1($1)', [projectId]));
  const cmd = (who, action, input, k = key()) => as(who, () => one('select public.commission_command_v1($1,$2::jsonb,$3)', [action, JSON.stringify(input), k]));
  const account = () => db.query(`update dao_private.subscription_rules set account_holder='D.A.O.', rib='10006035183598478831'`);
  const set = (input, k) => cmd('admin', 'set', { projectId, ...input }, k);
  const accept = async () => cmd('clientA', 'accept', { projectId, termsId: (await read()).termsId });
  const agree = async input => { await account(); await set(input); return accept(); };
  const declare = (amountMillimes, who = 'clientA') => cmd(who, 'declare', { projectId, amountMillimes });
  const today = () => one(`select (now() at time zone 'Africa/Tunis')::date::text`);
  const payment = (action, input, who = 'clientA') => as(who, () => one('select public.lot_payment_command_v1($1,$2::jsonb,$3)', [action, JSON.stringify(input), key()]));
  const pay = async (amountMillimes, extra = {}) => (await payment('declare', { awardItemId: lot.id, kind: 'settlement', amountMillimes, paidOn: await today(), method: 'transfer', ...extra })).paymentId;
  const ready = () => one('select dao_private.commission_signature_ready($1)', [projectId]);
  const percent = { mode: 'percent', rateBps: 200 }, fixed = { mode: 'fixed', fixedMillimes: '1200000' };

  await isolated('nothing by default: no commission, no charge, contract free to sign', async () => {
    const c = await read(); eq(c.mode, 'none'); eq(c.accepted, true); eq(c.inForce, null); eq(c.remainingMillimes, '0'); eq(c.role, 'client');
    await pay('10000000'); eq((await read()).remainingMillimes, '0'); eq(await ready(), true);
    await rejects(() => set(percent), '23514', 'commission_account');
  });

  await isolated('the Admin sets, only the Client accepts, nobody else reads', async () => {
    await account();
    for (const who of ['clientA', 'proA']) await rejects(() => cmd(who, 'set', { projectId, ...percent }), '42501');
    await set(percent);
    for (const who of ['proA', 'clientB', 'proB']) { await rejects(() => read(who), '42501'); await rejects(() => as(who, () => one('select public.commission_admin_v1()')), '42501'); }
    await rejects(() => as('clientA', () => one('select count(*) from dao_private.commission_terms')), '42501');
    await rejects(() => as('clientA', () => one('select dao_private.commission_signature_ready($1)', [projectId])), '42501');
    const { termsId } = await read();
    await rejects(() => cmd('admin', 'accept', { projectId, termsId }), '42501'); await rejects(() => cmd('proA', 'accept', { projectId, termsId }), '42501');
    await set({ mode: 'percent', rateBps: 300 }); await rejects(() => cmd('clientA', 'accept', { projectId, termsId }), '23514', 'commission_changed');
    eq((await read()).accepted, false); eq((await accept()).inForce.rateBps, 300); await rejects(accept, '23514', 'commission_changed');
    for (const bad of [{ mode: 'percent' }, { mode: 'percent', rateBps: 10001 }, { mode: 'fixed', fixedMillimes: '0' }, { mode: 'none', rateBps: 5 }]) await rejects(() => set(bad), '23514');
  });

  await isolated('a percentage follows each payment, at the rate accepted that day', async () => {
    await account(); await set(percent); await pay('10000000'); eq((await read()).remainingMillimes, '0', 'not accepted yet ');
    await accept();
    await pay('5000000', { paidOn: '2026-01-15' }); eq((await read()).remainingMillimes, '0', 'paid before the agreement ');
    const first = await pay('10000000'); eq((await read()).remainingMillimes, '238000');
    // Nouvelle proposition : l'ancien taux reste en vigueur jusqu'à l'accord du Client, et les paiements faits gardent le leur.
    await set({ mode: 'percent', rateBps: 500 }); eq((await read()).inForce.rateBps, 200);
    const second = await pay('10000000'); eq((await read()).remainingMillimes, '476000');
    await accept(); eq((await read()).remainingMillimes, '476000', 'past payments unchanged ');
    await payment('correct', { paymentId: second, kind: 'settlement', amountMillimes: '5000000', paidOn: await today(), method: 'transfer', reason: 'Montant mal saisi' });
    eq((await read()).remainingMillimes, '357000', 'correction keeps its rate ');
    await payment('withdraw', { paymentId: first }); eq((await read()).remainingMillimes, '119000');
    await set({ mode: 'none' }); eq((await read()).inForce, null); await pay('10000000'); eq((await read()).remainingMillimes, '119000');
    eq(await ready(), true, 'a percentage never blocks the contract ');
  });

  await isolated('a transfer counts once the Admin confirms it, and a refusal is explained', async () => {
    await agree(percent); await pay('10000000');
    await rejects(() => declare('238001'), '23514', 'commission_changed'); await rejects(() => declare('238000', 'admin'), '42501');
    const k = key(); await cmd('clientA', 'declare', { projectId, amountMillimes: '238000' }, k); await cmd('clientA', 'declare', { projectId, amountMillimes: '238000' }, k);
    let c = await read(); eq(c.declaredMillimes, '238000'); eq(c.remainingMillimes, '0');
    const rows = async () => (await as('admin', () => one('select public.commission_admin_v1()'))).rows.filter(r => r.projectId === projectId);
    const [row] = await rows(); eq(row.amountMillimes, '238000'); eq(row.reference, c.account.reference);
    await rejects(() => cmd('clientA', 'confirm', { transferId: row.id }), '42501');
    await cmd('admin', 'reject', { transferId: row.id, reason: 'Rien reçu sur le compte' });
    c = await read(); eq(c.rejected, 'Rien reçu sur le compte'); eq(c.remainingMillimes, '238000');
    await declare('238000'); const done = await cmd('admin', 'confirm', { transferId: (await rows())[0].id }); eq(done.receivedMillimes, '238000'); eq((await rows()).length, 0);
    await rejects(() => cmd('admin', 'confirm', { transferId: row.id }), '23514', 'commission_changed');
    c = await read(); eq(c.confirmedMillimes, '238000'); eq(c.rejected, null);
    const seen = await as('clientA', async () => (await one('select public.my_notifications_s2(50,null,null,false,false)')).rows.filter(n => n.kind.startsWith('commission_')).map(n => `${n.kind}:${n.target_id === projectId}`).sort().join());
    eq(seen, 'commission_confirmed:true,commission_proposed:true,commission_rejected:true');
    for (const table of ['terms', 'charges', 'transfers', 'events']) await rejects(() => db.query(`delete from dao_private.commission_${table}`), '23514');
    await rejects(() => db.query('update dao_private.commission_terms set rate_bps=1'), '23514'); await rejects(() => db.query('update dao_private.commission_transfers set amount_millimes=1'), '23514');
  });

  // Contrats posés directement : leurs règles sont prouvées par work-contracts-cases.
  const contractEvent = (id, type, who) => db.query('insert into public.work_contract_events(contract_id,actor_id,actor_role,event_type) values($1,$2,$3,$4)', [id, U[who], who === 'clientA' ? 'client' : 'contractor', type]);
  const noContract = async () => { for (const { id } of (await db.query(`select id from public.work_contracts where project_id=$1 and dao_private.work_contract_state(id) not in ('withdrawn','replaced')`, [projectId])).rows) await contractEvent(id, 'withdrawn', 'clientA'); };
  const contract = async (content = {}) => { const id = await one(`insert into public.work_contracts(project_id,award_id,prepared_by,reference,content,content_hash)
    select $1,award_id,$2,'CT-'||upper(substr(md5(random()::text),1,8)),$4::jsonb,repeat('a',64) from public.award_items where id=$3 returning id`, [projectId, U.clientA, lot.id, JSON.stringify(content)]); await contractEvent(id, 'prepared', 'clientA'); return id; };

  await isolated('a fixed commission is due once the contract is signed by both, and holds the D.A.O. signature until received', async () => {
    await noContract(); await account(); await set(fixed); eq(await ready(), false, 'waiting for the Client ');
    await accept(); let c = await read(); eq(c.accepted, true); eq(c.remainingMillimes, '0', 'nothing to pay when accepting '); eq(c.locked, false);
    await rejects(() => declare('1428000'), '23514', 'commission_changed');
    await pay('10000000'); eq((await read()).remainingMillimes, '0', 'no percentage on top ');
    const id = await contract(); eq((await read()).remainingMillimes, '0', 'prepared is not signed ');
    await contractEvent(id, 'confirmed', 'proA'); eq((await read()).remainingMillimes, '1428000'); eq(await ready(), false);
    eq(await one(`select count(*)::int from public.notifications where user_id=$1 and kind='commission_due'`, [U.clientA]), 1);
    await set({ mode: 'fixed', fixedMillimes: '1000000' }); await rejects(() => declare('1428000'), '23514', 'commission_changed');
    await set(fixed); eq((await read()).accepted, true, 'back to the accepted one ');
    await declare('1428000'); eq(await ready(), false, 'declared is not received ');
    await rejects(() => set({ mode: 'none' }), '23514', 'commission_paid');
    const transferId = await one(`select id from dao_private.commission_transfers where project_id=$1 and state='declared'`, [projectId]);
    await cmd('admin', 'confirm', { transferId }); eq(await ready(), true); eq((await read()).locked, true);
    // Contrat refait après paiement : la commission n'est pas due deux fois et reste réglée.
    await contractEvent(id, 'replaced', 'clientA'); eq((await read()).locked, true); await contractEvent(await contract(), 'confirmed', 'proA'); eq((await read()).remainingMillimes, '0'); eq(await ready(), true);
  });

  await isolated('D.A.O. signs the contract only after the fixed commission, and can always ask for a correction', async () => {
    const signerId = randomUUID(); U = { ...U, signer: signerId };
    await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())', [signerId, 'signature@example.invalid']);
    await db.query("insert into public.user_roles(user_id,role) values($1,'dao_reviewer')", [signerId]);
    const dao = { userId: signerId, name: 'Nadia Exemple', quality: 'Gérante', company: 'D.A.O.', taxId: '0000000/A', address: 'Tunis' };
    await as('admin', () => one('select public.dao_signer_v1($1::jsonb)', [JSON.stringify(dao)]));
    await noContract(); await agree(fixed); const contractId = await contract({ dao }); await contractEvent(contractId, 'confirmed', 'proA');
    await db.exec("select set_config('request.jwt.claim.sub','',true)");
    const documentId = await one(`insert into public.documents(project_id,owner_id,object_path,original_name,mime_type,size_bytes,status,share_scope)
      values($1,$2,$3,'final.pdf','application/pdf',1000,'approved','owner_only') returning id`, [projectId, signerId, `project/${projectId}/${randomUUID()}`]);
    const answer = (action, input) => as('signer', () => one('select public.work_contract_dao_command_v1($1,$2::jsonb,$3)', [action, JSON.stringify({ contractId, ...input }), key()]));
    await rejects(() => answer('dao_sign', { documentId }), '23514', 'contract_commission_due');
    await db.exec('savepoint correction'); eq((await answer('dao_return', { reason: 'La CIN du Client manque.' })).state, 'dao_to_fix'); eq((await read()).remainingMillimes, '1428000', 'still due '); await db.exec('rollback to savepoint correction');
    await declare('1428000'); await rejects(() => answer('dao_sign', { documentId }), '23514', 'contract_commission_due');
    await cmd('admin', 'confirm', { transferId: await one(`select id from dao_private.commission_transfers where project_id=$1 and state='declared'`, [projectId]) });
    eq((await answer('dao_sign', { documentId })).state, 'dao_signed');
  });
}
