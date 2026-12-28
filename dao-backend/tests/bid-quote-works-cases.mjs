// Devis par ouvrage : l'intitulé, le code et l'unité viennent du lot publié, jamais du navigateur ; tout reste facultatif.
import { randomUUID } from 'node:crypto';

export async function bidQuoteWorksCases(db, test, { U, as }) {
  const eq = (a, b, label = '') => { if (a !== b) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  await test('quote by work: label, code and unit come from the published lot; everything stays optional', async () => {
    await db.exec('begin');
    try {
      const lot = (await db.query(`select pr.request_version_id,pr.works_scope,pr.publication_id,p.project_id,rv.request_id from public.publication_requests pr
        join public.publications p on p.id=pr.publication_id join public.project_request_versions rv on rv.id=pr.request_version_id
        where jsonb_array_length(pr.works_scope)>1 order by pr.created_at desc limit 1`)).rows[0];
      const contractor = await one('select id from public.contractor_profiles where user_id=$1', [U.proB]);
      const bid = await one('insert into public.bids(project_id,contractor_id,publication_id) values($1,$2,$3) returning id', [lot.project_id, contractor, lot.publication_id]);
      const version = await one("insert into public.bid_versions(bid_id,project_id,version_no,contractor_id,publication_id,expires_at) values($1,$2,1,$3,$4,now()+interval '9 days') returning id", [bid, lot.project_id, contractor, lot.publication_id]);
      const item = await one("insert into public.bid_items(bid_version_id,project_id,request_version_id,request_id,contractor_id,price_millimes,duration_days,inclusions) values($1,$2,$3,$4,$5,1000,5,'Pose') returning id", [version, lot.project_id, lot.request_version_id, lot.request_id, contractor]);
      const save = async lines => (await db.query('select * from public.replace_bid_quote_lines($1,$2::jsonb)', [item, JSON.stringify(lines)])).rows;
      const refused = async (lines, code) => {
        await db.exec('savepoint s');
        try { await save(lines); } catch (e) { eq(e.code, code, `[${e.message}] `); await db.exec('rollback to savepoint s'); return; }
        throw Error('Unexpected success');
      };
      const work = lot.works_scope.find(w => w.unitCode) ?? lot.works_scope[0];
      const line = { work_item_id: work.id, designation: 'Autre chose', unit: 'faux', work_code: 'btp_work_faux', quantity_milli: 2500, unit_price_millimes: 400, price_tax: 'ht', supply: 'included', quality: 'standard', delivery: 'extra' };
      await as('proB', async () => {
        const rows = await save([line, { designation: 'Nettoyage', unit: 'forfait', quantity_milli: 1000, unit_price_millimes: 5000 }]);
        eq(rows[0].designation, work.label); eq(rows[0].work_code, work.workCode); eq(rows[0].unit_code, work.unitCode); eq(rows[0].unit === 'faux', false);
        eq([rows[0].price_tax, rows[0].supply, rows[0].quality, rows[0].delivery].join(), 'ht,included,standard,extra'); eq(Number(rows[0].total_millimes), 1000);
        eq(rows[1].work_item_id, null); eq(rows[1].price_tax, null); eq(rows[1].unit, 'forfait');
        await refused([{ ...line, work_item_id: randomUUID() }], '22023');
        await refused([line, line], '23505');
        await refused([{ ...line, price_tax: 'gratuit' }], '23514');
        eq((await save([line])).length, 1, 'replay: ');
      });
      await as('proA', () => refused([line], '42501'));
      eq(await as('clientA', () => one('select count(*)::int from public.bid_quote_lines where bid_item_id=$1', [item])), 0, 'draft hidden from the Client: ');
    } finally { await db.exec('rollback'); }
  });
}
