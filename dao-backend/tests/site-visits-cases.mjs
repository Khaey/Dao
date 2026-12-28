// Visites : des totaux anonymes écrits par le serveur, lus par l'Admin seulement.
export async function siteVisitsCases(db, test, { U, as }) {
  const eq = (a, b, label = '') => { if (a !== b) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const rejects = async (fn, code) => { try { await fn(); } catch (e) { eq(e.code, code, `[${e.message}] `); return; } throw Error('Unexpected success'); };
  const today = (await db.query(`select (now() at time zone 'Africa/Tunis')::date::text d`)).rows[0].d;
  const record = (day, visitors, views) => db.query('select public.record_site_visits_v1($1,$2,$3::jsonb)', [day, visitors, JSON.stringify(views)]);
  const read = async () => (await db.query('select public.site_visits_admin_v1() v')).rows[0].v;
  const service = async fn => { await db.exec('set role service_role'); try { return await fn(); } finally { await db.exec('reset role'); } };

  await test('site visits: only the server writes, only the Admin reads', async () => {
    await as('clientA', () => rejects(() => record(today, 1, { accueil: 1 }), '42501'));
    for (const who of ['clientA', 'proA', 'reviewer'].filter(name => U[name])) await as(who, () => rejects(read, '42501'));
    await db.exec('set role anon'); try { await rejects(read, '42501'); await rejects(() => record(today, 1, {}), '42501'); } finally { await db.exec('reset role'); }
  });
  await test('site visits: totals add up; unknown page, old day and negative values are refused', async () => {
    await service(async () => {
      await record(today, 2, { accueil: 3, simulateur: 1 }); await record(today, 1, { accueil: 2 });
      await rejects(() => record(today, 1, { '/app/secret': 1 }), '23514');
      await rejects(() => record('2020-01-01', 1, { accueil: 1 }), '22023');
      await rejects(() => record(today, -1, {}), '22023');
    });
    const data = await as('admin', read);
    eq(data.days.length, 30); eq(data.days[0].day, today); eq(data.days[0].visitors, 3); eq(Number(data.days[0].views), 6);
    eq(JSON.stringify(data.pages), JSON.stringify([{ page: 'accueil', views: 5 }, { page: 'simulateur', views: 1 }]));
    eq(data.accounts.length, Math.min(50, data.accounts_total)); eq('latest' in data.accounts[0], false);
  });
  await test('site visits: the last visit follows the open session, not only the login', async () => {
    await db.exec('begin');
    try {
      await db.exec(`alter table auth.users add column created_at timestamptz,add column last_sign_in_at timestamptz;
        create table auth.sessions(user_id uuid,created_at timestamptz,refreshed_at timestamp);
        update auth.users set created_at=now()-interval '3 days',last_sign_in_at=now()-interval '3 days';`);
      await db.query(`insert into auth.sessions values($1,now()-interval '3 days',now() at time zone 'UTC')`, [U.clientA]);
      await db.query('update auth.users set created_at=now() where id=$1', [U.proA]);
      const data = await as('admin', read);
      eq(data.accounts_today, 1); eq(data.days[0].signups, 1);
      eq(data.accounts.slice(0, 2).map(a => a.id).sort().join(), [U.clientA, U.proA].sort().join());
    } finally { await db.exec('rollback'); }
  });
}
