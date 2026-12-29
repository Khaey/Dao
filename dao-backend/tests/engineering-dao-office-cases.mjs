// #1014 — Contrôle par le bureau d'études de D.A.O. : désigné par l'Admin, demandé par le Client, jamais commencé sans prix accepté.
export async function engineeringDaoOfficeCases(db, test, { U, as }) {
  const eq = (a, b, label = '') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const rejects = async (fn, code, hint) => { await db.exec('savepoint s'); try { await fn(); } catch (e) { eq(e.code, code, `[${e.message}] `); if (hint) eq(e.hint, hint, `[${e.message}] `); await db.exec('rollback to s'); return; } throw Error('Unexpected success'); };
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const project = await one("select id from public.projects where client_id=$1 and status<>'archived' order by created_at limit 1", [U.clientA]);
  const office = (userId, active) => one('select public.engineering_dao_office_v1($1)', [userId ? { userId, active } : null]);
  const request = () => one('select public.engineering_dao_request_v1($1)', [project]);
  const team = () => one('select public.engineering_team_v1($1)', [project]);
  const status = id => one('select status from public.engineering_mandates where id=$1', [id]);
  const mandate = (action, id) => one('select public.engineering_mandate_command($1,$2)', [action, id]);
  const isolated = (name, fn) => test(name, async () => { await db.exec('begin'); try {
    await db.query("update public.engineering_mandates set status='revoked',responded_at=now(),closed_at=now() where project_id=$1 and status in ('proposed','active')", [project]);
    await fn();
  } finally { await db.exec('rollback'); } });

  await isolated('dao office: nobody by default; only the admin names one engineering account', async () => {
    await as('clientA', async () => { eq((await team()).daoOffice, false); await rejects(request, '23514', 'office_unavailable'); });
    for (const who of ['clientA', 'archi', 'proA']) await as(who, () => rejects(() => office(U.archi, true), '42501'));
    await as('admin', async () => {
      eq(await office(), { userId: null });
      await rejects(() => office(U.clientA, true), '22023', 'office_account');
      eq(await office(U.archi, true), { userId: U.archi }); eq(await office(U.archi, true), { userId: U.archi });
    });
    eq(await one('select count(*)::int from dao_private.engineering_dao_offices'), 1);
    await as('clientA', async () => eq((await team()).daoOffice, true));
    await rejects(() => db.query('delete from dao_private.engineering_dao_offices'), '42501');
  });

  await isolated('dao office: the client asks, D.A.O. prices, and nothing starts before the client agrees', async () => {
    await as('admin', () => office(U.archi, true));
    for (const who of ['clientB', 'proA', 'archi', 'admin']) await as(who, () => rejects(request, '42501'));
    const id = await as('clientA', async () => { const first = await request(); eq(await request(), first); return first; });
    await as('clientA', async () => {
      const [mission] = (await team()).missions.filter(item => item.id === id);
      eq([mission.name, mission.daoOffice, mission.status, mission.missions], ['Le bureau d’études de D.A.O.', true, 'proposed', ['control']]);
    });
    await as('archi', () => rejects(() => mandate('accept', id), '23514', 'fee_missing'));
    eq(await status(id), 'proposed');
    const price = await as('archi', () => one("select public.engineering_fee_offer_v1($1,'visit',150000,null)", [id]));
    await as('archi', () => rejects(() => mandate('accept', id), '23514', 'fee_missing'));
    await as('clientA', async () => {
      const fee = (await one('select public.engineering_fees_v1($1)', [project])).find(item => item.mandateId === id);
      eq([fee.name, fee.daoOffice, fee.offer.state], ['Le bureau d’études de D.A.O.', true, 'open']);
      await one('select public.engineering_fee_answer_v1($1,true)', [price]);
    });
    eq(await status(id), 'active');
    await as('clientA', () => rejects(request, '23514', 'mission_control_taken'));
    // La mission en cours survit au changement de compte.
    await as('admin', () => office(U.archi, false)); eq(await status(id), 'active');
  });

  await isolated('dao office: removing the account closes the requests still waiting', async () => {
    await as('admin', () => office(U.archi, true));
    const id = await as('clientA', request);
    await as('admin', async () => eq(await office(U.archi, false), { userId: null }));
    eq(await status(id), 'declined');
    await as('clientA', async () => eq((await team()).daoOffice, false));
  });

  await isolated('dao office: an ordinary mission keeps its name and may still start without a price', async () => {
    await as('admin', () => office(U.archi, true));
    const { mandateId } = await as('clientA', () => one("select public.engineering_invite_v1($1,'archi@example.invalid',null,array['control'],false)", [project]));
    await as('clientA', async () => { eq((await team()).missions.find(item => item.id === mandateId).daoOffice, false); await rejects(request, '23514', 'mission_control_taken'); });
    await as('archi', () => mandate('accept', mandateId)); eq(await status(mandateId), 'active');
  });
}
