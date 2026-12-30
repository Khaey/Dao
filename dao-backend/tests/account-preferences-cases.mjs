// Paramètres de chaque profil : une préférence remplit d'avance, ne s'engage jamais seule et n'appartient qu'à son compte.
import { randomUUID } from 'node:crypto';

export async function accountPreferencesCases(db, test, { U }) {
  const eq = (a, b, label = '') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const rejects = async (fn, code, hint) => { await db.exec('savepoint refused'); try { await fn(); } catch (e) { await db.exec('rollback to savepoint refused'); eq(e.code, code, `[${e.message}] `); if (hint) eq(e.hint, hint); return; } throw Error(`Unexpected success`); };
  const login = who => db.exec(`set local role authenticated; select set_config('request.jwt.claim.sub','${U[who]}',true)`);
  const as = async (who, fn) => { await login(who); const r = await fn(); await db.exec('reset role'); return r; };
  const isolated = (name, fn) => test(`profile settings: ${name}`, async () => { await db.exec('begin'); try { await fn(); } finally { await db.exec('rollback'); } });
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const read = who => as(who, () => one('select public.my_account_preferences_v1()'));
  const save = (who, input) => as(who, () => one('select public.update_my_account_preferences_v1($1)', [JSON.stringify(input)]));
  const refuse = async (who, input, code, hint) => { await login(who); await rejects(() => db.query(`select public.update_my_account_preferences_v1($1)`, [JSON.stringify(input)]), code, hint).catch(e => { throw Error(`${JSON.stringify(input)} ${e.message}`); }); await db.exec('reset role'); };
  const project = () => one('insert into public.projects(client_id) values($1) returning id', [U.clientA]);
  const team = id => as('clientA', () => one('select public.engineering_team_v1($1)', [id]));
  const lot = (await db.query(`select ai.project_id, ai.contractor_id from public.award_items ai join public.awards a on a.id=ai.award_id and a.status<>'cancelled'
    join public.contractor_profiles cp on cp.id=ai.contractor_id join public.projects p on p.id=ai.project_id where ai.active and cp.user_id=$1 and p.client_id=$2 order by ai.created_at limit 1`, [U.proA, U.clientA])).rows[0];
  const RIB = '10006035183598478831';

  await isolated('each profile only writes its own choices, partly and privately', async () => {
    const start = await read('clientA');
    eq([start.controller, start.contract, start.receptionRule, start.hideAmounts, start.account, start.priceTax, start.quoteDays, start.acceptsMissions, start.visitMillimes], ['me', false, 'none', false, null, null, null, true, null]);
    await save('clientA', { hideAmounts: true }); const now = await save('clientA', { contract: true }); eq([now.hideAmounts, now.contract], [true, true], 'partial update ');
    eq((await read('clientB')).hideAmounts, false, 'other account ');
    for (const input of [{ priceTax: 'ttc' }, { acceptsMissions: false }]) await refuse('clientA', input, '42501');
    for (const input of [{ contract: true }, { priceTax: 'ht' }, { acceptsMissions: false }]) await refuse('loueur', input, '42501');
    for (const input of [{}, [], { inconnu: 1 }, { controller: 'autre' }, { controller: null }, { contract: 'oui' }]) await refuse('clientA', input, '22023');
    for (const input of [{ quoteDays: 20 }, { quoteDays: 'x' }, { account: { holder: 'Sté Essai', rib: '1' } }, { account: { holder: '', rib: RIB } }, { account: { rib: RIB } }]) await refuse('proA', input, '22023');
    await login('proA'); await rejects(() => db.query('select * from dao_private.account_preferences'), '42501'); await db.exec('reset role');
    await db.exec('set local role anon'); await rejects(() => db.query('select public.my_account_preferences_v1()'), '42501'); await db.exec('reset role');
    const pro = await save('proA', { priceTax: 'ht', quoteDays: 15, account: { holder: ' Sté Essai ', rib: RIB } });
    eq([pro.priceTax, pro.quoteDays, pro.account], ['ht', 15, { rib: RIB, holder: 'Sté Essai' }]);
    eq((await save('proA', { priceTax: null, account: null })).account, null);
  });

  await isolated('the Client choices apply to new projects only, before the Admin default', async () => {
    const before = await project(), rule = id => one('select dao_private.project_reception_rule($1)', [id]);
    await save('clientA', { receptionRule: 'agreement', controller: 'architect' }); const after = await project();
    eq([await rule(before), await rule(after)], ['none', 'agreement']); eq([(await team(before)).wish, (await team(after)).wish], [null, 'architect']);
    await as('admin', () => db.query(`select public.admin_setting_command('set',$1)`, [JSON.stringify({ key: 'receptions.default_rule', scope: 'global', value: 'signed', reason: 'Essai du réglage' })]));
    eq((await read('clientB')).receptionRule, 'signed', 'the Admin default is shown '); await save('clientA', { receptionRule: 'none' }); eq(await rule(await project()), 'none');
    eq((await team(after)).missions, [], 'nobody is invited ');
    await login('proA'); await rejects(() => db.query('select public.forget_project_controller_wish_v1($1)', [after]), '42501'); await db.exec('reset role');
    await as('clientA', () => db.query('select public.forget_project_controller_wish_v1($1)', [after])); eq((await team(after)).wish, null);
  });

  await isolated('the contract is only suggested, once, after the Artisan is chosen', async () => {
    const count = () => one(`select count(*)::int from public.notifications where kind='contract_suggested' and user_id=$1`, [U.clientA]);
    const award = () => db.query(`insert into public.awards(project_id,contractor_id,status) values($1,$2,'confirmed')`, [lot.project_id, lot.contractor_id]);
    await award(); eq(await count(), 0); await save('clientA', { contract: true }); const contracts = await one('select count(*)::int from public.work_contracts'); await award(); await award(); eq(await count(), 1);
    eq(await one('select count(*)::int from public.work_contracts'), contracts, 'no contract is created ');
    await db.query(`select set_config('request.jwt.claim.sub',$1,true)`, [U.clientA]); eq(await one(`select dao_private.notification_visible(n) from public.notifications n where kind='contract_suggested'`), true);
    await db.query(`select set_config('request.jwt.claim.sub',$1,true)`, [U.clientB]); eq(await one(`select dao_private.notification_visible(n) from public.notifications n where kind='contract_suggested'`), false);
  });

  await isolated('the saved bank account fills the payment request, for its owner only', async () => {
    const account = async who => { const all = JSON.stringify(await as(who, () => one('select public.lot_payments_snapshot_v1($1)', [lot.project_id]))); return all.includes(RIB) && all.includes('Sté Des Paramètres'); };
    await save('proA', { account: { holder: 'Sté Des Paramètres', rib: RIB } }); eq([await account('proA'), await account('clientA')], [true, false]);
  });

  await isolated('a paused Architecte gets no new mission by any path', async () => {
    U.pauseArchi = randomUUID(); const mail = `${randomUUID()}@example.invalid`; await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())', [U.pauseArchi, mail]);
    await as('pauseArchi', () => db.query(`select public.initialize_my_engineering_account('Essai',null,'Cabinet','{studies}')`));
    const id = await project(), invite = (email, person) => db.query(`select public.engineering_invite_v1($1,$2,$3,'{control}',false)`, [id, email, person]);
    const now = await save('pauseArchi', { acceptsMissions: false, visitMillimes: 150000 }); eq([now.acceptsMissions, now.visitMillimes], [false, '150000']); await refuse('pauseArchi', { visitMillimes: 0 }, '22023');
    await login('clientA'); await rejects(() => invite(mail, null), '23514', 'mission_paused'); await rejects(() => invite(null, U.pauseArchi), '23514', 'mission_paused');
    await rejects(() => db.query(`select public.engineering_mandate_command('propose',null,$1,$2,'Essai',null,'{view_technical_scope}',null)`, [id, U.pauseArchi]), '23514', 'mission_paused'); await db.exec('reset role');
    await save('pauseArchi', { acceptsMissions: true }); await as('clientA', () => invite(mail, null)); eq((await team(id)).missions.length, 1);
    await save('pauseArchi', { acceptsMissions: false }); eq((await team(id)).missions.length, 1, 'a mission already given stays ');
  });
}
