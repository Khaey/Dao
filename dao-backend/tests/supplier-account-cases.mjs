// #1088 — Compte « Fournisseur / Loueur » : interrupteur de l'Admin, inscription, dépôts, et aucun accès tiré du seul rôle.
import { randomUUID } from 'node:crypto';

export async function supplierAccountCases(db, test, { U, as }) {
  const eq = (a, b, label = '') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const rejects = async (fn, code, hint) => { try { await fn(); } catch (e) { eq(e.code, code, `[${e.message}] `); if (hint) eq(e.hint, hint); return; } throw Error('Unexpected success'); };
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const add = async name => { U[name] = randomUUID(); await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())', [U[name], `${name.toLowerCase()}@example.invalid`]); };
  const register = (activities, name = 'Matériaux Exemple') => db.query('select public.initialize_my_supplier_account($1,null,$2,$3)', ['Vendeur', name, activities]);
  const mine = () => one('select public.my_supplier_profile_v1()');
  const depot = input => one('select public.my_supplier_depot_v1($1)', [JSON.stringify(input)]);
  await add('vendeur'); await add('loueur');

  await test('supplier account: closed until the Admin opens it, readable before signing in', async () => {
    const open = async () => { await db.exec('set role anon'); try { return await one('select public.supplier_open_v1()'); } finally { await db.exec('reset role'); } };
    eq(await open(), false);
    await as('vendeur', () => rejects(() => register(['sale']), '42501', 'supplier_closed'));
    await as('proA', () => rejects(() => db.query(`select public.admin_setting_command('set',$1)`, [JSON.stringify({ key: 'suppliers.accounts', scope: 'global', value: true, reason: 'essai' })]), '42501'));
    await as('admin', () => db.query(`select public.admin_setting_command('set',$1)`, [JSON.stringify({ key: 'suppliers.accounts', scope: 'global', value: true, reason: 'Ouverture des fournisseurs' })]));
    eq(await open(), true);
  });

  await test('supplier account: registration is atomic, keeps one role and opens no project', async () => {
    await as('vendeur', async () => { for (const wrong of [[], ['admin'], null]) await rejects(() => register(wrong), '22023', 'supplier_activities'); await rejects(() => register(['sale'], ' '), '22023', 'supplier_name'); });
    eq(await one('select count(*)::int from public.user_roles where user_id=$1', [U.vendeur]), 0);
    await as('vendeur', () => register(['rent', 'sale', 'sale'])); await as('loueur', () => register(['rent'], 'Loc Exemple'));
    eq((await db.query('select role from public.user_roles where user_id=$1', [U.vendeur])).rows, [{ role: 'supplier' }]);
    for (const who of ['clientA', 'proA', 'archi', 'admin']) await as(who, () => rejects(() => register(['sale']), '42501'));
    await as('vendeur', () => rejects(() => db.query(`select public.initialize_my_account('A',null,'client',null)`), '42501'));
    await db.exec('set role anon'); try { await rejects(() => register(['sale']), '42501'); } finally { await db.exec('reset role'); }
    await as('vendeur', async () => { for (const table of ['projects', 'bids', 'project_members', 'contractor_profiles']) eq(await one(`select count(*)::int from public.${table}`), 0, `${table}: `); });
    await as('vendeur', () => rejects(() => db.query('select * from dao_private.supplier_profiles'), '42501'));
  });

  await test('supplier account: each shop handles only its own depots and delivery zones', async () => {
    const zones = (await db.query('select id from public.governorates order by name_fr limit 2')).rows.map(row => row.id);
    const good = { name: 'Dépôt La Marsa', address: '', activities: ['sale'], zones: [...zones, zones[0]] };
    const id = await as('vendeur', async () => {
      eq((await mine()).depots, []);
      await rejects(() => depot({ ...good, zones: [] }), '22023', 'supplier_zones'); await rejects(() => depot({ ...good, zones: [randomUUID()] }), '22023', 'supplier_zones');
      await rejects(() => depot({ ...good, name: ' ' }), '22023', 'supplier_depot'); await rejects(() => depot({ ...good, zones: ['x'] }), '22023', 'supplier_depot');
      await rejects(() => depot({ ...good, activities: [] }), '22023', 'supplier_activities');
      const saved = (await depot(good)).depots; eq([saved.length, saved[0].zones.length, saved[0].sells, saved[0].rents, saved[0].address], [1, zones.length, true, false, null]);
      const changed = (await depot({ ...good, id: saved[0].id, activities: ['rent', 'sale'], zones: [zones[0]] })).depots; eq([changed.length, changed[0].zones.length, changed[0].rents], [1, 1, true]);
      const profile = await one(`select public.update_my_supplier_profile_v1('Matériaux du Nord','{sale}')`); eq([profile.businessName, profile.sells, profile.rents], ['Matériaux du Nord', true, false]);
      return saved[0].id;
    });
    await as('loueur', async () => { eq((await mine()).depots, []); await rejects(() => depot({ ...good, id }), '42501'); await rejects(() => depot({ id, closed: true }), '42501'); });
    for (const who of ['clientA', 'proA', 'archi', 'admin']) await as(who, () => rejects(mine, '42501'));
    await as('vendeur', async () => { eq((await depot({ id, closed: true })).depots, []); await rejects(() => depot({ ...good, id }), '42501'); });
    eq(await one('select count(*)::int from dao_private.supplier_depots where id=$1', [id]), 1);
  });

  await test('supplier account: closing the switch stops new accounts, never the existing ones', async () => {
    eq(await as('vendeur', () => one(`select (public.my_notifications(20,null,null,false)->>'workspace')`)).catch(e => e.message), 'contractor');
    const current = await one(`select id from dao_private.setting_overrides o where key='suppliers.accounts' and dao_private.setting_override_live(o)`);
    await as('admin', () => db.query(`select public.admin_setting_command('clear',$1)`, [JSON.stringify({ key: 'suppliers.accounts', scope: 'global', expected_override_id: current, reason: 'Fin de l’essai' })]));
    eq(await one('select public.supplier_open_v1()'), false);
    await as('vendeur', async () => eq((await mine()).businessName, 'Matériaux du Nord'));
  });
}
