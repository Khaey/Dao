// #629 T3b: typed tariffs remain in the canonical price register.
// This runs inside the existing PGlite fixture and rolls back every write.
export async function btpTypedPriceCases(db, test, { as }) {
  await test('#629 T3b typed price command enforces staff roles, single identity, idempotency and provenance', async () => {
    await db.exec('begin');
    const call = async (action, input, key) =>
      (await db.query('select public.btp_price_typed_command_v1($1,$2::jsonb,$3) as value',
        [action, JSON.stringify(input), key])).rows[0].value;
    const denied = async (fn, code) => {
      await db.exec('savepoint typed_invalid');
      try { await fn(); throw Error('Expected typed tariff rejection: ' + code); }
      catch (error) { if (error.code !== code) throw error; }
      finally { await db.exec('rollback to savepoint typed_invalid'); await db.exec('release savepoint typed_invalid'); }
    };
    try {
      const source = (await db.query('select id from public.btp_price_sources order by code limit 1')).rows[0]?.id;
      if (!source) throw Error('Price fixture source missing');
      const common = { sourceId: source, projectKind: 'construction', buildingUsage: 'house',
        variant: 'standard', observedOn: '2026-12-01', validFrom: '2026-12-01',
        sourceLocator: 'fixture-local-629', countryCode: 'TN' };
      const benchmarkInput = { ...common, tariffType: 'project_benchmark',scopeCode: 'house',
        basis: 'm2', surfaceDefinition: 'constructed',amountMinMinor: 100000,
        amountMaxMinor: 120000, taxBasis: 'TTC', currency: 'TND' };
      await as('clientA', () => denied(() => call('record', benchmarkInput, 'typed-client-629'), '42501'));
      const benchmark = await as('admin', () => call('record', benchmarkInput, 'typed-benchmark-629'));
      const benchmark2 = await as('admin', () => call('record', benchmarkInput, 'typed-benchmark-629'));
      if (benchmark.item.id !== benchmark2.item.id || benchmark.item.tariffType !== 'project_benchmark')
        throw Error('Typed benchmark idempotency or identity failed');
      if (benchmark.item.workId !== null || benchmark.item.currentRevision !== 1)
        throw Error('Benchmark has an invented work or wrong revision');
      await as('admin', () => denied(() => call('record', {...benchmarkInput,scopeCode:'another'}, 'typed-benchmark-629'), '22023'));
      const shareInput = { ...common, tariffType: 'breakdown_share',scopeCode: 'structure',
        basis: 'share_bp',surfaceDefinition: 'constructed', inclusionRelation: 'inside_base',
        parentId: benchmark.item.id,shareMinBp: 4500,shareMaxBp: 4500 };
      const share = await as('admin', () => call('record', shareInput, 'typed-share-629'));
      if (share.item.workId !== null || share.item.current.shareMaxBp !== 4500)
        throw Error('Share unexpectedly contains money or lacks basis points');
      await as('admin', () => denied(() => call('record', {...shareInput,variant:'premium'}, 'typed-bad-variant-629'), '23514'));
      await as('admin', () => denied(() => call('record', {itemId:share.item.id,expectedRevision:1,observedOn:'2026-12-01',validFrom:'2026-12-01',sourceLocator:'fixture-local-629',shareMinBp:4500,shareMaxBp:4500,amountMinMinor:100}, 'typed-bad-money-629'), '22023'));
      await as('admin', () => denied(() => call('verify', {itemId:share.item.id,expectedRevision:1}, 'typed-self-verify-629'), '42501'));
      // Legacy v1 may ONLY mutate work-unit prices; otherwise it would bypass
      // the typed provenance and sum-of-shares verification constraints.
      const legacy = async (action, input, key) =>
        db.query('select public.btp_price_command_v1($1,$2::jsonb,$3)', [action,JSON.stringify(input),key]);
      await as('admin', () => denied(() => legacy('retire',
        {itemId:share.item.id,expectedRevision:1,note:'Legacy must refuse typed'}, 'typed-v1-retire-629'), '22023'));
      await as('admin', () => denied(() => legacy('record',
        {itemId:share.item.id,expectedRevision:1,amountMinMinor:1,amountMaxMinor:1,taxBasis:'TTC',observedOn:'2026-12-01',validFrom:'2026-12-01',sourceLocator:'legacy-bypass'}, 'typed-v1-edit-629'), '22023'));
      // Work-unit tariffs have a separate existing v1 command; a typed command cannot rewrite them.
      const old = (await db.query("select id,current_revision from public.btp_price_items where tariff_type='work_unit' limit 1")).rows[0];
      await as('admin', () => denied(() => call('retire', {itemId:old.id,expectedRevision:old.current_revision,note:'Do not mutate work unit'},'typed-workunit-629'), '22023'));
      const count = (await db.query('select count(*)::int as n from dao_private.btp_price_command_receipts where scope=$1',['typed_price'])).rows[0].n;
      if (count !== 2) throw Error('Unexpected duplicated typed tariff receipt');
    } finally { await db.exec('rollback'); }
  });
}
