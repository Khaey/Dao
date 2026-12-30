// #1088 — Demande de prix, réponse, comparaison, commande, livraison partielle, problème, paiements : droits et montants.
import { randomUUID } from 'node:crypto';

export async function supplyRequestCases(db, test, { U, as }) {
  const eq = (a, b, label = '') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const rejects = async (fn, code, hint) => { await db.exec('savepoint s'); try { await fn(); } catch (e) { eq(e.code, code, `[${e.message}] `); if (hint) eq(e.hint, hint, `[${e.message}] `); await db.exec('rollback to s'); return; } throw Error('Unexpected success'); };
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const json = value => JSON.stringify(value);
  // Un lot réellement attribué, et son Artisan ; le Client est relu dans la base.
  const lot = (await db.query(`select ai.project_id,ai.request_id from public.award_items ai join public.awards a on a.id=ai.award_id and a.status<>'cancelled'
    join public.contractor_profiles cp on cp.id=ai.contractor_id join public.projects p on p.id=ai.project_id and p.status<>'archived' and p.confirmed_at is not null
    where ai.active and cp.user_id=$1 and p.client_id=$2 order by ai.created_at limit 1`, [U.proA, U.clientA])).rows[0];
  const pro = 'proA', client = 'clientA', project = lot.project_id;
  const zone = await one('select id from public.governorates order by name_fr limit 1');
  const today = await one(`select dao_private.supply_today()::text`), later = await one(`select (dao_private.supply_today()+10)::text`), past = await one(`select (dao_private.supply_today()-1)::text`);
  const items = [{ label: 'Ciment', quantityMilli: '60000', unit: 'sacs' }, { label: 'Fer, 12 mm', quantityMilli: '1200000', unit: 'kg' }];
  const ask = (o = {}) => one('select public.supply_request_v1($1)', [json({ projectId: project, lotId: lot.request_id, kind: 'sale', governorateId: zone, place: 'La Marsa, Tunis', items, supplierIds: [U.vendeur], ...o })]);
  const buyer = () => one('select public.supply_buyer_v1($1)', [project]);
  const inbox = () => one('select public.supply_supplier_v1()');
  const quote = o => one('select public.supply_quote_v1($1)', [json(o)]);
  const kinds = name => as(name, () => one("select coalesce(string_agg(kind,',' order by kind),'') from public.notifications n where kind like 'supply_%' and dao_private.notification_visible(n)"));
  const isolated = (name, fn) => test(name, async () => { await db.exec('begin'); try {
    await db.query('delete from public.notifications'); await db.exec('grant usage on schema dao_private to authenticated; grant execute on function dao_private.notification_visible(public.notifications) to authenticated');
    const live = await one(`select max(id::text) from dao_private.setting_overrides o where key='suppliers.accounts' and dao_private.setting_override_live(o)`);
    if (!live) await as('admin', () => db.query(`select public.admin_setting_command('set',$1)`, [json({ key: 'suppliers.accounts', scope: 'global', value: true, reason: 'Essai des demandes' })]));
    await as('vendeur', async () => { await one(`select public.update_my_supplier_profile_v1('Matériaux Exemple','{sale,rent}')`); await one('select public.my_supplier_depot_v1($1)', [json({ name: 'Dépôt', activities: ['sale', 'rent'], zones: [zone] })]); });
    await fn();
  } finally { await db.exec('rollback'); } });
  const priced = async (o = {}) => { const id = await as(pro, () => ask()); const request = await as('vendeur', async () => (await inbox()).find(row => row.id === id));
    const lines = request.items.map((item, index) => ({ itemId: item.id, priceMillimes: ['1320000', '4560000'][index] }));
    return { id, lines, quoteId: await as('vendeur', () => quote({ requestId: id, lines, transportMillimes: '180000', deliveredOn: later, validUntil: later, ...o })) }; };

  await isolated('supply: the shop sees only the articles and the place, never the project, the buyer or the other prices', async () => {
    const id = await as(pro, () => ask());
    await as('vendeur', async () => {
      const [row] = await inbox(); eq([row.id, row.title, row.place, row.buyer, row.preparing, row.order, row.quote], [id, 'Ciment et Fer', 'La Marsa, Tunis', 'contractor', false, null, null]);
      for (const hidden of [project, lot.request_id, U.proA, U.clientA]) if (json(row).includes(hidden)) throw Error('identity leaked');
      eq(await one('select count(*)::int from public.projects'), 0); eq(await one('select count(*)::int from public.project_members'), 0);
    });
    await as('loueur', async () => { eq(await inbox(), []); await rejects(() => quote({ requestId: id, decline: true }), '42501'); });
    eq(await kinds('vendeur'), 'supply_sale_request'); eq(await kinds('loueur'), '');
    for (const name of [client, 'admin']) await as(name, () => rejects(() => one('select public.supply_keep_v1($1,null,true)', [id]), '42501'));
    await as(client, async () => eq((await buyer()).requests, []));
    await as('admin', () => rejects(buyer, '42501')); await as('vendeur', () => rejects(buyer, '42501'));
  });

  await isolated('supply: a request needs a real lot, real quantities and an open service', async () => {
    await as(pro, async () => {
      await rejects(() => ask({ lotId: null }), '42501'); await rejects(() => ask({ lotId: randomUUID() }), '42501');
      await rejects(() => ask({ items: [] }), '22023', 'supply_request'); await rejects(() => ask({ items: [{ label: 'Ciment', quantityMilli: '0', unit: 'sacs' }] }), '22023', 'supply_items');
      await rejects(() => ask({ kind: 'rent' }), '22023', 'supply_dates'); await rejects(() => ask({ neededOn: past }), '22023', 'supply_dates');
      await rejects(() => ask({ supplierIds: [U.loueur] }), '22023', 'supply_supplier'); await rejects(() => ask({ supplierIds: [U.proA] }), '22023', 'supply_supplier');
      eq((await one('select public.supply_suppliers_v1($1,$2,$3)', [project, 'sale', zone])).map(row => [row.name, row.used]), [['Matériaux Exemple', false]]);
    });
    await as('vendeur', () => rejects(() => ask(), '42501'));
    const live = await one(`select id from dao_private.setting_overrides o where key='suppliers.accounts' and dao_private.setting_override_live(o)`);
    await as('admin', () => db.query(`select public.admin_setting_command('clear',$1)`, [json({ key: 'suppliers.accounts', scope: 'global', expected_override_id: live, reason: 'Fin de l’essai' })]));
    await as(pro, async () => { await rejects(() => ask(), '42501', 'supplier_closed'); eq((await buyer()).canAsk, false); });
  });

  await isolated('supply: totals are delivered and tax included, an incomplete reply is flagged, a new price replaces the old one', async () => {
    const { id, lines, quoteId } = await priced();
    await as('vendeur', async () => {
      await rejects(() => quote({ requestId: id, lines, deliveredOn: later, validUntil: past }), '22023', 'supply_validity'); await rejects(() => quote({ requestId: id, lines: [], deliveredOn: later, validUntil: later }), '22023', 'supply_price');
      await rejects(() => quote({ requestId: id, lines: [{ itemId: randomUUID(), priceMillimes: '1' }], deliveredOn: later, validUntil: later }), '22023', 'supply_price');
      await rejects(() => quote({ requestId: id, lines: [lines[0], lines[0]], deliveredOn: later, validUntil: later }), '22023', 'supply_price');
    });
    await as(pro, async () => { const [request] = (await buyer()).requests; eq([request.quotes[0].totalMillimes, request.quotes[0].complete], ['6060000', true]); await one('select public.supply_keep_v1($1,$2)', [id, quoteId]); eq((await buyer()).requests[0].keptQuoteId, quoteId); });
    await as('vendeur', () => quote({ requestId: id, lines: [lines[0]], transportMillimes: '100000', vatBps: 1900, deliveredOn: later, validUntil: later }));
    await as(pro, async () => { const [request] = (await buyer()).requests; eq([request.quotes.length, request.quotes[0].totalMillimes, request.quotes[0].complete, request.keptQuoteId], [1, '1689800', false, null]);
      await rejects(() => one('select public.supply_order_v1($1,$2)', [quoteId, '12 rue Exemple']), '23514', 'supply_changed'); });
    eq(await kinds(pro), 'supply_buy_quote,supply_buy_quote');
    await as('vendeur', () => quote({ requestId: id, decline: true })); await as(pro, async () => eq((await buyer()).requests[0].quotes[0].state, 'declined'));
  });

  await isolated('supply: ordering reveals the buyer, needs the awarded lot, a valid price, and happens once', async () => {
    const { quoteId } = await priced(); const order = () => one('select public.supply_order_v1($1,$2)', [quoteId, '12 rue Exemple, La Marsa']);
    for (const name of [client, 'admin', 'vendeur']) await as(name, () => rejects(order, '42501'));
    // Avant l'attribution : le lot est encore ouvert, l'Artisan compare les prix mais ne peut rien commander.
    await db.exec('savepoint award; set local session_replication_role=replica');
    await db.query('update public.award_items set active=false where request_id=$1', [lot.request_id]); await db.query("update public.project_requests set status='open' where id=$1", [lot.request_id]);
    const pub = await one(`insert into public.publications(project_id,project_version_id,visibility,status,safe_title,safe_description,governorate_id) select $1,id,'public','published','Titre public','Travaux',governorate_id from public.project_versions where project_id=$1 order by version_no desc limit 1 returning id`, [project]);
    await db.query(`insert into public.publication_requests(publication_id,request_version_id,trade_id,safe_title,safe_scope) select $1,id,trade_id,'Lot','Travaux' from public.project_request_versions where request_id=$2 order by version_no desc limit 1`, [pub, lot.request_id]);
    await db.exec('set local session_replication_role=origin');
    await as(pro, async () => { const seen = await buyer(); eq(seen.lots.find(row => row.id === lot.request_id)?.awarded, false); eq([seen.site, seen.lots.find(row => row.id === lot.request_id).title], ['Titre public', 'Lot']); await rejects(order, '23514', 'supply_award'); });
    await as('vendeur', async () => eq((await inbox())[0].preparing, true));
    await db.exec('rollback to award');
    const id = await as(pro, async () => { const first = await order(); eq(await order(), first); return first; });
    await as('vendeur', async () => { const [row] = await inbox(); eq([row.order.id, row.order.address, row.order.totalMillimes, Boolean(row.order.buyerName)], [id, '12 rue Exemple, La Marsa', '6060000', true]); await rejects(() => quote({ requestId: row.id, decline: true }), '23514', 'supply_closed'); });
    eq(await kinds('vendeur'), 'supply_sale_order,supply_sale_request');
    await rejects(() => db.query('update dao_private.supply_orders set address=$1', ['ailleurs']), '42501'); await rejects(() => db.query('delete from dao_private.supply_quotes'), '42501');
  });

  await isolated('supply: partial delivery, refused articles, cancelling the rest and payments stay exact', async () => {
    const { quoteId, lines } = await priced(); const id = await as(pro, () => one('select public.supply_order_v1($1,$2)', [quoteId, '12 rue Exemple']));
    const deliver = (rows, key = randomUUID(), on = today) => one('select public.supply_delivery_v1($1,$2,$3,$4)', [id, on, json(rows), key]);
    const state = async () => (await buyer()).requests[0].orders[0], [cement, iron] = lines.map(line => line.itemId);
    const pay = (amount, key = randomUUID()) => one('select public.supply_payment_v1($1,$2,$3,$4,$5)', [id, amount, today, 'cash', key]);
    await as('vendeur', () => rejects(() => deliver([{ itemId: cement, deliveredMilli: '1' }]), '42501'));
    await as(pro, async () => {
      const key = randomUUID(), rows = [{ itemId: cement, deliveredMilli: '60000', refusedMilli: '5000' }, { itemId: iron, deliveredMilli: '800000' }];
      eq(await deliver(rows, key), await deliver(rows, key));
      eq((await state()).lines.map(line => [line.deliveredMilli, line.refusedMilli, line.leftMilli]), [['60000', '5000', '5000'], ['800000', '0', '400000']]);
      await rejects(() => deliver([{ itemId: iron, deliveredMilli: '400001' }]), '22023', 'supply_quantity'); await rejects(() => deliver([]), '22023', 'supply_quantity');
      await rejects(() => deliver([{ itemId: iron, deliveredMilli: '1' }], randomUUID(), later), '22023', 'supply_past');
      await rejects(() => deliver([{ itemId: iron, deliveredMilli: '1' }, { itemId: iron, deliveredMilli: '1' }]), '22023', 'supply_quantity');
    });
    const cancel = await as(pro, async () => { await rejects(() => one('select public.supply_issue_v1($1,$2,$3,$4)', [id, 'buyer', 'missing', ' ']), '22023', 'supply_note'); return one('select public.supply_issue_v1($1,$2,$3,null)', [id, 'buyer', 'cancel']); });
    await as(pro, () => rejects(() => one('select public.supply_issue_answer_v1($1,$2)', [cancel, 'accept']), '42501'));
    await as('vendeur', () => one('select public.supply_issue_answer_v1($1,$2)', [cancel, 'accept']));
    // Ciment 55/60 de 1 320 TND = 1 210 ; fer 800/1200 de 4 560 = 3 040 ; transport 180.
    await as(pro, async () => { const order = await state(); eq([order.totalMillimes, order.cancelled, order.lines.map(line => line.leftMilli)], ['4430000', false, ['0', '0']]);
      const paid = await pay(4000000); await rejects(() => pay(430001), '23514', 'supply_over'); await rejects(() => one('select public.supply_payment_answer_v1($1,$2)', [paid, 'confirm']), '42501');
      await rejects(() => one('select public.supply_issue_v1($1,$2,$3,null)', [id, 'buyer', 'cancel']), '23514', 'supply_nothing'); });
    const paid = await one('select id from dao_private.supply_payments');
    await as('vendeur', () => one('select public.supply_payment_answer_v1($1,$2)', [paid, 'dispute'])); await as('vendeur', () => one('select public.supply_payment_answer_v1($1,$2)', [paid, 'confirm']));
    await as(pro, async () => { eq((await state()).payments[0].state, 'confirmed'); await rejects(() => one('select public.supply_payment_answer_v1($1,$2)', [paid, 'withdraw']), '23514', 'supply_closed'); });
    eq(await kinds('vendeur'), 'supply_sale_delivery,supply_sale_issue,supply_sale_order,supply_sale_payment,supply_sale_request'); eq(await kinds(pro), 'supply_buy_answer,supply_buy_payment,supply_buy_quote');
  });

  await isolated('supply: an invited shop finds its request by its confirmed address or its link, once', async () => {
    const id = await as(pro, () => ask({ supplierIds: [] })); const invite = email => one('select public.supply_invite_v1($1,$2)', [id, email]);
    const link = await as(pro, async () => { await rejects(() => invite('pas-une-adresse'), '22023', 'supply_email'); eq((await invite('nouveau@example.invalid')).state, 'waiting'); await rejects(() => invite('NOUVEAU@example.invalid'), '23514', 'supply_invited'); eq((await invite('vendeur@example.invalid')).state, 'sent'); return (await invite(null)).token; });
    eq(await one('select count(*)::int from dao_private.supply_invitations where token_hash=$1', [link]), 0);
    await as('vendeur', async () => eq((await inbox()).length, 1));
    const claim = token => one('select public.supply_claim_v1($1)', [token]);
    await as('loueur', async () => { eq(await claim(null), 0); eq(await claim('x'.repeat(40)), 0); eq(await claim(link), 1); eq(await claim(link), 0); eq((await inbox()).length, 1); });
    await as('vendeur', async () => eq(await claim(link), 0)); await as(pro, () => rejects(() => claim(link), '42501'));
  });

  await isolated('supply: the Client buys and rents for the site, and the rental total leaves the deposit out', async () => {
    const id = await as(client, () => ask({ lotId: null, kind: 'rent', from: today, to: later, items: [{ label: 'Bétonnière 350 L', quantityMilli: '1000', unit: 'pièce' }] }));
    const q = await as('vendeur', () => quote({ requestId: id, dayMillimes: '45000', transportMillimes: '60000', depositMillimes: '300000', validUntil: later }));
    await as(pro, async () => eq((await buyer()).requests, []));
    await as(client, async () => { await one('select public.supply_order_v1($1,$2)', [q, '12 rue Exemple']); const [request] = (await buyer()).requests; eq([request.orders[0].totalMillimes, request.quotes[0].depositMillimes], ['555000', '300000']); });
    const cancel = await as('vendeur', async () => one('select public.supply_issue_v1($1,$2,$3,$4)', [(await inbox())[0].order.id, 'supplier', 'cancel', 'Matériel en panne']));
    await as(client, async () => { await one('select public.supply_issue_answer_v1($1,$2)', [cancel, 'accept']); eq([(await buyer()).requests[0].orders[0].cancelled, (await buyer()).requests[0].orders[0].totalMillimes], [true, '0']); });
  });

  await isolated('supply: a rental is received, extended, returned and its deposit given back, each step confirmed by the other side', async () => {
    const id = await as(client, () => ask({ lotId: null, kind: 'rent', from: today, to: later, items: [{ label: 'Bétonnière 350 L', quantityMilli: '1000', unit: 'pièce' }] }));
    const q = await as('vendeur', () => quote({ requestId: id, dayMillimes: '45000', vatBps: 1900, transportMillimes: '60000', depositMillimes: '300000', validUntil: later }));
    const order = await as(client, () => one('select public.supply_order_v1($1,$2)', [q, '12 rue Exemple']));
    const step = (side, name, note = null, amount = null, on = today) => one('select public.supply_rental_v1($1,$2,$3,$4,$5,$6)', [order, side, name, on, note, amount]);
    const answer = (step, action, text = null) => one('select public.supply_rental_answer_v1($1,$2,$3)', [step, action, text]);
    const extend = days => one('select public.supply_extend_v1($1,dao_private.supply_today()+$2::int)', [order, days]); const settle = (id, action) => one('select public.supply_extend_answer_v1($1,$2)', [id, action]);
    const seen = async () => (await buyer()).requests[0].orders[0], start = 660450;
    await db.exec('grant execute on function dao_private.supply_today() to authenticated');
    for (const name of [pro, 'loueur', 'admin']) await as(name, () => rejects(() => step('buyer', 'received'), '42501'));
    const got = await as(client, async () => { eq((await seen()).totalMillimes, String(start)); await rejects(() => step('supplier', 'received'), '42501'); await rejects(() => step('buyer', 'returned'), '23514', 'supply_step'); await rejects(() => step('buyer', 'received', null, null, later), '22023', 'supply_past');
      const first = await step('buyer', 'received'); eq(await step('buyer', 'received'), first); await rejects(() => answer(first, 'confirm'), '42501'); await rejects(() => one('select public.supply_issue_v1($1,$2,$3,null)', [order, 'buyer', 'cancel']), '23514', 'supply_nothing'); return first; });
    await as('vendeur', async () => { await rejects(() => step('supplier', 'received'), '23514', 'supply_noted'); await rejects(() => answer(got, 'dispute'), '22023', 'supply_note'); await answer(got, 'dispute', 'Reçu avec une roue abîmée'); });
    const again = await as(client, () => step('buyer', 'received', 'Une roue abîmée')); await as('vendeur', () => answer(again, 'confirm')); await as(client, () => rejects(() => step('buyer', 'received', 'Autre'), '23514', 'supply_noted'));
    // Quatre jours de plus : 4 × 45 TND, TVA comprise. Le total ne bouge qu'avec l'accord du loueur.
    const more = await as(client, async () => { await rejects(() => extend(10), '22023', 'supply_extend'); const id = await extend(14); eq(await extend(14), id); await rejects(() => extend(15), '23514', 'supply_asked'); await rejects(() => settle(id, 'accept'), '42501'); eq((await seen()).totalMillimes, String(start)); return id; });
    await as('vendeur', async () => { await settle(more, 'accept'); await settle(more, 'accept'); });
    const open = await as(client, async () => { const row = await seen(); eq([row.totalMillimes, row.rental.extension.days, row.rental.extension.amountMillimes, row.rental.extension.state], [String(start + 214200), 4, '214200', 'accepted']); return extend(20); });
    await as('vendeur', () => settle(open, 'refuse')); await as(client, () => extend(21));
    await as('vendeur', () => rejects(() => step('supplier', 'deposit', null, 300000), '23514', 'supply_step'));
    const back = await as(client, async () => { const id = await step('buyer', 'returned'); eq((await seen()).rental.extension.state, 'refused'); await rejects(() => extend(30), '23514', 'supply_closed'); await rejects(() => step('buyer', 'deposit', null, 300000), '22023'); return id; });
    const deposit = await as('vendeur', async () => { await answer(back, 'confirm'); await rejects(() => step('supplier', 'deposit', null, 300001), '22023', 'supply_deposit'); await rejects(() => step('supplier', 'deposit', null, 200000), '22023', 'supply_note'); return step('supplier', 'deposit', 'Roue à changer', 200000); });
    await as(client, async () => { await answer(deposit, 'confirm'); const { steps, depositMillimes } = (await seen()).rental; eq([steps.received.state, steps.returned.state, steps.deposit.amountMillimes, steps.deposit.state, depositMillimes], ['confirmed', 'confirmed', '200000', 'confirmed', '300000']); });
    await as(pro, async () => eq((await buyer()).requests, [])); await rejects(() => db.query('delete from dao_private.supply_rental_steps'), '42501'); await rejects(() => db.query('update dao_private.supply_extensions set amount_millimes=1'), '42501');
  });

  await isolated('supply: rental photos stay between the two parties and appear only once checked by the server', async () => {
    const id = await as(client, () => ask({ lotId: null, kind: 'rent', from: today, to: later, items: [{ label: 'Bétonnière 350 L', quantityMilli: '1000', unit: 'pièce' }] }));
    const q = await as('vendeur', () => quote({ requestId: id, dayMillimes: '45000', validUntil: later })); const order = await as(client, () => one('select public.supply_order_v1($1,$2)', [q, '12 rue Exemple']));
    const photo = (side, key = randomUUID(), mime = 'image/jpeg') => one('select public.supply_photo_v1($1,$2,$3,$4,$5,$6)', [order, side, 'received', mime, 1000, key]), photos = () => one('select public.supply_photos_v1($1)', [order]);
    for (const name of [pro, 'loueur', 'admin']) await as(name, async () => { await rejects(() => photo('buyer'), '42501'); await rejects(photos, '42501'); });
    const key = randomUUID(), sent = await as(client, async () => { const first = await photo('buyer', key); eq((await photo('buyer', key)).id, first.id); await rejects(() => photo('buyer', key, 'image/png'), '22023', 'photo_file'); await rejects(() => photo('buyer', randomUUID(), 'image/gif'), '22023', 'photo_file'); eq(await photos(), []);
      await rejects(() => one('select public.supply_photo_check_v1($1,$2,true)', [first.id, U.clientA]), '42501'); return first; });
    await rejects(() => one('select public.supply_photo_check_v1($1,$2,true)', [sent.id, U.vendeur]), '42501'); await one('select public.supply_photo_check_v1($1,$2,true)', [sent.id, U.clientA]);
    await as('vendeur', async () => eq((await photos()).map(row => [row.id, row.by, row.step]), [[sent.id, 'buyer', 'received']]));
    await as(client, async () => { for (let n = 0; n < 5; n++) await photo('buyer'); await rejects(() => photo('buyer'), '23514', 'photo_limit'); });
  });
}
