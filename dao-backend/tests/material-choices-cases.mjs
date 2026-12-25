// #936 — Choix des matériaux : l'Artisan montre, le Client choisit ; historique append-only, aucun effet sur l'attribution.
// PGlite : JWT simulé par claim SQL ; la pile Supabase jetable couvre les vrais JWT (integration/material-choices-real).
import { randomUUID } from 'node:crypto';

export async function materialChoicesCases(db, test, { U, as }) {
  const eq = (a, b, label = '') => { if (a !== b) throw Error(`${label}Expected ${JSON.stringify(b)}, received ${JSON.stringify(a)}`); };
  const rejects = async (fn, code, hint) => { try { await fn(); } catch (e) { eq(e.code, code, `[${e.message}] `); if (hint) eq(e.hint, hint); return; } throw Error('Unexpected success'); };
  const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
  const read = project => one('select public.material_choices_v1($1)', [project]);
  const run = (action, input, key = `mc-${randomUUID()}`) => one('select public.material_choice_command_v1($1,$2::jsonb,$3)', [action, JSON.stringify(input), key]);
  const decisions = async project => (await one('select public.project_decisions_v1($1)', [project])).items.filter(i => i.kind === 'material_choice');
  const notes = async (user, workspace, kind) => { await one('select public.set_my_workspace($1)', [workspace]); return (await one('select public.my_notifications_s2(50,null,null,false,false)')).rows.filter(n => n.kind === kind); };
  const award = (await db.query(`select ai.id, ai.project_id, ai.agreed_millimes::text a from public.award_items ai
    join public.awards a on a.id=ai.award_id and a.status<>'cancelled' join public.contractor_profiles cp on cp.id=ai.contractor_id
    join public.projects p on p.id=ai.project_id where ai.active and cp.user_id=$1 and p.client_id=$2 order by ai.created_at limit 1`, [U.proA, U.clientA])).rows[0];
  const P = award.project_id;
  const options = [{ name: 'Grès sable', supplementMillimes: '0' }, { name: 'Grès effet bois', supplementMillimes: '320000', advised: true }, { name: 'Grès fin de série', supplementMillimes: '-150000' }];
  const pick = (snap, id) => snap.choices.find(c => c.id === id);
  let choice, first;

  await test('material choices: only the awarded Artisan proposes; competitor, other Client, Client and anonymous are refused', async () => {
    const input = { awardItemId: award.id, title: ' Carrelage  du couloir ', options };
    for (const who of ['proB', 'clientB', 'clientA', 'admin']) await as(who, () => rejects(() => run('propose', input), '42501'));
    for (const who of ['proB', 'clientB']) await as(who, () => rejects(() => read(P), '42501'));
    await db.exec('set role anon'); try { await rejects(() => run('propose', input), '42501'); } finally { await db.exec('reset role'); }
    const snap = await as('proA', () => read(P)); eq(snap.canPropose, true); eq(snap.maxOptions, 4); eq(snap.choices.length, 0);
    eq((await as('clientA', () => read(P))).canPropose, false);
    const key = `mc-${randomUUID()}`;
    const sent = await as('proA', () => run('propose', input, key)); choice = sent.choiceId;
    eq((await as('proA', () => run('propose', input, key))).choiceId, choice, 'replay ');
    await as('proA', () => rejects(() => run('propose', { ...input, title: 'Autre' }, key), '22023'));
    first = pick(sent, choice); eq(first.title, 'Carrelage du couloir'); eq(first.options.length, 3); eq(first.canChoose, false); eq(first.canWithdraw, true);
    eq(sent.choices.length, 1);
  });

  await test('material choices: strict options, amounts, dates and photos', () => as('proA', async () => {
    const base = { awardItemId: award.id, title: 'Peinture', options: options.slice(0, 2) };
    for (const bad of [{ ...base, options: options.slice(0, 1) }, { ...base, options: [...options, ...options] }, { ...base, title: 'x' }, { ...base, price: 1 }, { ...base, deadline: '2020-01-01' }, { ...base, deadline: 'demain' },
      { ...base, options: [options[0], { name: 'B', supplementMillimes: '1.5' }] }, { ...base, options: [options[0], { name: ' ' }] }, { ...base, options: [options[1], options[1]] },
      { ...base, options: [options[0], { name: 'B', documentId: randomUUID() }] }]) await rejects(() => run('propose', bad), '22023');
  }));

  await test('material choices: the Client sees it in Décisions, is notified, chooses, changes their mind and chooses again', async () => {
    await as('clientA', async () => {
      const [row] = await decisions(P); eq(row.mine, true); eq(row.target, 'choice'); eq(row.title, 'Carrelage du couloir'); eq(row.detail, '3 options'); eq(row.id, choice);
      const [note] = await notes(U.clientA, 'client', 'material_choice_to_answer'); eq(note.target_id, P); eq(note.source_id, choice);
      await rejects(() => run('order', { choiceId: choice }), '42501');
      await rejects(() => run('choose', { choiceId: choice, optionId: randomUUID() }), '22023');
      const chosen = pick(await run('choose', { choiceId: choice, optionId: first.options[1].id }), choice);
      eq(chosen.state, 'chosen'); eq(chosen.canReopen, true); eq((await decisions(P)).length, 0);
      await rejects(() => run('choose', { choiceId: choice, optionId: first.options[0].id }), '23514', 'material_state');
      eq(pick(await run('reopen', { choiceId: choice }), choice).chosenOptionId, null);
      await run('choose', { choiceId: choice, optionId: first.options[0].id });
    });
    for (const who of ['proB', 'clientB']) await as(who, () => rejects(() => run('choose', { choiceId: choice, optionId: first.options[0].id }), '42501'));
    await as('proA', async () => { eq((await notes(U.proA, 'contractor', 'material_choice_answered')).length, 3); await rejects(() => run('choose', { choiceId: choice, optionId: first.options[0].id }), '42501'); });
  });

  await test('material choices: once ordered the Client can no longer change; the Artisan can undo a mistaken order', async () => {
    await as('proA', () => run('order', { choiceId: choice }));
    await as('clientA', () => rejects(() => run('reopen', { choiceId: choice }), '23514', 'material_state'));
    await as('proA', async () => { eq(pick(await run('undo_order', { choiceId: choice }), choice).state, 'chosen'); await rejects(() => run('withdraw', { choiceId: choice }), '23514'); });
    await as('clientA', () => run('reopen', { choiceId: choice }));
  });

  await test('material choices: another set of options keeps the previous one; an old option cannot be chosen', async () => {
    await as('clientA', async () => { await rejects(() => run('more', { choiceId: choice, request: 'x' }), '22023'); eq(pick(await run('more', { choiceId: choice, request: 'Un carrelage plus foncé' }), choice).state, 'more'); });
    const deadline = await one("select ((now() at time zone 'Africa/Tunis')::date + 10)::text");
    const again = pick(await as('proA', () => run('repropose', { choiceId: choice, title: 'Carrelage du couloir', deadline, options: options.slice(0, 2) })), choice);
    eq(again.round, 2); eq(again.request, null); eq(again.options.length, 2); eq(again.deadline, deadline);
    await as('clientA', async () => {
      if (!/^2 options · avant le \d{1,2} \S+$/.test((await decisions(P))[0].detail)) throw Error('deadline label');
      await rejects(() => run('choose', { choiceId: choice, optionId: first.options[0].id }), '22023', 'material_state');
    });
    eq(await one('select count(*)::int from public.material_choice_options where choice_id=$1', [choice]), 5);
  });

  await test('material choices: photo prepared by its author, checked by the server only, shown with the option', async () => {
    const upload = key => one('select public.material_photo_upload_v1($1,$2,$3,$4)', [award.id, 'image/jpeg', 1000, key]);
    for (const who of ['proB', 'clientA']) await as(who, () => rejects(() => upload('photo-key-1'), '42501'));
    const photo = await as('proA', () => upload('photo-key-1')); eq((await as('proA', () => upload('photo-key-1'))).documentId, photo.documentId);
    await as('proA', () => rejects(() => one('select public.material_photo_upload_v1($1,$2,$3,$4)', [award.id, 'image/gif', 1000, 'photo-key-2']), '22023', 'photo_file'));
    const input = { awardItemId: award.id, title: 'Faïence', options: [{ name: 'Blanche', documentId: photo.documentId }, { name: 'Verte' }] };
    await as('proA', async () => { await rejects(() => run('propose', input), '22023', 'photo_file'); await rejects(() => one("select public.material_photo_check_v1($1,$2,'approve')", [photo.documentId, U.proA]), '42501'); });
    await rejects(() => one("select public.material_photo_check_v1($1,$2,'read')", [photo.documentId, U.proB]), '42501');
    eq((await one("select public.material_photo_check_v1($1,$2,'approve')", [photo.documentId, U.proA])).status, 'approved');
    const sent = await as('proA', () => run('propose', input));
    eq(pick(await as('clientA', () => read(P)), sent.choiceId).options[0].documentId, photo.documentId);
    await as('proB', async () => eq((await db.query('select id from public.documents where id=$1', [photo.documentId])).rows.length, 0));
    await as('proA', () => run('withdraw', { choiceId: sent.choiceId }));
    eq((await as('clientA', () => read(P))).choices.length, 1); eq((await as('clientA', () => decisions(P))).length, 1);
  });

  await test('material choices: Admin setting closes new choices only; history is append-only and the award never changes', async () => {
    const setting = async value => {
      const live = (await db.query("select id from dao_private.setting_overrides where key='materials.client_choice' and superseded_at is null")).rows[0]?.id;
      await as('admin', () => one("select public.admin_setting_command('set',$1::jsonb)", [JSON.stringify({ key: 'materials.client_choice', scope: 'global', value, reason: 'Essai #936', ...(live ? { expected_override_id: live } : {}) })]));
    };
    await setting(false);
    try {
      await as('proA', async () => { eq((await read(P)).canPropose, false); await rejects(() => run('propose', { awardItemId: award.id, title: 'Peinture', options: options.slice(0, 2) }), '42501', 'material_disabled'); });
      eq((await as('clientA', () => read(P))).choices[0].canChoose, true);
    } finally { await setting(true); }
    await rejects(() => db.query('update public.material_choice_events set detail=null where choice_id=$1', [choice]), '23514');
    await rejects(() => db.query('delete from public.material_choice_options where choice_id=$1', [choice]), '23514');
    await as('clientA', () => rejects(() => db.query('select * from public.material_choices'), '42501'));
    eq(await one('select agreed_millimes::text from public.award_items where id=$1', [award.id]), award.a);
  });
}
