// Prix du marché : éteint sans date, médiane des Artisans, comptes liés et prix écartés, validation humaine, historique.
import { randomUUID } from 'node:crypto';

export async function marketPricesCases(db, test, { U, as }) {
  const eq = (a, b, label = '') => { if (a !== b) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const rpc = (action, input = {}) => one('select public.market_price_admin_v1($1,$2::jsonb)', [action, JSON.stringify(input)]);
  const CODE = 'btp_work_masonry';
  const refused = async (fn, code) => {
    await db.exec('savepoint s');
    try { await fn(); } catch (e) { eq(e.code, code, `[${e.message}] `); await db.exec('rollback to savepoint s'); return; }
    throw Error('Unexpected success');
  };
  const inside = async fn => { await db.exec('begin'); try { await fn(); } finally { await db.exec("rollback;reset role;select set_config('request.jwt.claim.sub','',false)"); } };
  const row = async (code = CODE) => (await as('admin', () => rpc('market_list'))).rows.find(r => r.code === code);
  const settings = values => db.query(`insert into public.market_price_settings(${['quotes_from', ...Object.keys(values)]}) values(${['current_date-300', ...Object.values(values).map(v => typeof v === 'string' ? `'${v}'` : v)]})`);

  async function world() {
    const works = (await db.query('select id from public.project_work_items limit 1')).rows;
    const lots = (await db.query(`select distinct on (p.project_id) p.id publication_id,p.project_id,pr.request_version_id,rv.request_id from public.publications p
      join public.publication_requests pr on pr.publication_id=p.id join public.project_request_versions rv on rv.id=pr.request_version_id order by p.project_id,p.created_at desc`)).rows;
    if (lots.length < 4) throw Error('fixture: four published projects expected');
    const artisan = async () => { const user = randomUUID(); await db.query('insert into auth.users(id,email) values($1,$2)', [user, `${user}@example.invalid`]);
      return { user, id: await one("insert into public.contractor_profiles(user_id,business_name) values($1,'Artisan Exemple') returning id", [user]) }; };
    const quote = async (who, lot, price, { daysAgo = 5, status = 'submitted', code = CODE, unit = 'm2', ...line } = {}) => {
      const l = lots[lot], extra = { price_tax: 'ht', supply: 'included', ...line };
      const bid = await one('insert into public.bids(project_id,contractor_id,publication_id) values($1,$2,$3) returning id', [l.project_id, who.id, l.publication_id]);
      const version = await one("insert into public.bid_versions(bid_id,project_id,version_no,contractor_id,publication_id,expires_at) values($1,$2,1,$3,$4,now()+interval '9 days') returning id", [bid, l.project_id, who.id, l.publication_id]);
      const item = await one("insert into public.bid_items(bid_version_id,project_id,request_version_id,request_id,contractor_id,price_millimes,duration_days,inclusions) values($1,$2,$3,$4,$5,1000,5,'Pose') returning id", [version, l.project_id, l.request_version_id, l.request_id, who.id]);
      await db.query(`insert into public.bid_quote_lines(bid_version_id,bid_item_id,position,designation,unit,quantity_milli,unit_price_millimes,work_item_id,work_code,unit_code,price_tax,supply,quality,delivery)
        values($1,$2,1,'Maçonnerie','m²',20000,$3,$4,$5,$6,$7,$8,$9,$10)`, [version, item, price, works[0].id, code, unit, extra.price_tax ?? null, extra.supply ?? null, extra.quality ?? null, extra.delivery ?? null]);
      await db.query("update public.bid_versions set status='submitted',submitted_at=now()-make_interval(days=>$2) where id=$1", [version, daysAgo]);
      if (status === 'withdrawn') await db.query("update public.bid_versions set status='withdrawn',validity='obsolete',withdrawn_at=now(),withdrawn_by=$2 where id=$1", [version, who.user]);
      return { bid, version, item };
    };
    const several = async (prices, options) => { const all = []; for (const [i, price] of prices.entries()) { const who = await artisan(); await quote(who, i % 4, price, options); all.push(who); } return all; };
    return { lots, artisan, quote, several };
  }

  await test('market prices: admin only, append-only, and no quote is read before the announced date', () => inside(async () => {
    const { several } = await world();
    eq(await one("select to_char(quotes_from,'YYYY-MM-DD') from public.market_price_settings order by id desc limit 1"), '2026-12-29', 'announced start: ');
    await db.query('insert into public.market_price_settings default values');
    await several([51000, 51000, 51000, 51000, 51000, 51000]);
    for (const who of ['clientA', 'proA']) await as(who, () => refused(() => rpc('market_list'), '42501'));
    const first = await as('admin', () => rpc('market_list'));
    eq(first.settings.quotesFrom, null); eq(first.rows.every(r => r.artisans === 0 && r.state === 'wait'), true);
    eq(first.rows.find(r => r.code === CODE).amount, 45000);
    await refused(() => db.query('update public.market_price_settings set months=1'), '23514');
    const { id, ...rest } = first.settings, save = change => rpc('market_settings', { ...rest, expectedId: String(id), ...change });
    const day = n => one("select to_char((now() at time zone 'Africa/Tunis')::date+$1::int,'YYYY-MM-DD')", [n]);
    const yesterday = await day(-1), today = await day(0);
    const saved = await as('admin', async () => {
      await refused(() => save({ quotesFrom: yesterday }), '22023');
      await refused(() => save({ minArtisans: 1 }), '23514');
      await refused(() => save({ expectedId: '0' }), '40001');
      await refused(() => save({ autre: 1 }), '22023');
      return save({ quotesFrom: today, minArtisans: 6 });
    });
    eq(saved.settings.quotesFrom, today); eq(saved.settings.minArtisans, 6);
    eq((await row()).artisans, 0, 'quotes sent before the date: ');
  }));

  await test('market prices: median, linked accounts, outliers and incomparable quotes', () => inside(async () => {
    const { several, quote, artisan, lots } = await world();
    await settings({});
    const four = await several([48000, 50000, 51000, 55000]);
    let r = await row(); eq(r.state, 'wait'); eq(r.artisans, 4); eq('market' in r, false, 'hidden below the minimum: ');
    // Deux comptes au même téléphone, puis un compte du Client du chantier : aucun nouvel Artisan.
    const twin = await artisan(); await db.query("insert into public.profile_contacts(user_id,phone_e164) values($1,'+21620111222'),($2,'+21620111222')", [four[3].user, twin.user]); await quote(twin, 0, 55000);
    const friend = await artisan(), client = await one('select client_id from public.projects where id=$1', [lots[1].project_id]);
    await db.query("insert into public.profile_contacts(user_id,phone_e164) values($1,'+21620333444') on conflict(user_id) do update set phone_e164=excluded.phone_e164", [client]);
    await db.query("insert into public.profile_contacts(user_id,phone_e164) values($1,'+21620333444')", [friend.user]); await quote(friend, 1, 52000);
    eq((await row()).artisans, 4, 'linked accounts: ');
    // TTC ramené en HT ; pose seule, taxe non précisée, livraison en plus, devis retiré et prix extrême : hors calcul.
    await quote(await artisan(), 2, 60690, { price_tax: 'ttc' });
    await quote(await artisan(), 0, 20000, { supply: 'labour_only' }); await quote(await artisan(), 0, 51000, { price_tax: null }); await quote(await artisan(), 0, 51000, { delivery: 'extra' });
    await quote(await artisan(), 1, 51000, { status: 'withdrawn' }); await quote(await artisan(), 3, 140000);
    r = await row();
    eq([r.artisans, r.projects, r.market, r.low, r.high].join(), '5,4,51000,48000,55000'); eq([r.excluded.high, r.excluded.low, r.excluded.other].join(), '1,0,3');
    eq(r.linked, true); eq(r.state, 'todo'); eq(r.proposed, 51000); eq(r.capped, false); eq(r.trust, 'good', 'paper quotes agree: '); eq(r.outside.kind, 'paper'); eq(r.outside.amount, 45000); eq(r.byRegion, null);
    if (JSON.stringify(r).includes('Artisan Exemple')) throw Error('no individual Artisan may leave the calculation');
    await settings({ effect: 'none', split_region: true }); r = await row(); eq(r.state, 'shown'); eq(Array.isArray(r.byRegion), true);
    await as('admin', () => refused(() => rpc('market_accept', { code: CODE, expectedRevision: r.revision, proposed: 51000 }), '40001'));
    await settings({ months: 1 }); eq((await row()).artisans, 5);
  }));

  await test('market prices: recent, awarded quotes weigh more but never one Artisan alone; sudden moves are flagged', () => inside(async () => {
    const { several, quote, artisan } = await world();
    await settings({});
    await several([46000, 46000, 46000], { daysAgo: 250 }); await several([60000, 60000]);
    let r = await row(); eq(r.market, 60000, 'recent quotes: '); eq(r.trend, 'rise'); eq(r.trust, 'medium');
    await settings({ weight_recent: false }); eq((await row()).market, 46000, 'same weight: ');
    const busy = await artisan(); for (const lot of [0, 1, 2, 3]) await quote(busy, lot, 60000);
    eq((await row()).market, 53000, 'four quotes of one Artisan count once: ');
  }));

  await test('market prices: D09 uses one median voice per professional and period', () => inside(async () => {
    const trendMedian = values => one('select dao_private.market_price_trend_median($1::jsonb)', [JSON.stringify(values)]);
    const voice = (id, price, count = 1) => Array.from({ length: count }, () => ({ voice: id, price }));
    const baseline = ['a', 'b', 'c', 'd', 'e'].flatMap(id => voice(id, 10000));
    const recent = ['a', 'b', 'c', 'd'].flatMap(id => voice(id, 10000)).concat(voice('e', 13000, 6));
    eq(Number(await trendMedian(baseline)), 10000, 'five reference voices: ');
    eq(Number(await trendMedian(recent)), 10000, 'four voices at 100 plus one voice at 130: ');
    eq(Number(await trendMedian(recent.filter(x => x.voice !== 'e'))), 10000, 'after removing the fifth professional: ');
    eq(Number(await trendMedian(voice('same', 13000, 6))), 13000, 'six equal observations remain one voice: ');
    eq(Number(await trendMedian(voice('same', 10000, 5).concat(voice('same', 16000)))), 10000,
      'intra-professional median ignores a single high observation: ');
  }));

  await test('market prices: a person accepts or keeps; the change is capped, traced and never repeated on the same quotes', () => inside(async () => {
    const { several } = await world();
    await settings({});
    await several([64000, 64000, 65000, 66000, 66000]);
    const before = await row(); eq(before.market, 65000); eq(before.proposed, 54000, 'at most +20 %: '); eq(before.capped, true); eq(before.trust, 'medium', 'far from the independent source: ');
    const input = { code: CODE, expectedRevision: before.revision, proposed: before.proposed };
    await as('clientA', () => refused(() => rpc('market_accept', input), '42501'));
    await as('admin', async () => { await refused(() => rpc('market_accept', { ...input, proposed: 65000 }), '40001'); await refused(() => rpc('market_accept', { ...input, expectedRevision: 1 }), '40001'); });
    await db.exec('savepoint kept');
    await as('admin', () => rpc('market_keep', input)); let after = await row(); eq(after.state, 'kept'); eq(after.amount, 45000); eq(after.revision, before.revision);
    await several([75000, 76000, 76000, 77000, 77000, 78000]); eq((await row()).state, 'todo', 'quotes moved again: ');
    await db.exec('rollback to savepoint kept');
    await as('admin', () => rpc('market_accept', input));
    after = await row(); eq(after.amount, 54000); eq(after.revision, before.revision + 1); eq(after.state, 'ok', 'same quotes cannot push twice: ');
    eq((await db.query("select value_min,value_avg,value_max,created_by from public.btp_sim_rate_revisions v join public.btp_sim_rates r on r.id=v.rate_id where r.code=$1 order by revision desc limit 1", [CODE])).rows.map(v => [v.value_min, v.value_avg, v.value_max, v.created_by].join())[0], `43000,54000,65000,${U.admin}`);
    eq(Number(await one('select amount_avg_minor from dao_private.btp_dao_price_list_v1() where work_code=$1', [CODE])), 54000, 'simulator and estimate read it: ');
    const decision = (await db.query('select * from public.market_price_decisions')).rows; eq(decision.length, 1); eq(decision[0].decision, 'accepted'); eq(decision[0].evidence.artisans, 5);
    await refused(() => db.query('delete from public.market_price_decisions'), '23514');
  }));

  await test('market prices: an Artisan can refuse, only for themselves, and come back', () => inside(async () => {
    const { several } = await world();
    await settings({});
    const all = await several([51000, 51000, 51000, 51000, 51000, 51000]);
    eq((await row()).artisans, 6);
    const own = fn => (async () => { await db.exec('set local role authenticated'); await db.query("select set_config('request.jwt.claim.sub',$1,true)", [all[0].user]); try { return await fn(); } finally { await db.exec('reset role'); } })();
    eq(await own(() => one('select public.my_market_prices_choice()')), true, 'default: ');
    eq(await own(() => one('select public.set_my_market_prices_choice(false)')), false);
    eq(await own(() => one('select public.my_market_prices_choice()')), false);
    eq((await row()).artisans, 5, 'the refused quotes are left out: ');
    eq(await one('select count(*)::int from public.contractor_profiles where market_prices_refused'), 1);
    await as('clientA', () => refused(() => db.query('select public.set_my_market_prices_choice(false)'), '42501'));
    eq(await own(() => one('select public.set_my_market_prices_choice(true)')), true);
    eq((await row()).artisans, 6);
  }));

  await test('market prices: a work without a D.A.O. price receives its first price; a lump sum is never compared', () => inside(async () => {
    const { several } = await world();
    await settings({});
    const work = (await db.query(`select w.code,w.unit_code,w.label_fr from public.btp_works w join public.btp_catalog_versions v on v.id=w.catalog_version_id where v.status='published' and w.unit_code<>'package'
      and not exists(select 1 from public.btp_sim_rates r where r.code=w.code) limit 1`)).rows[0];
    await several([9000, 9000, 9400, 9500, 9600], { code: work.code, unit: work.unit_code });
    await several([9000, 9000, 9400, 9500, 9600], { code: 'btp_work_kitchen', unit: 'package' });
    eq(await row('btp_work_kitchen'), undefined);
    const r = await row(work.code); eq(r.amount, null); eq(r.proposed, 9400); eq(r.state, 'todo'); eq(r.label, work.label_fr); eq(r.trust, 'medium');
    await as('admin', () => rpc('market_accept', { code: work.code, expectedRevision: null, proposed: 9400 }));
    const next = await row(work.code); eq(next.amount, 9400); eq(next.revision, 1); eq(next.state, 'ok');
  }));

  // Analyse des devis pour le Client : fermée par défaut, réservée au Client du chantier, liée à son accord sur la commission.
  const analysisWorld = async () => {
    const w = await world(), lot = w.lots[0], client = await one('select client_id from public.projects where id=$1', [lot.project_id]);
    await db.exec('set local session_replication_role=replica');
    await db.query(`update public.publication_requests set works_scope=$2::jsonb where publication_id=$1 and request_version_id=$3`, [lot.publication_id, JSON.stringify([
      { id: 'w1', label: 'Maçonnerie', workCode: CODE, unitCode: 'm2' }, { id: 'w2', label: 'Unité différente', workCode: CODE, unitCode: 'ml' }, { id: 'w3', label: 'Ouvrage libre', workCode: null, unitCode: 'm2' }]), lot.request_version_id]);
    await db.exec('set local session_replication_role=origin');
    const by = async (user, fn) => { await db.exec('set local role authenticated'); await db.query("select set_config('request.jwt.claim.sub',$1,true)", [user]); try { return await fn(); } finally { await db.exec('reset role'); } };
    const read = (user = client) => by(user, () => one('select public.offer_analysis_v1($1)', [lot.publication_id]));
    // Nouvelle version du même devis, l'ancienne étant remplacée comme à l'envoi réel.
    const revise = async (who, old, price, status = 'submitted') => {
      const version = await one("insert into public.bid_versions(bid_id,project_id,version_no,contractor_id,publication_id,expires_at) values($1,$2,2,$3,$4,now()+interval '9 days') returning id", [old.bid, lot.project_id, who.id, lot.publication_id]);
      const item = await one("insert into public.bid_items(bid_version_id,project_id,request_version_id,request_id,contractor_id,price_millimes,duration_days,inclusions) values($1,$2,$3,$4,$5,1000,5,'Pose') returning id", [version, lot.project_id, lot.request_version_id, lot.request_id, who.id]);
      await db.query(`insert into public.bid_quote_lines(bid_version_id,bid_item_id,position,designation,unit,quantity_milli,unit_price_millimes,work_item_id,work_code,unit_code,price_tax,supply)
        select $1,$2,1,designation,unit,quantity_milli,$3,work_item_id,work_code,unit_code,price_tax,supply from public.bid_quote_lines where bid_version_id=$4`, [version, item, price, old.version]);
      await db.query("update public.bid_versions set status='superseded',validity='obsolete' where id=$1", [old.version]);
      await db.query("update public.bid_versions set status='submitted',submitted_at=clock_timestamp() where id=$1", [version]);
      if (status === 'withdrawn') await db.query("update public.bid_versions set status='withdrawn',validity='obsolete',withdrawn_at=now(),withdrawn_by=$2 where id=$1", [version, who.user]);
    };
    const views = () => one('select count(*)::int from dao_private.offer_analysis_views');
    return { ...w, lot, client, by, read, revise, views };
  };

  await test('offer analysis: closed by default, opened by an Admin, only for the Client of the project', () => inside(async () => {
    eq(JSON.stringify((await db.query("select client_analysis, to_char(quotes_from,'YYYY-MM-DD') start from public.market_price_settings order by id desc limit 1")).rows[0]), '{"client_analysis":true,"start":"2026-12-29"}', 'opened by the owner, other settings kept: ');
    await db.query('insert into public.market_price_settings default values');
    const { lot, client, by, read, quote, artisan, views } = await analysisWorld();
    await quote(await artisan(), 0, 50000);
    eq((await read()).state, 'off'); eq(await views(), 0, 'nothing was shown: ');
    const now = (await as('admin', () => rpc('market_list'))).settings; eq(now.clientAnalysis, false);
    const { id, clientAnalysis, ...older } = now;
    const opened = await as('admin', () => rpc('market_settings', { ...older, clientAnalysis: true, expectedId: String(id) })); eq(opened.settings.clientAnalysis, true);
    const kept = await as('admin', () => rpc('market_settings', { ...older, expectedId: String(opened.settings.id) })); eq(kept.settings.clientAnalysis, true, 'an older screen keeps it: ');
    const got = await read(); eq(got.state, 'open'); eq(got.vatPercent, 19);
    eq(got.prices.length, 1, 'same work and same unit only: '); eq(got.prices[0].workId, 'w1'); eq(got.prices[0].trust, 'medium');
    const range = (await db.query('select amount_min_minor low, amount_max_minor high from dao_private.btp_dao_price_list_v1() where work_code=$1', [CODE])).rows[0];
    eq([got.prices[0].low, got.prices[0].high].join(), [range.low, range.high].join());
    const stranger = (await artisan()).user;
    for (const user of [stranger, U.admin, client === U.clientB ? U.clientA : U.clientB]) await by(user, () => refused(() => one('select public.offer_analysis_v1($1)', [lot.publication_id]), '42501'));
    await by(client, () => refused(() => one('select count(*) from dao_private.offer_analysis_views'), '42501'));
    await read(); eq(await views(), 1, 'first view kept once: ');
    await refused(() => db.query('delete from dao_private.offer_analysis_views'), '23514');
  }));

  await test('offer analysis: a proposed commission is accepted first; an accepted one stays enough', () => inside(async () => {
    const { lot, client, read, quote, artisan, views } = await analysisWorld();
    await quote(await artisan(), 0, 50000); await settings({ client_analysis: true });
    const terms = accepted => db.query(`insert into dao_private.commission_terms(project_id,mode,rate_bps,created_by,accepted_at,accepted_by) values($1,'percent',200,$2,${accepted ? 'now()' : 'null'},${accepted ? '$3' : 'null'})`, accepted ? [lot.project_id, U.admin, client] : [lot.project_id, U.admin]);
    await terms(false); const locked = await read(); eq(JSON.stringify(locked), '{"state":"locked","works":1}', 'no price before the agreement: '); eq(await views(), 0);
    await db.query('update dao_private.commission_terms set accepted_at=now(),accepted_by=$2 where project_id=$1', [lot.project_id, client]); eq((await read()).state, 'open');
    await terms(false); eq((await read()).state, 'open', 'a new proposal does not take it back: ');
  }));

  await test('offer analysis: a quote revised after the Client saw it no longer feeds market prices', () => inside(async () => {
    const { read, quote, artisan, revise } = await analysisWorld();
    await settings({ client_analysis: true, min_artisans: 3, min_projects: 2 });
    const a = await artisan(), b = await artisan(), c = await artisan(), late = await artisan();
    const qa = await quote(a, 0, 50000), qb = await quote(b, 0, 50000); await quote(c, 1, 50000);
    await revise(b, qb, 52000);
    const prices = async () => (await db.query('select price::int from dao_private.market_price_quotes_v1() where code=$1 order by 1', [CODE])).rows.map(r => r.price).join();
    eq(await prices(), '50000,50000,52000', 'before the analysis the last version counts: ');
    eq((await read()).state, 'open');
    await db.query('select pg_sleep(0.01)');
    await revise(a, qa, 41000); eq(await prices(), '50000,50000,52000', 'the price before the analysis is kept: ');
    const ql = await quote(late, 0, 48000, { daysAgo: -1 });
    eq(await prices(), '48000,50000,50000,52000', 'a first offer sent later still counts: ');
    await revise(late, ql, 40000); eq(await prices(), '48000,50000,50000,52000');
    await db.query("update public.bid_versions set status='withdrawn',validity='obsolete',withdrawn_at=now(),withdrawn_by=$2 where bid_id=$1 and version_no=2", [qa.bid, a.user]);
    eq(await prices(), '48000,50000,52000', 'a withdrawn offer leaves entirely: ');
  }));
}
