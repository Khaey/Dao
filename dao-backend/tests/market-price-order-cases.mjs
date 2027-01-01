// #1123 D08 : deux lignes comparables ou non du même ouvrage et de la même unité dans un même devis.
// Le prix comparable doit rester le même quel que soit l'ordre d'insertion (PGlite jetable).
import { randomUUID } from 'node:crypto';

export async function marketPriceOrderCases(db, test) {
  const eq = (a, b, label = '') => { if (a !== b) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const CODE = 'btp_work_masonry';
  const inside = async fn => { await db.exec('begin'); try { await fn(); } finally { await db.exec('rollback'); } };
  const lots = (await db.query(`select distinct on (p.project_id) p.id publication_id,p.project_id,pr.request_version_id,rv.request_id from public.publications p
    join public.publication_requests pr on pr.publication_id=p.id join public.project_request_versions rv on rv.id=pr.request_version_id order by p.project_id,p.created_at desc`)).rows;
  await db.exec('create temp table if not exists d08_work as select * from public.project_work_items limit 1');
  await db.exec('delete from d08_work');
  await db.exec('insert into d08_work select * from public.project_work_items limit 1');
  await db.exec('update d08_work set origin_ref = null');

  // Un Artisan, une version, deux lignes : pose seule (20 000) et fourniture comprise (51 000), dans l'ordre donné.
  async function scenario(order, first = ['labour_only', 20000, 1], second = ['included', 51000, 2], opts = {}) {
    const user = randomUUID();
    await db.query('insert into auth.users(id,email) values($1,$2)', [user, `${user}@example.invalid`]);
    const who = await one("insert into public.contractor_profiles(user_id,business_name) values($1,'Artisan Exemple') returning id", [user]);
    const l = lots[0];
    const bid = await one('insert into public.bids(project_id,contractor_id,publication_id) values($1,$2,$3) returning id', [l.project_id, who, l.publication_id]);
    const version = await one("insert into public.bid_versions(bid_id,project_id,version_no,contractor_id,publication_id,expires_at) values($1,$2,1,$3,$4,now()+interval '9 days') returning id", [bid, l.project_id, who, l.publication_id]);
    const item = await one("insert into public.bid_items(bid_version_id,project_id,request_version_id,request_id,contractor_id,price_millimes,duration_days,inclusions) values($1,$2,$3,$4,$5,1000,5,'Pose') returning id", [version, l.project_id, l.request_version_id, l.request_id, who]);
    // Deux lignes de travail distinctes (l'index unique porte sur l'ouvrage et la ligne de devis) pour le même code.
    const workA = await one('select id from public.project_work_items limit 1');
    await db.exec('update d08_work set id=gen_random_uuid(), origin_ref=null');
    await db.exec('insert into public.project_work_items select * from d08_work');
    const workB = await one('select id from d08_work limit 1');
    const lineIns = (price, supply, pos, workId, taxNull = false) => db.query(`insert into public.bid_quote_lines(bid_version_id,bid_item_id,position,designation,unit,quantity_milli,unit_price_millimes,work_item_id,work_code,unit_code,price_tax,supply,quality,delivery)
      values($1,$2,$3,'Maçonnerie','m²',20000,$4,$5,$6,'m2',$8,$7,null,null)`, [version, item, pos, price, workId, CODE, supply, taxNull ? null : 'ht']);
    const lines = [first, second];
    for (const [supply, price, pos] of (order === 'AB' ? lines : [...lines].reverse())) await lineIns(price, supply, pos, pos === 2 ? workB : workA, opts.taxNull);
    await db.query("update public.bid_versions set status='submitted', submitted_at=now() where id=$1", [version]);
    return (await db.query('select price, comparable from dao_private.market_price_quotes_v1() where code=$1 and quantity_milli=20000', [CODE])).rows;
  }

  // Deux lignes non comparables seulement (pose seule et taxe non précisée) : un seul passage, ordre indifférent.
  for (const order of ['AB', 'BA']) {
    await test(`market price all incomparable ${order}: one traced row, no double count`, () => inside(async () => {
      const rows = await scenario(order, ['labour_only', 20000, 1], ['included', 30000, 2], { taxNull: true });
      eq(rows.length, 1, `${order} rows: `); eq(rows[0].comparable, false, `${order} comparable: `);
    }));
  }

  // Deux lignes comparables à égalité : une seule observation, même résultat quel que soit l'ordre.
  for (const order of ['AB', 'BA']) {
    await test(`market price equal comparable ${order}: one comparable observation`, () => inside(async () => {
      const rows = await scenario(order, ['included', 51000, 1], ['included', 51000, 2]);
      eq(rows.filter(r => r.comparable).length, 1, `${order} comparable: `); eq(Number(rows.find(r => r.comparable).price), 51000, `${order} price: `);
    }));
  }

  for (const order of ['AB', 'BA']) {
    await test(`market price order ${order}: the comparable line wins, no double count`, () => inside(async () => {
      const rows = await scenario(order);
      // Une ligne comparable (51 000, prix retenu) et une ligne non comparable (20 000, traçable dans « other »).
      eq(rows.length, 2, `${order} rows: `);
      const comparable = rows.filter(r => r.comparable), other = rows.filter(r => !r.comparable);
      eq(comparable.length, 1, `${order} comparable rows: `); eq(Number(comparable[0].price), 51000, `${order} price: `);
      eq(other.length, 1, `${order} other rows: `); eq(Number(other[0].price), 20000, `${order} other price: `);
    }));
  }
}
