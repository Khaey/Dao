// #1014 — Avis de l'architecte sur les offres : sans nom d'Artisan, sans prix sauf accord du Client, sans effet sur l'attribution.
import { randomUUID } from 'node:crypto';

export async function engineeringOfferOpinionsCases(db, test, { U, as }) {
  const eq = (a, b, label = '') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const rejects = async (fn, code, hint) => { await db.exec('savepoint s'); try { await fn(); } catch (e) { eq(e.code, code, `[${e.message}] `); if (hint) eq(e.hint, hint, `[${e.message}] `); await db.exec('rollback to s'); return; } throw Error('Unexpected success'); };
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const row = async (table, values) => { const keys = Object.keys(values); return one(`insert into public.${table}(${keys}) values(${keys.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(values)); };
  const invite = (project, missions, email = 'archi@example.invalid') => one('select public.engineering_invite_v1($1,$2,null,$3,false)', [project, email, missions]);
  const mandate = (action, id) => one('select public.engineering_mandate_command($1,$2)', [action, id]);
  const board = () => one('select public.engineering_offers_v1()');
  const seen = pub => one('select public.offer_opinions_v1($1)', [pub]);
  const submit = (lot, o = {}, key = `opinion-${randomUUID()}`) => one('select public.engineering_offer_opinion_submit_v1($1,$2)', [{ mandateId: lot.mandateId, lotId: lot.lotId, recommendedItemId: o.pick ?? null, note: o.note ?? 'Les deux offres sont complètes.',
    offers: (o.offers ?? lot.offers).map(item => ({ itemId: item.itemId, note: o.notes?.[item.number] ?? null })) }, key]);
  const kinds = who => as(who, () => one("select coalesce(string_agg(kind,',' order by created_at,kind),'') from public.notifications n where kind like 'offer_opinion_%' and dao_private.notification_visible(n)"));
  const gov = await one('select id from public.governorates limit 1'), trade = await one('select id from public.trades where active limit 1');

  const isolated = (name, fn) => test(name, async () => { await db.exec('begin'); try {
    await db.query('delete from public.notifications'); await db.exec('grant usage on schema dao_private to authenticated; grant execute on function dao_private.notification_visible(public.notifications) to authenticated');
    const project = await row('projects', { client_id: U.clientA });
    const version = await row('project_versions', { project_id: project, version_no: 1, title: 'Villa des avis', description: 'x', governorate_id: gov, status: 'approved' });
    const pub = await row('publications', { project_id: project, project_version_id: version, visibility: 'public', safe_title: 'Villa', safe_description: 'x', governorate_id: gov, project_type: 'renovation', published_at: new Date().toISOString() });
    const request = await row('project_requests', { project_id: project });
    const rv = await row('project_request_versions', { project_id: project, request_id: request, version_no: 1, title: 'Peinture', scope: 'x', trade_id: trade });
    const lot = await row('publication_requests', { publication_id: pub, request_version_id: rv, safe_title: 'Peinture', safe_scope: 'Murs', trade_id: trade });
    // Tout se passe ici dans une seule transaction : chaque envoi reçoit sa propre heure, comme dans la réalité.
    const bid = async (who, price, days) => { const sent = await as(who, async () => {
      const draft = await one('select to_jsonb(public.create_bid_draft($1))', [pub]);
      const item = await one('select to_jsonb(public.upsert_bid_item($1,$2,$3,$4,$5,$6,null))', [pub, draft.id, lot, price, days, `Deux couches ${who}`]);
      await one('select public.replace_bid_quote_lines($1,$2::jsonb)', [item.id, JSON.stringify([{ designation: 'Peinture', unit: 'm2', quantity_milli: 1000, unit_price_millimes: price }])]);
      await one('select to_jsonb(public.submit_bid_version($1))', [draft.id]);
      return { item: item.id, version: draft.id };
    });
      await db.exec('set local session_replication_role=replica'); await db.query('update public.bid_versions set submitted_at=clock_timestamp() where id=$1', [sent.version]); await db.exec('set local session_replication_role=origin');
      return sent.item;
    };
    const engage = async missions => { const { mandateId } = await as('clientA', () => invite(project, missions)); await as('archi', () => mandate('accept', mandateId)); return mandateId; };
    await fn({ project, pub, lot, request, bid, engage });
  } finally { await db.exec('rollback'); } });

  await isolated('opinion: only an accepted mission opens the offers, without names, and without any price by default', async ({ project, bid, engage }) => {
    await bid('proA', 987654, 12); await bid('proB', 876543, 20);
    await engage(['plans']);
    await as('archi', async () => eq(await board(), []));
    await db.query("update public.engineering_mandates set status='revoked',responded_at=now(),closed_at=now() where project_id=$1", [project]);
    const { mandateId } = await as('clientA', () => invite(project, ['offers']));
    await as('archi', async () => { eq(await board(), []); await mandate('accept', mandateId); });
    await as('archi', async () => {
      const [item, ...rest] = await board(); eq([rest.length, item.lot, item.pricesVisible, item.opinion, item.offers.map(offer => [offer.number, offer.durationDays, offer.priceMillimes])], [0, 'Peinture', false, null, [[1, 12, null], [2, 20, null]]]);
      const text = JSON.stringify(item); if (/987654|876543|unit_price|total_millimes|contractor/i.test(text)) throw Error('commercial data exposed');
      for (const table of ['bids', 'bid_versions', 'bid_items', 'bid_quote_lines', 'bid_documents']) eq(await one(`select count(*)::int from public.${table}`), 0, table);
    });
    for (const who of ['proA', 'proB', 'clientA', 'clientB', 'admin']) await as(who, async () => eq(await board(), []));
    await as('clientA', () => mandate('revoke', mandateId));
    await as('archi', async () => eq(await board(), []));
  });

  await isolated('opinion: the client may show the prices; that choice never exists alone', async ({ project, bid, engage }) => {
    await bid('proA', 987654, 12);
    await as('clientA', () => rejects(() => invite(project, ['offer_prices']), '22023', 'mission_empty'));
    const id = await engage(['offers', 'offer_prices', 'plans']);
    eq(await one('select responsibility from public.engineering_mandates where id=$1', [id]), 'Plans et études, Avis sur les offres reçues');
    await as('archi', async () => { const [item] = await board(); eq([item.pricesVisible, item.offers[0].priceMillimes, item.offers[0].lines[0].total_millimes], [true, 987654, 987654]); });
    await rejects(() => db.query("update public.engineering_mandates set missions='{offer_prices}' where id=$1", [id]), '23514');
  });

  await isolated('opinion: covers every current offer, stays append-only, reaches the client and changes no offer', async ({ pub, bid, engage, request }) => {
    const first = await bid('proA', 900000, 12); await engage(['offers']);
    const [lot] = await as('archi', board);
    const second = await bid('proB', 800000, 20);
    eq(await kinds('archi'), 'offer_opinion_requested');
    await as('clientA', async () => { const [item] = await seen(pub); eq([item.opinion, item.numbers[first], item.numbers[second]], [null, 1, 2]); });
    await as('archi', () => rejects(() => submit(lot), '40001', 'opinion_changed'));
    const [now] = await as('archi', board), key = 'opinion-rejeu-0001';
    for (const who of ['proA', 'clientA', 'clientB', 'admin']) await as(who, () => rejects(() => submit(now), '42501'));
    await as('archi', async () => {
      await rejects(() => submit(now, { note: ' ' }), '22023', 'opinion_note'); await rejects(() => submit(now, { pick: randomUUID() }), '22023');
      const id = await submit(now, { pick: second, notes: { 1: 'Délai court pour ce travail.' } }, key); eq(await submit(now, { pick: second, notes: { 1: 'Délai court pour ce travail.' } }, key), id);
      await rejects(() => submit(now, {}, key), '22023');
      eq((await board())[0].opinion.upToDate, true);
    });
    eq(await kinds('clientA'), 'offer_opinion_received');
    await as('clientA', async () => { const [item] = await seen(pub); eq([item.opinion.recommendedItemId, item.opinion.offers[0].note, item.opinion.upToDate], [second, 'Délai court pour ce travail.', true]); });
    for (const who of ['proA', 'archi', 'clientB']) await as(who, () => rejects(() => seen(pub), '42501'));
    await rejects(() => db.query('update dao_private.engineering_offer_opinions set note=$1', ['autre']), '42501'); await rejects(() => db.query('delete from dao_private.engineering_offer_opinions'), '42501');
    eq(await one('select count(*)::int from public.award_items where request_id=$1', [request]), 0);
    await as('clientA', () => one('select to_jsonb(public.award_bid_item_atomic($1,$2))', [randomUUID(), first]));
    await as('archi', async () => { eq(await board(), []); await rejects(() => submit(now), '23514', 'opinion_closed'); });
    await as('clientA', async () => eq((await seen(pub))[0].opinion.recommendedItemId, second));
  });

  await isolated('opinion: a bidder never reads the other offers, and an adviser can never bid', async ({ project, pub, bid, engage }) => {
    await bid('proA', 900000, 12);
    for (const who of ['proA', 'proB']) { await db.query('insert into public.engineering_professionals(user_id) values($1) on conflict do nothing', [U[who]]);
      await db.query("insert into public.engineering_qualifications(user_id,specialty,declared_label) values($1,'quality_control','X') on conflict do nothing", [U[who]]); }
    const ask = who => as('clientA', () => one('select public.engineering_invite_v1($1,null,$2,$3,false)', [project, U[who], ['offers']]));
    await as('clientA', () => rejects(() => one('select public.engineering_invite_v1($1,null,$2,$3,false)', [project, U.proA, ['offers']]), '42501', 'mission_conflict'));
    const { mandateId } = await ask('proB'); await as('proB', () => mandate('accept', mandateId));
    await as('proB', async () => { eq((await board()).length, 1); await rejects(() => one('select to_jsonb(public.create_bid_draft($1))', [pub]), '42501', 'offers_adviser'); });
    await as('clientA', () => mandate('revoke', mandateId));
    await as('proB', () => rejects(() => one('select to_jsonb(public.create_bid_draft($1))', [pub]), '42501', 'offers_adviser'));
  });
}
