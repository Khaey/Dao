// #915 : valider un chantier crée ses lots dans la même transaction, sans doublon ni chantier sans lot.
import { randomUUID } from 'node:crypto';
export async function projectWithLotsCases(db, test, { U, gov, as }) {
  const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw Error(`Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const denied = async (fn, code) => { try { await fn(); } catch (e) { eq(e.code, code); return; } throw Error('Unexpected success'); };
  const create = async (id, project, lots) => (await db.query('select public.create_project_with_lots_v1($1,$2::jsonb,$3::jsonb) r', [id, JSON.stringify(project), JSON.stringify(lots ?? [])])).rows[0].r;
  const lotsOf = async id => (await db.query(`select t.code, v.title, v.scope, v.budget_millimes::text budget from public.project_requests r
    join public.project_request_versions v on v.request_id=r.id join public.trades t on t.id=v.trade_id where r.project_id=$1 order by v.title`, [id])).rows;
  const count = async id => (await db.query('select count(*)::int c from public.projects where id=$1', [id])).rows[0].c;
  const plumbing = (await db.query("select id from public.trades where code='plumbing'")).rows[0].id;
  const base = { title: ' Salle de bain ', description: 'Tout refaire', project_type: 'renovation', governorate_id: gov, indicative_budget_millimes: 5000000, usage_code: 'office', scale_code: 'small_works', exact_address: 'Rue privée' };

  await test('project with lots: no lot typed creates the first lot from the project', () => as('clientA', async () => {
    const id = randomUUID();
    eq(await create(id, { ...base, trade_id: plumbing }), { id, lots: 1, created: true });
    eq(await lotsOf(id), [{ code: 'plumbing', title: 'Salle de bain', scope: 'Tout refaire', budget: '5000000' }]);
    const p = (await db.query('select v.title, p.usage_code, v.scale_code, v.status, (select exact_address from public.project_private_details d where d.project_id=p.id) address from public.projects p join public.project_versions v on v.project_id=p.id where p.id=$1', [id])).rows;
    eq(p, [{ title: 'Salle de bain', usage_code: 'office', scale_code: 'small_works', status: 'draft', address: 'Rue privée' }]);
    eq(await create(id, { ...base, title: 'Autre' }), { id, created: false });
    eq((await lotsOf(id)).length, 1);
  }));
  await test('project with lots: unknown trade and empty description still give one usable lot', () => as('clientA', async () => {
    const id = randomUUID();
    await create(id, { title: 'Réparation', governorate_id: gov });
    eq(await lotsOf(id), [{ code: 'general_contractor', title: 'Réparation', scope: 'Réparation', budget: null }]);
  }));
  await test('project with lots: typed lots are kept as typed, without an extra one', () => as('clientA', async () => {
    const id = randomUUID();
    await create(id, base, [{ trade_id: plumbing, title: 'A eau', scope: 'Tuyaux', budget_millimes: 1000 }, { trade_id: plumbing }]);
    eq((await lotsOf(id)).map(l => [l.title, l.scope, l.budget]), [['A eau', 'Tuyaux', '1000'], ['Plomberie', 'Plomberie', null]]);
  }));
  await test('project with lots: any refused lot leaves no project behind', () => as('clientA', async () => {
    const id = randomUUID();
    await denied(() => create(id, base, [{ trade_id: plumbing }, { trade_id: randomUUID() }]), '23514');
    eq(await count(id), 0);
    await denied(() => create(id, { ...base, title: ' ' }), '23514');
    await denied(() => create(id, { ...base, desired_start_date: '2027-02-01', desired_end_date: '2027-01-01' }), '23514');
    await denied(() => create(id, base, [{ trade_id: plumbing, budget_millimes: -1 }]), '23514');
    eq(await count(id), 0);
  }));
  await test('project with lots: contractors, anonymous visitors and other clients are refused', async () => {
    const id = randomUUID();
    await as('clientA', () => create(id, base));
    await as('clientB', () => denied(() => create(id, base), '42501'));
    // Compte sans rôle Client : jamais transformé en Client par cette commande.
    const roles = (await db.query('delete from public.user_roles where user_id=$1 and role=$2 returning role', [U.proB, 'client'])).rows;
    await as('proB', () => denied(() => create(randomUUID(), base), '42501'));
    for (const { role } of roles) await db.query('insert into public.user_roles(user_id,role) values($1,$2)', [U.proB, role]);
    eq((await db.query("select has_function_privilege('anon','public.create_project_with_lots_v1(uuid,jsonb,jsonb)','execute') a, has_function_privilege('anon','dao_private.create_project_with_lots_v1(uuid,jsonb,jsonb)','execute') b")).rows[0], { a: false, b: false });
  });
}
