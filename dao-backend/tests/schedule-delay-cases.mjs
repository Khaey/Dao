// #619 C5 — contrat PGlite des causes de retard : la lecture et la commande s'exécutent, refusent les tiers et
// les valeurs hors liste fermée. Le parcours complet (jalons, activités, historique) est dans
// integration/site-execution-real.test.ts sur la pile Supabase jetable.
import { randomUUID } from 'node:crypto';
export async function scheduleDelayCases(db, test, { U, as }) {
  const code = async fn => { try { await fn(); } catch (e) { return e.code; } return 'OK'; };
  const project = (await db.query(`select ai.project_id from public.award_items ai where ai.active limit 1`)).rows[0]?.project_id;
  await test('schedule delays: read runs for parties, refuses strangers and anonymous', async () => {
    if (!project) throw Error('fixture: an awarded project');
    const read = id => db.query('select public.schedule_delays_v1($1) r', [id]);
    await as('admin', async () => { const r = (await read(project)).rows[0].r; if (!Array.isArray(r.items) || !Array.isArray(r.summary)) throw Error('shape'); });
    await as('clientB', async () => { if (await code(() => read(project)) !== '42501') { const r = (await read(project)).rows[0].r; if (r.items.length) throw Error('stranger sees delays'); } });
    await db.exec('set role anon');
    try { if (await code(() => read(project)) !== '42501') throw Error('anon must be refused'); } finally { await db.exec('reset role'); }
  });
  await test('schedule delay cause command: closed list, strict shape, unknown subject, parties only', () => as('proA', async () => {
    const run = (input, key = `dc-${randomUUID()}`) => db.query('select public.schedule_delay_cause_command_v1($1::jsonb,$2)', [JSON.stringify(input), key]);
    const subject = randomUUID();
    for (const bad of [{ subjectKind: 'milestone_event', subjectId: subject, cause: 'moon' }, { subjectKind: 'milestone_event', subjectId: subject, cause: 'other' },
      { subjectKind: 'x', subjectId: subject, cause: 'weather' }, { subjectKind: 'milestone_event', subjectId: subject, cause: 'weather', amount: 1 }]) {
      if (await code(() => run(bad)) !== '22023') throw Error('expected 22023 for ' + JSON.stringify(bad));
    }
    if (await code(() => run({ subjectKind: 'milestone_event', subjectId: subject, cause: 'weather' })) !== 'P0002') throw Error('unknown subject must be P0002');
    if (await code(() => run({ subjectKind: 'activity_revision', subjectId: subject, cause: 'weather' })) !== 'P0002') throw Error('unknown revision must be P0002');
  }));
}
