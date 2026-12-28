// #1014 — Compte « Architecte / Bureau d'études » : inscription, activités, et aucun accès tiré du seul rôle.
import { randomUUID } from 'node:crypto';

export async function engineeringAccountCases(db, test, { U, P, as }) {
  const eq = (a, b, label = '') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const rejects = async (fn, code) => { try { await fn(); } catch (e) { eq(e.code, code, `[${e.message}] `); return; } throw Error('Unexpected success'); };
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const register = (activities, practice = 'Atelier Exemple') => db.query('select public.initialize_my_engineering_account($1,null,$2,$3)', ['Architecte', practice, activities]);
  const add = async name => { U[name] = randomUUID(); await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())', [U[name], `${name.toLowerCase()}@example.invalid`]); };
  await db.exec(`create or replace function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;grant execute on function auth.jwt() to anon,authenticated,service_role;`);
  await add('archi'); await add('archiVide');

  await test('engineering account: registration is atomic, declares the ticked activities and gives no other profile', async () => {
    for (const wrong of [[], ['admin'], null]) await as('archiVide', () => rejects(() => register(wrong), '22023'));
    eq((await one('select count(*)::int n from public.user_roles where user_id=$1', [U.archiVide])).n, 0);
    await as('archi', () => register(['control', 'studies', 'control']));
    eq((await db.query('select role from public.user_roles where user_id=$1', [U.archi])).rows, [{ role: 'engineering' }]);
    eq(await one('select practice_name,activities,directory_visible from public.engineering_professionals where user_id=$1', [U.archi]), { practice_name: 'Atelier Exemple', activities: ['control', 'studies'], directory_visible: false });
    eq((await db.query('select specialty,review_status from public.engineering_qualifications where user_id=$1 order by 1', [U.archi])).rows,
      [{ specialty: 'quality_control', review_status: 'declared' }, { specialty: 'technical_studies', review_status: 'declared' }]);
    eq((await one('select count(*)::int n from public.contractor_profiles where user_id=$1', [U.archi])).n, 0);
    await db.exec('set role anon'); try { await rejects(() => register(['studies']), '42501'); } finally { await db.exec('reset role'); }
  });

  await test('engineering account: existing accounts cannot switch, activities change without losing a declaration', async () => {
    for (const who of ['clientA', 'proA', 'admin']) await as(who, () => rejects(() => register(['studies']), '42501'));
    await as('proA', () => rejects(() => db.query(`select public.update_my_engineering_profile('X','{studies}')`), '42501'));
    await as('archi', () => rejects(() => db.query(`select public.initialize_my_account('A',null,'client',null)`), '42501'));
    await as('archi', () => db.query(`select public.update_my_engineering_profile(null,'{control}')`));
    eq(await one('select practice_name,activities from public.engineering_professionals where user_id=$1', [U.archi]), { practice_name: null, activities: ['control'] });
    eq((await one('select count(*)::int n from public.engineering_qualification_events e join public.engineering_qualifications q on q.id=e.qualification_id where q.user_id=$1', [U.archi])).n, 2);
  });

  await test('engineering account: the role alone opens no project; a mission gives its name, then its notification', async () => {
    const sites = async () => (await one('select public.my_engineering_sites_v1() v')).v;
    const seen = () => as('archi', async () => ({
      projects: (await one('select count(*)::int n from public.projects')).n,
      offers: (await one('select count(*)::int n from public.bids')).n,
      members: (await one('select count(*)::int n from public.project_members')).n,
      sites: (await sites()).length,
    }));
    eq(await seen(), { projects: 0, offers: 0, members: 0, sites: 0 });
    const ownerId = (await one('select client_id from public.projects where id=$1', [P])).client_id;
    const owner = Object.keys(U).find(name => U[name] === ownerId); if (!owner) throw Error('project owner fixture missing');
    const mandate = await as(owner, async () => (await one(`select public.engineering_mandate_command('propose',null,$1,$2,'Contrôle des travaux',null,'{view_technical_scope,inspect}',null) id`, [P, U.archi])).id);
    eq(await seen(), { projects: 0, offers: 0, members: 0, sites: 1 });
    eq((await as('archi', sites))[0].project_id, P);
    eq((await one(`select count(*)::int n from public.notifications where user_id=$1 and kind='engineering_mandate_received'`, [U.archi])).n, 1);
    await as('archi', async () => eq((await one('select count(*)::int n from public.notifications')).n, 1));
    // L'alerte du téléphone (#1027) suit la même règle : il reçoit la sienne, et plus rien une fois la mission annulée.
    const phone = async () => (await one(`select dao_private.push_allowed(n) ok from public.notifications n where user_id=$1 and kind='engineering_mandate_received'`, [U.archi])).ok;
    eq(await phone(), true);
    await as('archi', () => db.query(`select public.engineering_mandate_command('decline',$1)`, [mandate]));
    eq(await phone(), false);
    eq(await seen(), { projects: 0, offers: 0, members: 0, sites: 0 });
  });
}
