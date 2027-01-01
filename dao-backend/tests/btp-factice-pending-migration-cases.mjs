// #1098 / #1140 — migration catalogue factice, exclusivement sur PGlite jetable.
import { readFileSync } from 'node:fs';

const migrationUrl = new URL('../supabase/migrations/20270102150000_btp_factice_pending_catalog_v1.sql', import.meta.url);

export async function btpFacticePendingMigrationCases(db, test) {
  const eq = (actual, expected, message = '') => {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw Error(message || `Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
    }
  };
  const catalog = async () => (await db.query('select public.btp_sim_catalog_v1() as value')).rows[0].value;
  const migration = readFileSync(migrationUrl, 'utf8');
  const fakeRates = value => value.rates
    .filter(rate => rate.sourceCode === 'valeur-factice-dao')
    .map(({ code, measure, min, max, sourceCode, sourceLocator }) =>
      ({ code, measure, min, max, sourceCode, sourceLocator }))
    .sort((a, b) => a.code.localeCompare(b.code));
  const fakeSources = value => value.sources
    .filter(source => source.code === 'valeur-factice-dao')
    .sort((a, b) => a.code.localeCompare(b.code));
  const databaseSnapshot = async () => ({
    rates: (await db.query(`select id,code,status,current_revision,verified_revision,verified_at,updated_at
      from public.btp_sim_rates order by code`)).rows,
    revisions: (await db.query(`select rate_id,revision,value_min,value_max,source_id,source_locator,note
      from public.btp_sim_rate_revisions order by rate_id,revision`)).rows,
  });

  // One non-factice pending construction cost proves the migration does not broaden publication.
  const sourceId = (await db.query(`select id from public.btp_sim_sources
    where code='protunisie-construction-2026' limit 1`)).rows[0]?.id;
  if (!sourceId) throw Error('Expected the existing non-factice fixture source');
  const probe = (await db.query(`insert into public.btp_sim_rates
    (code,measure,project_kind,scope,variant,basis,label_fr,status,current_revision)
    values ('cost.construction.migration.pending-probe','cost','construction','migration_probe',
      'pending_probe','m2','Ligne pending de contrôle migration','pending',1)
    returning id`)).rows[0].id;
  await db.query(`insert into public.btp_sim_rate_revisions
    (rate_id,revision,value_min,value_max,source_id,source_locator,note)
    values ($1,1,1230000,1450000,$2,'Fixture locale sans publication','Test #1140')`, [probe, sourceId]);

  await test('#1140: revision divergente refuse la migration sans aucune écriture', async () => {
    const before = await databaseSnapshot();
    const publicBefore = await catalog();
    eq(fakeRates(publicBefore).length, 38, 'Expected exactly 38 public factice entries before migration');

    const constraint = (await db.query(`select conname,pg_get_constraintdef(oid) as definition
      from pg_constraint where conrelid='public.btp_sim_rates'::regclass and contype='c'
        and pg_get_constraintdef(oid) like '%verified_revision%'
        and pg_get_constraintdef(oid) like '%verified_at%'
      order by conname limit 1`)).rows[0];
    if (!constraint) throw Error('Could not locate the verified/current revision consistency check');
    const ident = '"' + constraint.conname.replaceAll('"', '""') + '"';
    const target = (await db.query(`select r.id,r.current_revision from public.btp_sim_rates r
      join public.btp_sim_rate_revisions v on v.rate_id=r.id and v.revision=r.verified_revision
      join public.btp_sim_sources s on s.id=v.source_id
      where r.status='verified' and s.code='valeur-factice-dao' order by r.code limit 1`)).rows[0];
    if (!target) throw Error('No verified factice rate found for divergence fixture');

    await db.exec(`alter table public.btp_sim_rates drop constraint ${ident}`);
    try {
      await db.query('update public.btp_sim_rates set current_revision=$2 where id=$1', [target.id, target.current_revision + 1]);
      const divergentBefore = await databaseSnapshot();
      const catalogBefore = await catalog();
      try {
        await db.exec(migration);
        throw Error('Migration unexpectedly accepted divergent revisions');
      } catch (error) {
        if (error.code !== '22023') throw error;
      }
      eq(await databaseSnapshot(), divergentBefore, 'Migration wrote rate or revision data before rejecting divergence');
      eq(await catalog(), catalogBefore, 'Public catalog changed after rejected migration');
      eq(fakeRates(catalogBefore).length, 38);
    } finally {
      await db.query('update public.btp_sim_rates set current_revision=$2 where id=$1', [target.id, target.current_revision]);
      await db.exec(`alter table public.btp_sim_rates add constraint ${ident} ${constraint.definition}`);
    }
    eq(await databaseSnapshot(), before, 'Disposable divergence fixture was not fully restored');
    eq(await catalog(), publicBefore, 'Public values or sources changed while divergence was rejected');
  });

  await test('#1140: les 38 montants et sources publics restent identiques après passage à pending', async () => {
    const before = await catalog();
    const beforeRates = fakeRates(before);
    const beforeSources = fakeSources(before);
    eq(beforeRates.length, 38);
    eq(beforeRates.filter(rate => rate.measure === 'cost').length, 30);
    eq(beforeRates.filter(rate => rate.measure === 'duration').length, 8);
    await db.exec(migration);
    const after = await catalog();
    eq(fakeRates(after), beforeRates, 'Public fake-rate amounts/source locators changed');
    eq(fakeSources(after), beforeSources, 'Public fake source changed');
    eq(after.rates.length, before.rates.length, 'Public rate count changed');
    const states = (await db.query(`select r.status,count(*)::int as count
      from public.btp_sim_rates r join public.btp_sim_rate_revisions v
        on v.rate_id=r.id and v.revision=coalesce(r.verified_revision,r.current_revision)
      join public.btp_sim_sources s on s.id=v.source_id
      where s.code='valeur-factice-dao' and r.measure in ('cost','duration')
      group by r.status order by r.status`)).rows;
    eq(states, [{ status: 'pending', count: 38 }], 'Expected exactly 38 factice rows pending');
  });

  await test('#1140: une autre ligne pending reste exclue du catalogue public', async () => {
    const publicAfter = await catalog();
    eq(publicAfter.rates.some(rate => rate.code === 'cost.construction.migration.pending-probe'), false);
    eq(publicAfter.sources.some(source => source.code === 'protunisie-construction-2026'), false);
    const row = (await db.query('select status,current_revision,verified_revision from public.btp_sim_rates where id=$1', [probe])).rows[0];
    eq(row, { status: 'pending', current_revision: 1, verified_revision: null });
  });
}
