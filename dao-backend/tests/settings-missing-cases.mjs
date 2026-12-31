// Réglages manquants de l'Admin (29/12/2026) : sans changement rien ne bouge ; un réglage ne touche ni l'existant ni l'accord du Client.
import { randomUUID } from 'node:crypto';

export async function settingsMissingCases(db, test, { U }) {
  const eq = (a, b, label = '') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const rejects = async (fn, code, hint) => { await db.exec('savepoint refused'); try { await fn(); } catch (e) { await db.exec('rollback to savepoint refused'); eq(e.code, code, `[${e.message}] `); if (hint) eq(e.hint, hint); return; } throw Error('Unexpected success'); };
  const as = async (who, fn) => { await db.exec(`set local role authenticated; select set_config('request.jwt.claim.sub','${U[who]}',true)`); const r = await fn(); await db.exec('reset role'); return r; };
  const isolated = (name, fn) => test(`missing settings: ${name}`, async () => { await db.exec('begin'); try { await fn(); } finally { await db.exec('rollback'); } });
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const set = (key, value) => as('admin', () => db.query(`select public.admin_setting_command('set',$1)`, [JSON.stringify({ key, scope: 'global', value, reason: 'Essai du réglage' })]));
  const project = () => one(`insert into public.projects(client_id) values($1) returning id`, [U.clientA]);
  const rule = id => one('select dao_private.project_reception_rule($1)', [id]);
  const lot = (await db.query(`select ai.project_id, ai.contractor_id from public.award_items ai join public.awards a on a.id=ai.award_id and a.status<>'cancelled'
    join public.contractor_profiles cp on cp.id=ai.contractor_id join public.projects p on p.id=ai.project_id where ai.active and cp.user_id=$1 and p.client_id=$2 order by ai.created_at limit 1`, [U.proA, U.clientA])).rows[0];
  const add = async (name, email = `${randomUUID()}@example.invalid`) => { U[name] = randomUUID(); await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())', [U[name], email]); return email; };

  await isolated('the reception rule applies to new projects only, and the Client still changes it', async () => {
    const before = await project(); eq(await rule(before), 'none');
    await rejects(() => set('receptions.default_rule', 'always'), '22023');
    await set('receptions.default_rule', 'signed'); eq(await rule(before), 'none', 'existing project ');
    const after = await project(); eq(await rule(after), 'signed');
    await as('clientA', () => db.query(`select public.lot_reception_command_v1('set_rule',$1::jsonb,$2)`, [JSON.stringify({ projectId: after, rule: 'none' }), `rec-${randomUUID()}`]));
    eq(await rule(after), 'none');
  });

  await isolated('the suggested commission only fills the Admin form, VAT is frozen in each proposal', async () => {
    const id = lot.project_id, read = who => as(who, () => one('select public.commission_v1($1)', [id]));
    const cmd = (who, action, input) => as(who, () => one('select public.commission_command_v1($1,$2::jsonb,$3)', [action, JSON.stringify({ projectId: id, ...input }), `com-${randomUUID()}`]));
    await db.query(`update dao_private.subscription_rules set account_holder='D.A.O.', rib='10006035183598478831'`);
    eq((await read('admin')).defaults, { vatBps: 1900, percent: 0 }); eq((await read('clientA')).defaults, null);
    await set('commission.default_percent', 3); const start = await read('admin'); eq([start.mode, start.defaults.percent], ['none', 3], 'nothing proposed by itself ');
    await cmd('admin', 'set', { mode: 'percent', rateBps: 300 }); await cmd('clientA', 'accept', { termsId: (await read('clientA')).termsId });
    await set('commission.vat_percent', 7); let now = await read('clientA'); eq([now.vatBps, now.inForce.vatBps, now.accepted], [1900, 1900, true], 'accepted terms unchanged ');
    await cmd('admin', 'set', { mode: 'percent', rateBps: 300 }); now = await read('clientA'); eq([now.vatBps, now.inForce.vatBps, now.accepted], [700, 1900, false], 'new VAT needs a new agreement ');
  });

  await isolated('the shared report takes the configured duration, the Client keeps the choice', async () => {
    const cmd = input => as('clientA', () => one('select public.project_report_share_command_v1($1::jsonb)', [JSON.stringify({ projectId: lot.project_id, ...input })]));
    const days = row => Math.round((new Date(row.expiresAt) - Date.now()) / 86400000);
    eq((await cmd({ action: 'list' })).defaultDays, 14); await set('reports.share_days', 5);
    const made = await cmd({ action: 'create' }); eq([made.defaultDays, days(made.created[0])], [5, 5]);
    eq(days((await cmd({ action: 'create', days: 20 })).created[0]), 20);
  });

  await isolated('closing architects stops registration and new missions, except for someone already invited', async () => {
    const mail = await add('invitee'); await add('newArchi');
    const register = () => db.query(`select public.initialize_my_engineering_account('Essai',null,'Cabinet','{studies}')`);
    const invite = email => db.query(`select public.engineering_invite_v1($1,$2,null,'{plans}',false)`, [lot.project_id, email]);
    const services = async () => { await db.exec('set local role anon'); const r = await one('select public.open_services_v1()'); await db.exec('reset role'); return r; };
    eq(await services(), { reviews: true, engineering: true });
    await as('clientA', () => invite(mail)); await set('engineering.accounts', false); eq((await services()).engineering, false);
    await as('newArchi', () => rejects(register, '42501', 'engineering_closed')); await as('invitee', register);
    await as('clientA', () => rejects(() => invite('autre@example.invalid'), '42501', 'engineering_closed'));
  });

  await isolated('closing reviews stops new ones and keeps those already given', async () => {
    await db.query("update public.projects set project_stage='completed', confirmed_at=coalesce(confirmed_at,now()) where id=$1", [lot.project_id]);
    await db.exec("set local session_replication_role=replica"); await db.query('delete from public.contractor_reviews where project_id=$1', [lot.project_id]); await db.exec("set local session_replication_role=origin");
    const mine = () => as('clientA', async () => (await one('select public.my_review_opportunities()')).filter(x => x.project_id === lot.project_id && x.contractor_id === lot.contractor_id).length);
    const submit = () => db.query('select public.submit_contractor_review($1,$2,$3::jsonb)', [lot.project_id, lot.contractor_id, JSON.stringify({ rating: 5, comment: 'Travail soigné, équipe ponctuelle et chantier laissé propre.' })]);
    eq(await mine(), 1); await set('reviews.enabled', false); eq(await mine(), 0); await as('clientA', () => rejects(submit, '42501', 'reviews_closed'));
    await set('reviews.enabled', true).catch(() => undefined);
  });
}
