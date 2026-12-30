import test from 'node:test';
import assert from 'node:assert/strict';
import { assistantDescription, exclusions, simulate, validateAnswers, SimulatorInputError, selectedWorkIds, WISH_WORKS } from '../src/simulator/engine.js';
import { renderSimulationPdf, range } from '../src/simulator/pdf.js';
import { SimulatorService, claimSimulation, validateContact, reportEmail } from '../src/simulator/service.js';
import { createSimulatorAdminHandler, createSimulatorClaimHandler, createSimulatorPublicHandler } from '../src/server/simulatorHandler.js';
import { readFileSync } from 'node:fs';
import { GOVERNORATES, detectGovernorate, extractFacts, governorateKey } from '../src/assistant/understanding.js';
import { SIMULATOR_PRICE_CODES, addedEstimates, includesWork, referenceRanges, pricesOf, sitePlan, usualRooms, wishEstimate } from '../src/simulator/dao-estimates.js';
import type { SimCatalog, SimRate, SimWorkPrice } from '../src/simulator/contract.js';

// Liste de prix du référentiel, telle que la migration la crée : (position, code, unité, libellé, prix moyen…).
const workPrices: SimWorkPrice[] = [...readFileSync(new URL('../../supabase/migrations/20261231050000_btp_dao_price_list_v1.sql', import.meta.url), 'utf8')
  .matchAll(/^ {2}\(\d+,'([a-z0-9_]+)','([a-z0-9]+)','[^']+',(\d+)/gm)].map(m => ({ code: m[1], unitCode: m[2], amount: Number(m[3]) }));

// Référentiel au format de la façade publique ; les prix ci-dessous sont des valeurs
// de TEST (source « test-fixture »), jamais des prix de marché.
const W = (code: string, relevance: string, types = ['construction', 'renovation']) => ({ id: `id-${code}`, code, label: code.replace('btp_work_', ''), unitCode: 'm2', relevance, projectTypes: types, aliases: [] });
const L = (code: string, works: any[], types = ['construction', 'renovation']) => ({ id: `id-${code}`, code, label: code.replace('btp_lot_', ''), relevance: 'usual', projectTypes: types,
  subLots: [{ id: `sub-${code}`, code: `sub-${code}`, label: 'sub', relevance: 'usual', projectTypes: types, works }] });
const lots = [
  L('btp_lot_studies', [W('btp_work_architectural_plans', 'verify', ['construction']), W('btp_work_soil_study', 'conditional', ['construction'])], ['construction']),
  L('btp_lot_existing', [W('btp_work_selective_demolition', 'verify', ['renovation'])], ['renovation']),
  L('btp_lot_earth_structure', [W('btp_work_foundations', 'verify', ['construction']), W('btp_work_masonry', 'usual', ['construction'])], ['construction']),
  L('btp_lot_plumbing', [W('btp_work_water_network', 'usual'), W('btp_work_bathroom_equipment', 'conditional')]),
  L('btp_lot_electrical', [W('btp_work_electrical_network', 'verify')]),
  L('btp_lot_finishes', [W('btp_work_tiling', 'conditional'), W('btp_work_painting', 'usual')]),
  L('btp_lot_kitchen', [W('btp_work_kitchen', 'optional')]),
  L('btp_lot_outdoor', [W('btp_work_terrace', 'optional'), W('btp_work_pool', 'optional')]),
] as any;
let n = 0;
const R = (partial: Partial<SimRate>): SimRate => ({ code: `r${n++}`, measure: 'cost', projectKind: 'construction', scope: 'house', variant: 'all', basis: 'm2', label: 'x', lotCodes: [], workCodes: [],
  position: n, revision: 1, min: 0, max: 0, sourceCode: 'test-fixture', sourceLocator: 'test', verifiedAt: '2026-12-09', ...partial });
const rates: SimRate[] = [
  R({ variant: 'standard', min: 800_000, max: 1_200_000, label: 'base standard' }),
  R({ variant: 'confort', min: 1_200_000, max: 1_500_000, label: 'base confort' }),
  R({ variant: 'premium', min: 1_500_000, max: 2_500_000, label: 'base premium' }),
  R({ basis: 'share_bp', min: 4500, max: 4500, label: 'Gros œuvre', lotCodes: ['btp_lot_earth_structure'] }),
  R({ basis: 'share_bp', min: 800, max: 800, label: 'Plomberie', lotCodes: ['btp_lot_plumbing'] }),
  R({ basis: 'share_bp', min: 500, max: 500, label: 'Divers' }),
  R({ basis: 'share_bp', min: 500, max: 1000, label: 'Architecte', lotCodes: ['btp_lot_studies'], workCodes: ['btp_work_architectural_plans'] }),
  R({ scope: 'permit', basis: 'unit', min: 2_000_000, max: 5_000_000, label: 'Permis', lotCodes: ['btp_lot_studies'] }),
  R({ scope: 'kitchen', basis: 'unit', min: 4_000_000, max: 12_000_000, label: 'Cuisine', lotCodes: ['btp_lot_kitchen'], workCodes: ['btp_work_kitchen'] }),
  R({ projectKind: 'renovation', scope: 'apartment', variant: 'full', min: 800_000, max: 1_500_000, label: 'Rénovation totale' }),
  R({ projectKind: 'renovation', scope: 'bathroom', basis: 'unit', min: 5_000_000, max: 15_000_000, label: 'Salle de bains', lotCodes: ['btp_lot_plumbing'] }),
  R({ measure: 'duration', scope: 'r1', basis: 'project', min: 30, max: 60, label: 'Études' }),
  R({ measure: 'duration', scope: 'r1', basis: 'project', min: 120, max: 180, label: 'Gros œuvre', lotCodes: ['btp_lot_earth_structure'] }),
  R({ measure: 'duration', scope: 'r1', basis: 'project', variant: 'parallel', min: 20, max: 40, label: 'Extérieurs', lotCodes: ['btp_lot_outdoor'] }),
];
const catalog: SimCatalog = { catalogVersion: { code: 'TN-TEST', countryCode: 'TN', effectiveFrom: '2026-01-01' }, lots, rates,
  sources: [{ code: 'test-fixture', title: 'Jeu de test', publisher: 'Tests', kind: 'market_survey', uri: 'https://example.invalid', publishedOn: null, accessedOn: '2026-12-09' }] };

test('simulator: construction costs come only from verified rates, per poste and per tier', () => {
  const answers = validateAnswers({ kind: 'construction', model: 'r1', stage: 'land', wishes: ['kitchen', 'pool'], sizes: { surface: 200 }, governorate: 'Nabeul', tier: 'standard' });
  const report = simulate(catalog, answers);
  assert.equal(report.title, 'Villa R+1 à Nabeul');
  const byLabel = Object.fromEntries(report.cost.lines.map(l => [l.label, l]));
  assert.equal(byLabel['Gros œuvre'].min, 72_000_000); // 200 m² × 800 TND × 45 %
  assert.equal(byLabel['Gros œuvre'].max, 108_000_000);
  assert.equal(byLabel['Architecte'].min, 8_000_000);
  assert.equal(byLabel['Architecte'].max, 24_000_000);
  assert.equal(byLabel['Cuisine'].min, 4_000_000);
  assert.ok(byLabel['Permis']);
  assert.equal(report.cost.totalMin, report.cost.lines.reduce((s, l) => s + l.min, 0));
  assert.equal(report.cost.status, 'partial'); // la piscine et l'électricité n'ont aucun prix vérifié
  assert.ok(report.cost.unpriced.some(u => u.code === 'btp_work_pool'));
  assert.ok(report.cost.tierApplies);
  const premium = simulate(catalog, { ...answers, tier: 'premium' });
  assert.ok(premium.cost.totalMax > report.cost.totalMax);
  assert.match(report.cost.notes.join(' '), /non contractuelle/);
  // piscine au m² de bassin : chiffrée seulement quand la surface du bassin est déclarée
  const poolCatalog = { ...catalog, rates: [...rates, R({ scope: 'pool', min: 1_600_000, max: 2_100_000, label: 'Piscine', lotCodes: ['btp_lot_outdoor'], workCodes: ['btp_work_pool'] })] };
  assert.ok(simulate(poolCatalog, answers).cost.unpriced.some(u => u.code === 'btp_work_pool'));
  assert.ok(simulate(poolCatalog, answers).checks.some(c => c.title === 'Surface du bassin'));
  const withPool = simulate(poolCatalog, validateAnswers({ ...answers, sizes: { surface: 200, pool: 32 } }));
  const pool = withPool.cost.lines.find(l => l.label === 'Piscine');
  assert.equal(pool?.min, 51_200_000); assert.equal(pool?.max, 67_200_000); // 32 m² × 1 600 à 2 100 TND
  assert.ok(!withPool.cost.unpriced.some(u => u.code === 'btp_work_pool'));
  // durées : phases vérifiées du modèle R+1, la phase parallèle démarre avec la précédente
  assert.equal(report.schedule.status, 'available');
  assert.deepEqual(report.schedule.phases.map(p => p.label), ['Études', 'Gros œuvre', 'Extérieurs']);
  assert.equal(report.schedule.phases[2].startMinDays, report.schedule.phases[1].startMinDays);
  // 60 + 180 jours pour 150 m², adaptés aux 200 m² déclarés
  assert.equal(report.schedule.totalMaxDays, 263);
  assert.ok(report.complexity.level >= 4);
  assert.ok(report.checks.some(c => c.title === 'Autorisation de bâtir'));
});

test('#629 T5a canonical project benchmark does not silently price unrelated works', () => {
  const b = R({ code:'canonical.fake.for.unit.test', variant:'standard',
    min:800_000,max:900_000,includedWorkCodes:['btp_work_masonry'] });
  const result = simulate({...catalog,rates:[b]},validateAnswers({
    kind:'construction', model:'r1', stage:'land', sizes:{surface:180}, tier:'standard'
  }));
  assert.equal(result.cost.status,'partial');
  assert.equal(result.cost.lines.length,1);
  assert.equal(result.cost.lines[0].min,144_000_000);
  assert.ok(result.cost.unpriced.some(w=>w.code==='btp_work_electrical_network'));
  assert.ok(!result.cost.unpriced.some(w=>w.code==='btp_work_masonry'));
  const unknown = simulate({...catalog,rates:[{...b,includedWorkCodes:undefined}]},validateAnswers({
    kind:'construction', model:'r1', stage:'land', sizes:{surface:180}, tier:'standard'
  }));
  assert.equal(unknown.cost.status,'partial');
  assert.ok(unknown.cost.unpriced.some(w=>w.code==='btp_work_masonry'));
});

test('simulator: no verified rate means no invented figure', () => {
  const empty = { ...catalog, rates: [] };
  const report = simulate(empty, validateAnswers({ kind: 'construction', model: 'single_storey', sizes: { surface: 150 } }));
  assert.equal(report.cost.status, 'unavailable');
  assert.equal(report.cost.lines.length, 0);
  assert.equal(report.cost.totalMax, 0);
  assert.equal(report.schedule.status, 'unavailable');
  assert.equal(report.sources.length, 0);
  const noSurface = simulate(catalog, validateAnswers({ kind: 'construction', model: 'r1' }));
  assert.ok(!noSurface.cost.lines.some(l => l.label === 'Gros œuvre'));
  assert.ok(noSurface.checks.some(c => c.title === 'Surface habitable'));
});

test('#629 T9: Sousse villa 180m² and bathroom renovation never invent a benchmark', () => {
  // Source-free public projection: duration information may survive but no money.
  const unpriced = { ...catalog, rates: catalog.rates.filter(rate => rate.measure === 'duration') };
  const villa = simulate(unpriced, validateAnswers({
    kind:'construction',model:'r1',governorate:'Sousse',sizes:{surface:180},
    stage:'land',tier:'standard',wishes:['garage','garden'],
  }));
  assert.equal(villa.cost.status,'unavailable');
  assert.deepEqual(villa.cost.lines,[]);
  assert.equal(villa.cost.totalMin,0);assert.equal(villa.cost.totalMax,0);
  assert.ok(villa.cost.unpriced.some(w=>w.code==='btp_work_masonry'));
  assert.ok(villa.checks.some(c=>c.title==='Postes non chiffrés'));
  const bathroom = simulate(unpriced, validateAnswers({
    kind:'renovation',dwelling:'apartment',rooms:['bathroom'],condition:'full',
  }));
  assert.equal(bathroom.cost.status,'unavailable');
  assert.deepEqual(bathroom.cost.lines,[]);
  assert.equal(bathroom.cost.totalMax,0);
  assert.deepEqual(bathroom.cost.unpriced.map(w=>w.code),['bathroom']);
  assert.ok(bathroom.lots.some(l=>l.works.some(w=>w.code==='btp_work_bathroom_equipment'&&w.selected)));
});

test('simulator: renovation selects works by room and prices rooms by m² or forfait', () => {
  const report = simulate(catalog, validateAnswers({ kind: 'renovation', dwelling: 'apartment', rooms: ['bathroom', 'living', 'facade'], condition: 'full', sizes: { living: 30 } }));
  const selected = report.lots.flatMap(l => l.works.filter(w => w.selected).map(w => w.code));
  assert.ok(selected.includes('btp_work_bathroom_equipment'));
  assert.ok(selected.includes('btp_work_selective_demolition'));
  assert.ok(!selected.includes('btp_work_kitchen'));
  assert.ok(!selected.includes('btp_work_architectural_plans'));
  assert.equal(report.cost.lines.find(l => l.label.startsWith('Séjour'))!.min, 24_000_000);
  assert.ok(report.cost.lines.some(l => l.label === 'Salle de bains'));
  assert.deepEqual(report.cost.unpriced.map(u => u.code), ['facade']);
  assert.equal(report.cost.tierApplies, false);
});

test('simulator: visitor toggles override the rules; answers are strictly validated', () => {
  const report = simulate(catalog, validateAnswers({ kind: 'construction', model: 'r1', removed: ['btp_work_masonry'], added: ['btp_work_terrace'] }));
  const works = Object.fromEntries(report.lots.flatMap(l => l.works).map(w => [w.code, w.selected]));
  assert.equal(works.btp_work_masonry, false);
  assert.equal(works.btp_work_terrace, true);
  assert.ok(selectedWorkIds(report).includes('id-btp_work_terrace'));
  assert.throws(() => validateAnswers({ kind: 'villa' }), SimulatorInputError);
  assert.throws(() => validateAnswers({ kind: 'construction', price: 1 }), SimulatorInputError);
  assert.throws(() => validateAnswers({ kind: 'construction', sizes: { surface: 5 } }), SimulatorInputError);
  assert.throws(() => validateAnswers({ kind: 'construction', removed: ['<script>'] }), SimulatorInputError);
  assert.throws(() => validateContact({ firstName: 'A', lastName: 'B', phone: '12', email: 'x@y.tn' }), SimulatorInputError);
  assert.deepEqual(validateContact({ firstName: ' Sami ', lastName: 'Ben Ali', phone: '+216 98-123-456', email: 'Sami@Example.TN' }),
    { firstName: 'Sami', lastName: 'Ben Ali', phone: '+216 98 123 456', email: 'sami@example.tn' });
});

test('simulator PDF: valid PDF 1.4, WinAnsi accents, disclaimer and sources', () => {
  const answers = validateAnswers({ kind: 'construction', model: 'r1', stage: 'idea', wishes: ['kitchen'], sizes: { surface: 180 }, tier: 'confort', abroad: true });
  const report = simulate(catalog, answers);
  const bytes = renderSimulationPdf({ reference: 'SIM-261209-ABCDE', firstName: 'Sami', createdAt: new Date('2026-12-09T18:00:00Z'), answers, report, publicUrl: 'https://dao-dev.logiclab.fr' });
  const source = new TextDecoder('windows-1252').decode(bytes);
  assert.equal(source.slice(0, 8), '%PDF-1.4');
  assert.match(source, /%%EOF$/);
  assert.match(source, /Gros œuvre/);
  assert.match(source, /non contractuelle/);
  assert.match(source, /Sources des prix/);
  assert.match(source, /Jeu de test/);
  const xref = Number(source.match(/startxref\n(\d+)/)![1]);
  assert.equal(source.slice(xref, xref + 4), 'xref');
  assert.equal(range(1_234_000, 1_234_000), '1 250 TND');
});

test('simulator service: report is recomputed server-side, consent recorded, PDF e-mailed', async () => {
  const calls: any[] = [];
  const publicDb = { rpc: async (name: string) => { calls.push(name); return { data: catalog, error: null }; } };
  const serverDb = { rpc: async (name: string, args: any) => { calls.push([name, args]); return name === 'simulator_report_request_v1' ? { data: { id: 'req-1', reference: 'SIM-261209-ABCDE' }, error: null } : { data: null, error: null }; } };
  const sent: any[] = [];
  const config = { apiKey: 'k', from: 'D.A.O <noreply@example.invalid>', publicUrl: 'https://dao-dev.logiclab.fr' };
  const service = new SimulatorService(publicDb, () => serverDb, { send: async (m, _c, key) => { sent.push([m, key]); } }, () => config);
  await assert.rejects(service.requestReport({ answers: { kind: 'construction' }, contact: { firstName: 'Sami', lastName: 'B', phone: '98123456', email: 's@example.tn' }, consent: false, clientHash: null }), SimulatorInputError);
  const result = await service.requestReport({ answers: { kind: 'construction', model: 'r1', sizes: { surface: 200 } },
    contact: { firstName: 'Sami', lastName: 'B', phone: '98123456', email: 's@example.tn' }, consent: true, clientHash: 'a'.repeat(64) });
  assert.deepEqual(result, { reference: 'SIM-261209-ABCDE', email: 's@example.tn' });
  const insert = calls.find(c => Array.isArray(c) && c[0] === 'simulator_report_request_v1')[1].p_input;
  assert.equal(insert.consentVersion, 'simulateur-2026-12-09');
  assert.equal(insert.report.engine.version, 'simulator-rules-1');
  assert.match(insert.reportSha256, /^[0-9a-f]{64}$/);
  assert.equal(sent.length, 1);
  assert.equal(sent[0][1], 'simulator-report/req-1');
  assert.equal(sent[0][0].attachments[0].filename, 'simulation-dao-SIM-261209-ABCDE.pdf');
  assert.ok(calls.some(c => Array.isArray(c) && c[0] === 'simulator_report_mark_v1' && c[1].p_status === 'sent'));
  // A hot server process must pick up a withdrawn tariff for both GET and POST.
  const updated = { ...catalog, rates: [] };
  let current = catalog;
  let reads = 0;
  const fresh = new SimulatorService({ rpc: async () => { reads++; return { data: current, error: null }; } }, () => serverDb, { send: async () => {} }, () => config);
  assert.ok((await fresh.report({ kind: 'construction', sizes: { surface: 180 } })).report.cost.lines.length > 0);
  current = updated;
  assert.equal((await fresh.catalog()).rates.length, 0);
  assert.equal((await fresh.report({ kind: 'construction', sizes: { surface: 180 } })).report.cost.lines.length, 0);
  assert.equal(reads, 3);
  // échec d'envoi : statut « failed » enregistré, message neutre
  const failing = new SimulatorService(publicDb, () => serverDb, { send: async () => { throw new Error('provider detail'); } }, () => config);
  await assert.rejects(failing.requestReport({ answers: { kind: 'construction' }, contact: { firstName: 'Sami', lastName: 'B', phone: '98123456', email: 's@example.tn' }, consent: true, clientHash: null }),
    (e: any) => e.code === 'EMAIL_DELIVERY' && !/provider/.test(e.message));
  const mail = reportEmail({ contact: { firstName: 'Sami<b>', lastName: 'B', phone: '98123456', email: 's@example.tn' }, reference: 'SIM-1', report: simulate(catalog, validateAnswers({ kind: 'construction' })),
    publicUrl: 'https://x.example', from: 'D.A.O <a@b.tn>', pdf: new Uint8Array([1]) });
  assert.ok(!mail.html.includes('Sami<b>'));
});

test('simulator handlers: public API is strict; claim requires a JWT; admin passes through the RPC', async () => {
  const handler = createSimulatorPublicHandler({ catalog: async () => catalog, requestReport: async () => ({ reference: 'SIM-1', email: 'x' }) }, () => null);
  const get = await handler(new Request('https://x/api/public/simulator'));
  assert.equal(get.status, 200);
  assert.match(get.headers.get('cache-control')!, /no-store/);
  assert.equal((await handler(new Request('https://x', { method: 'POST', body: JSON.stringify({ action: 'report', extra: 1 }) }))).status, 400);
  assert.equal((await handler(new Request('https://x', { method: 'POST', body: 'x'.repeat(20_000) }))).status, 400);
  assert.equal((await handler(new Request('https://x', { method: 'POST', body: JSON.stringify({ action: 'report', answers: {}, contact: {}, consent: true }) }))).status, 200);
  const claim = createSimulatorClaimHandler(async () => ({ draftId: 'd', revision: 1 }), async h => h === 'Bearer ok' ? { id: 'u' } : null);
  assert.equal((await claim(new Request('https://x', { method: 'POST', body: '{}' }))).status, 401);
  assert.equal((await claim(new Request('https://x', { method: 'POST', headers: { authorization: 'Bearer ok' }, body: JSON.stringify({ answers: {} }) }))).status, 200);
  assert.equal((await claim(new Request('https://x', { method: 'POST', headers: { authorization: 'Bearer ok' }, body: JSON.stringify({ answers: {}, reference: 'x' }) }))).status, 400);
  const admin = createSimulatorAdminHandler({ rpc: async () => ({ data: null, error: { code: '42501' } }) }, async () => ({ id: 'u' }));
  assert.equal((await admin(new Request('https://x', { method: 'POST', body: JSON.stringify({ action: 'verify', input: {} }) }))).status, 403);
  assert.equal((await admin(new Request('https://x', { method: 'POST', body: JSON.stringify({ action: 'drop' }) }))).status, 400);
  const called: string[] = [], routed = createSimulatorAdminHandler({ rpc: async name => { called.push(name); return { data: {}, error: null }; } }, async () => ({ id: 'u' }));
  for (const action of ['price_list', 'market_list', 'market_accept', 'market_keep', 'market_settings', 'verify']) assert.equal((await routed(new Request('https://x', { method: 'POST', body: JSON.stringify({ action, input: {} }) }))).status, 200);
  assert.deepEqual(called, ['btp_dao_price_admin_v1', ...Array(4).fill('market_price_admin_v1'), 'btp_sim_admin_v1']);
});

test('simulator claim: simulation becomes an assistant draft with the same works', async () => {
  const edits: any[] = []; const profiles: any[] = [];
  const result = await claimSimulation({
    report: async raw => { const answers = validateAnswers(raw); return { answers, report: simulate(catalog, answers) }; },
    governorates: async () => [{ id: 'gov-nabeul', name_fr: 'Nabeul' }],
    assistant: {
      analyze: async (_actor, input) => { assert.equal(input.governorateId, 'gov-nabeul'); assert.equal(input.projectType, 'construction'); assert.match(input.description, /Villa R\+1/);
        return { draftId: 'draft', revision: 1, proposal: { items: [
          { id: 'id-btp_work_masonry', kind: 'work', selected: true }, { id: 'id-btp_work_pool', kind: 'work', selected: false }, { id: 'id-btp_work_kitchen', kind: 'work', selected: false },
        ] } }; },
      edit: async (_actor, input) => { edits.push(input.toggle); return { draftId: 'draft', revision: input.expectedRevision + 1, proposal: { items: [] } }; },
      profile: async (_actor, draftId, usageCode, scaleCode) => { profiles.push({ draftId, usageCode, scaleCode }); },
    },
  }, 'user', { answers: { kind: 'construction', model: 'r1', governorate: 'Nabeul', wishes: ['pool'], removed: ['btp_work_masonry'] } });
  assert.deepEqual(edits, [{ itemId: 'id-btp_work_masonry', selected: false }, { itemId: 'id-btp_work_pool', selected: true }]);
  // #619 S2 : la reprise recopie l'usage et l'échelle déduits des réponses sur le brouillon de l'assistant.
  assert.deepEqual(profiles, [{ draftId: 'draft', usageCode: 'housing_individual', scaleCode: 'dwelling' }]);
  assert.equal(result.draftId, 'draft');
  assert.equal(result.revision, 3);
  assert.equal(result.simulationOrigin.sourceReference, null);
  assert.equal(result.simulationOrigin.changed, null);
  assert.match(result.simulationOrigin.recomputedReportSha256, /^[0-9a-f]{64}$/);
  await assert.rejects(claimSimulation({ report: async () => { throw new Error('no'); }, governorates: async () => [], assistant: {} as any }, 'user', { reference: 'bad' }), SimulatorInputError);
});

test('#619 S2 / #614: simulator claim never infers a collective building from « appartement »', async () => {
  const profiles: any[] = [];
  const result = await claimSimulation({
    report: async raw => { const answers = validateAnswers(raw); return { answers, report: simulate(catalog, answers) }; },
    governorates: async () => [],
    assistant: {
      analyze: async () => ({ draftId: 'draft', revision: 1, proposal: { items: [] } }),
      edit: async () => ({ draftId: 'draft', revision: 2, proposal: { items: [] } }),
      profile: async (_actor, draftId, usageCode, scaleCode) => { profiles.push({ draftId, usageCode, scaleCode }); },
    },
  }, 'user', { answers: { kind: 'renovation', dwelling: 'apartment', rooms: ['bathroom'], condition: 'refresh' } });
  assert.deepEqual(profiles, [{ draftId: 'draft', usageCode: 'unspecified', scaleCode: 'small_works' }]);
  assert.equal(result.usageCode, 'unspecified');
});

test('#629 T6: original work scope is fail-closed, while unchanged scope retains provenance', async () => {
  const answers = { kind: 'construction', model: 'r1', wishes: ['pool'] };
  const report = simulate(catalog, validateAnswers(answers));
  let created = 0;
  let saved: any = null;
  const deps = {
    report: async (raw: unknown) => { const validated = validateAnswers(raw); return { answers: validated, report: simulate(catalog, validated) }; },
    answersByReference: async () => answers,
    contextByReference: async (reference: string) => ({
      reference, catalogVersion: 'TN-2025-archive', reportSha256: 'a'.repeat(64),
      selectedWorkIds: selectedWorkIds(report),
    }),
    governorates: async () => [],
    assistant: {
      analyze: async (_actor: string, input: any) => {
        created++;
        saved = input.simulationOrigin;
        return { draftId: 'draft-claim', revision: 1, proposal: { items: [] } };
      },
      edit: async () => { throw new Error('unexpected edit'); },
    },
  };
  const result = await claimSimulation(deps, 'client', { reference: 'SIM-261213-ABCDE' });
  assert.equal(result.draftId, 'draft-claim');
  assert.equal(saved.sourceReference, 'SIM-261213-ABCDE');
  assert.equal(saved.sourceCatalogVersion, 'TN-2025-archive');
  assert.equal(saved.sourceReportSha256, 'a'.repeat(64));
  assert.equal(saved.changed, true);
  assert.deepEqual(saved.addedWorkIds, []);
  assert.deepEqual(saved.removedWorkIds, []);
  assert.equal(Object.keys(saved).some(key => /amount|price|cost/i.test(key)), false);
  await assert.rejects(
    claimSimulation({ ...deps, contextByReference: async (reference: string) => ({
      reference, catalogVersion: 'TN-2025-archive', reportSha256: 'a'.repeat(64),
      selectedWorkIds: ['retired-work'],
    }) }, 'client', { reference: 'SIM-261213-ABCDE' }),
    (error: unknown) => error instanceof SimulatorInputError && /ont évolué/.test(error.message),
  );
  assert.equal(created, 1, 'A stale scope must not create an assistant draft');
  await assert.rejects(claimSimulation({
    report: deps.report,
    answersByReference: async () => ({ kind: 'construction' }),
    governorates: async () => [],
    assistant: {} as any,
  }, 'client', { reference: 'SIM-261213-ABCDE' }), SimulatorInputError);
});
// ---- Simulateur à 4 types (21/12/2026) : bâtiment et autre construction ----
const DEMO = 'valeur-factice-dao';
let m = 0;
const Q = (partial: Partial<SimRate>): SimRate => ({ code: `q${m++}`, measure: 'cost', projectKind: 'building', scope: 'housing', variant: 'confort', basis: 'm2', label: 'q', lotCodes: [], workCodes: [],
  position: m, revision: 1, min: 0, max: 0, sourceCode: DEMO, sourceLocator: 'factice', verifiedAt: '2026-12-21', ...partial });
const quickRates: SimRate[] = [
  Q({ min: 1_100_000, max: 1_600_000 }),
  Q({ variant: 'standard', min: 1_000_000, max: 1_450_000 }),
  Q({ scope: 'basement', variant: 'park', min: 1_000_000, max: 1_400_000 }),
  Q({ projectKind: 'other', scope: 'pool', variant: 'concrete', min: 1_800_000, max: 2_600_000 }),
  Q({ projectKind: 'other', scope: 'fence_wall', variant: 'medium', basis: 'unit', min: 260_000, max: 420_000 }),
  Q({ projectKind: 'other', scope: 'extension', variant: 'confort', min: 1_300_000, max: 1_800_000 }),
  Q({ measure: 'duration', scope: 'housing', variant: 'all', basis: 'project', min: 540, max: 900, label: 'Construction d’un immeuble' }),
];
const quickCatalog = { ...catalog, rates: quickRates } as SimCatalog;

test('simulator 4 types: a building is priced per m² with its basement, flagged as demo, with a study note', () => {
  const answers = validateAnswers({ kind: 'building', use: 'housing', levels: 4, base: 'park', sizes: { total: 1000 }, tier: 'confort' });
  const report = simulate(quickCatalog, answers);
  assert.equal(report.cost.status, 'complete');
  // 1000 m² × 1 100–1 600 TND + emprise 250 m² × 1 000–1 400 TND, en millimes
  assert.equal(report.cost.totalMin, 1_000 * 1_100_000 + 250 * 1_000_000);
  assert.equal(report.cost.totalMax, 1_000 * 1_600_000 + 250 * 1_400_000);
  assert.equal(report.cost.demo, true);
  assert.ok(report.cost.lines.every(line => line.demo));
  assert.ok(report.cost.notes.some(note => /étude de maîtrise d’œuvre/.test(note)));
  assert.equal(report.lots.length, 0);
  assert.equal(report.schedule.status, 'available');
  assert.ok(report.complexity.level >= 4);
  assert.equal(report.title, 'Immeuble de logements');
});

test('simulator #1098: accepts the reported building and hangar sizes and preserves decimal room areas', () => {
  const commerce80 = validateAnswers({ kind: 'building', use: 'commercial', levels: 2, base: 'none', sizes: { total: 80 } });
  const commerce400 = validateAnswers({ kind: 'building', use: 'commercial', levels: 2, base: 'none', sizes: { total: 400 } });
  assert.equal(commerce80.sizes?.total, 80);
  assert.equal(commerce400.sizes?.total, 400);
  const commercialCatalog = { ...quickCatalog, rates: [Q({ scope: 'commercial', min: 1_100_000, max: 1_600_000 })] };
  const report80 = simulate(commercialCatalog, commerce80);
  const report400 = simulate(commercialCatalog, commerce400);
  assert.equal(report80.cost.totalMin, 80 * 1_100_000);
  assert.equal(report400.cost.totalMin, 5 * report80.cost.totalMin);
  const garage25 = validateAnswers({ kind: 'other', other: 'hangar', hangarType: 'metal', sizes: { hangar: 25 } });
  assert.equal(garage25.sizes?.hangar, 25);
  assert.equal(simulate(quickCatalog, garage25).cost.status, 'unavailable');
  const bathroom = validateAnswers({ kind: 'renovation', dwelling: 'house', rooms: ['bathroom'], condition: 'full', sizes: { bathroom: 4.5 } });
  assert.equal(bathroom.sizes?.bathroom, 4.5);
  const report = simulate({ ...quickCatalog, rates: [R({ projectKind: 'renovation', scope: 'bathroom', variant: 'full', basis: 'm2', min: 100_001, max: 200_001, label: 'Tarif de test au m²' })] }, bathroom);
  assert.equal(report.cost.totalMin, Math.round(4.5 * 100_001));
  assert.equal(report.cost.totalMax, Math.round(4.5 * 200_001));
  assert.ok(report.summary.some(line => line.includes('salle de bain 4,5 m²')));
  const pdf = new TextDecoder('windows-1252').decode(renderSimulationPdf({ reference: 'SIM-261230-ABCDE', firstName: 'Ahmed', createdAt: new Date('2026-12-30T12:00:00Z'), answers: bathroom, report, publicUrl: 'https://dao-dev.logiclab.fr' }));
  assert.match(pdf, /salle de bain 4,5 m²/);
  assert.equal(validateAnswers({ kind: 'building', use: 'commercial', sizes: { total: 20 } }).sizes?.total, 20);
  assert.equal(validateAnswers({ kind: 'building', use: 'commercial', sizes: { total: 20000 } }).sizes?.total, 20000);
  assert.throws(() => validateAnswers({ kind: 'building', use: 'commercial', sizes: { total: 19 } }), SimulatorInputError);
  assert.throws(() => validateAnswers({ kind: 'building', use: 'commercial', sizes: { total: 20001 } }), SimulatorInputError);
  assert.equal(validateAnswers({ kind: 'other', other: 'hangar', hangarType: 'metal', sizes: { hangar: 15 } }).sizes?.hangar, 15);
  assert.equal(validateAnswers({ kind: 'other', other: 'hangar', hangarType: 'metal', sizes: { hangar: 5000 } }).sizes?.hangar, 5000);
  assert.throws(() => validateAnswers({ kind: 'other', other: 'hangar', hangarType: 'metal', sizes: { hangar: 14 } }), SimulatorInputError);
  assert.throws(() => validateAnswers({ kind: 'other', other: 'hangar', hangarType: 'metal', sizes: { hangar: 5001 } }), SimulatorInputError);
  assert.throws(() => validateAnswers({ kind: 'renovation', dwelling: 'house', rooms: ['bathroom'], sizes: { bathroom: 4.55 } }), SimulatorInputError);
});

test('simulator 4 types: other constructions use their own unit (m² de bassin, mètre linéaire, extension à 2 niveaux)', () => {
  const fence = simulate(quickCatalog, validateAnswers({ kind: 'other', other: 'fence', fenceType: 'wall', fenceHeight: 'medium', sizes: { fence: 80 } }));
  assert.equal(fence.cost.totalMin, 80 * 260_000);
  assert.equal(fence.cost.totalMax, 80 * 420_000);
  const pool = simulate(quickCatalog, validateAnswers({ kind: 'other', other: 'pool', poolType: 'concrete', sizes: { pool: 32 } }));
  assert.equal(pool.cost.totalMin, 32 * 1_800_000);
  const ext = simulate(quickCatalog, validateAnswers({ kind: 'other', other: 'extension', extLevels: 2, sizes: { extension: 25 }, tier: 'confort' }));
  assert.equal(ext.cost.totalMin, 50 * 1_300_000);
});

test('simulator 4 types: without a verified value the price is unavailable, never invented', () => {
  const none = simulate({ ...quickCatalog, rates: [] }, validateAnswers({ kind: 'building', use: 'office', levels: 3, base: 'none', sizes: { total: 800 } }));
  assert.equal(none.cost.status, 'unavailable');
  assert.equal(none.cost.totalMax, 0);
  const hangar = simulate(quickCatalog, validateAnswers({ kind: 'other', other: 'hangar', hangarType: 'metal', sizes: { hangar: 400 } }));
  assert.equal(hangar.cost.status, 'unavailable');
});

test('simulator 4 types: answers are strictly validated and ignore fields of other kinds', () => {
  assert.throws(() => validateAnswers({ kind: 'building', use: 'castle' }), SimulatorInputError);
  assert.throws(() => validateAnswers({ kind: 'building', levels: 99 }), SimulatorInputError);
  assert.throws(() => validateAnswers({ kind: 'other', other: 'pool', sizes: { fence: 99999 } }), SimulatorInputError);
  const a = validateAnswers({ kind: 'other', other: 'pool', poolType: 'shell', fenceType: 'wall', use: 'office' });
  assert.equal(a.use, null); assert.equal(a.fenceType, null); assert.equal(a.poolType, 'shell');
});

test('national guides: Tunis 280 m², renovation, missing dimensions and priority of approved rates', () => {
  const source = { code:'guide', title:'Test', publisher:'Test', uri:'https://example.org/', kind:'market_survey', publishedOn:null, accessedOn:'2026-12-22' };
  const guides = [
    { ...R({variant:'confort',min:1200000,max:1600000}), source },
    { ...R({projectKind:'renovation',scope:'apartment',variant:'full',min:800000,max:1500000}), source },
    { ...R({projectKind:'renovation',scope:'bathroom',basis:'unit',min:5000000,max:15000000}), source }
  ];
  const sample = { ...catalog, rates:[], sources:[], guides };
  const a = validateAnswers({kind:'construction', model:'r1_flat', stage:'land', wishes:['garden'], governorate:'Tunis', sizes:{surface:280}});
  const report = simulate(sample, a);
  assert.equal(report.cost.guide, true);
  assert.equal(report.cost.totalMin,336000000);
  assert.equal(report.cost.totalMax,448000000);
  assert.equal(report.sources[0].code,'guide');
  assert.equal(simulate({...catalog,guides}, a).cost.guide,undefined);
  // #836 : une estimation D.A.O. sans lien est chiffrée et présentée comme telle, jamais comme un guide cité.
  const own = { ...source, code:'estimation-dao', publisher:'D.A.O.', uri:null, kind:'dao_rule' };
  const estimated = simulate({ ...sample, workPrices, guides: guides.map(g => ({ ...g, source: own })) }, a);
  // Deux logements : 1 300 (liste de prix) × 1,05 = 1 365 TND/m², plus un jardin de 190 m², à la taille de la maison.
  assert.equal(estimated.cost.totalMin, 280 * 1365000 + 14500000);
  assert.match(estimated.cost.notes[0], /calculés par D\.A\.O\..*pas encore relus par un professionnel/);
  assert.doesNotMatch(report.cost.notes[0], /calculés par D\.A\.O\./);
  assert.equal(simulate({ ...sample, guides: guides.map(g => ({ ...g, source: { ...own, kind:'market_survey' } })) }, a).cost.status,'unavailable');
  assert.equal(simulate(sample,{...a,sizes:{}}).cost.perUnit,'m²');
  const flat = validateAnswers({kind:'renovation',dwelling:'apartment',condition:'full',rooms:['whole','bathroom'],sizes:{whole:80}});
  assert.equal(simulate(sample,flat).cost.totalMin,64000000);
  assert.equal(simulate(sample,{...flat,rooms:['bathroom']}).cost.totalMin,5000000);
});

// #836 : signalé par Ahmed le 25/12/2026, « Rafraîchir » et « Tout refaire » donnaient le même prix de cuisine.
test('D.A.O. estimates: every choice that changes the work changes the price', () => {
  const source = { code: 'estimation-dao', title: 'Estimation', publisher: 'D.A.O.', uri: 'https://dao.tn/simulateur', kind: 'dao_rule', publishedOn: null, accessedOn: '2026-12-25' };
  const G = (projectKind: string, scope: string, variant: string, basis: string, min: number, max: number) => ({ ...R({ code: `cost.${projectKind}.${scope}.${variant}`, projectKind: projectKind as any, scope, variant, basis: basis as any, min, max }), source });
  const guides = [
    G('construction', 'house', 'confort', 'm2', 1300000, 1750000),
    G('renovation', 'apartment', 'refresh', 'm2', 340000, 460000), G('renovation', 'apartment', 'full', 'm2', 975000, 1300000),
    G('renovation', 'kitchen', 'all', 'unit', 8000000, 13250000), G('renovation', 'bathroom', 'all', 'unit', 7250000, 12000000), G('renovation', 'facade', 'all', 'm2', 45000, 65000),
  ];
  const demo = (scope: string, variant: string, min: number, max: number, projectKind = 'building') => R({ code: `${scope}.${variant}`, projectKind: projectKind as any, scope, variant, min, max, sourceCode: 'valeur-factice-dao' });
  const own = { ...catalog, workPrices, sources: [], guides, rates: [demo('pool', 'concrete', 1525000, 2050000, 'other'), demo('housing', 'confort', 1200000, 1625000), demo('mixed', 'confort', 1200000, 1625000)] };
  const cost = (answers: object) => simulate(own, validateAnswers(answers)).cost;
  const sizes: Record<string, [number, number]> = { kitchen: [8, 16], bathroom: [4, 9], living: [20, 45], bedrooms: [12, 40], facade: [80, 250] };
  for (const [room, [small, large]] of Object.entries(sizes)) {
    const at = (condition: string, size?: number) => cost({ kind: 'renovation', dwelling: 'apartment', rooms: [room], condition, sizes: size ? { [room]: size } : {} });
    assert.ok(at('refresh', large).totalMax < at('full', large).totalMin, `${room} : rafraîchir coûte nettement moins que tout refaire`);
    // Rénovation moyenne (29/12/2026) : toujours entre les deux autres niveaux, sans repère publié.
    for (const size of [small, large, undefined]) for (const end of ['totalMin', 'totalMax'] as const)
      assert.ok(at('refresh', size)[end] < at('medium', size)[end] && at('medium', size)[end] < at('full', size)[end], `${room} moyenne`);
    assert.ok(at('full', small).totalMax < at('full', large).totalMax, `${room} : la surface compte`);
    assert.ok(at('refresh', small).totalMax < at('refresh', large).totalMax);
    assert.notEqual(at('refresh').totalMin, at('full').totalMin, `${room} : même sans surface`);
    assert.equal(at('full', small).status, 'complete');
  }
  assert.equal(cost({ kind: 'renovation', dwelling: 'apartment', rooms: ['kitchen'], condition: 'full', sizes: { kitchen: 10 } }).totalMin, 26500000);
  const whole = (condition: string, extra = {}) => cost({ kind: 'renovation', dwelling: 'apartment', rooms: ['whole'], condition, sizes: { whole: 100 }, ...extra });
  assert.ok(whole('refresh').totalMax < whole('medium').totalMin && whole('medium').totalMax < whole('full').totalMin);
  assert.ok(whole('medium', { removed: ['btp_work_painting'] }).totalMin < whole('medium').totalMin);
  assert.equal(whole('medium').status, 'complete');
  assert.equal(cost({ kind: 'renovation', dwelling: 'apartment', rooms: ['whole', 'kitchen'], condition: 'full', sizes: { whole: 100 } }).lines.length, 1);

  const house = { kind: 'construction', model: 'r1', stage: 'land', sizes: { surface: 200, pool: 32 } };
  const base = cost(house);
  assert.deepEqual([base.totalMin, base.totalMax], [260000000, 350000000]);
  assert.ok(cost({ ...house, model: 'single_storey' }).totalMin > base.totalMin);
  assert.ok(cost({ ...house, model: 'r1_flat' }).totalMin > base.totalMin);
  // Les coefficients ne se cumulent pas : le catalogue n'est jamais modifié par une simulation.
  const before = JSON.stringify(own);
  const single = { ...house, model: 'single_storey', removed: ['btp_work_painting'] };
  const tower = { kind: 'building', use: 'mixed', levels: 8, base: 'none', sizes: { total: 800 } };
  for (const answers of [single, tower]) assert.deepEqual(cost(answers), cost(answers));
  assert.equal(JSON.stringify(own), before);
  for (const wish of ['pool', 'garage', 'terrace', 'garden', 'kitchen']) assert.ok(cost({ ...house, wishes: [wish] }).totalMin > base.totalMin, wish);
  assert.equal(cost({ ...house, wishes: ['pool'] }).totalMin, 260000000 + 32 * 1525000);
  assert.equal(cost({ ...house, wishes: ['pool'], removed: ['btp_work_pool'] }).totalMin, base.totalMin);
  // Bassin non précisé : 8 x 4 m proposé, quelle que soit la maison ; la demande a toujours un prix.
  const wish = (name: string, sizes: object, model = 'r1') => cost({ ...house, model, wishes: [name], sizes }).lines.find((l: { code: string }) => l.code === `estimate.construction.${name}`)!;
  for (const surface of [100, 301, 1000]) assert.equal(wish('pool', { surface }).min, 32 * 1525000);
  // Terrasse et jardin grandissent avec la maison, et sans saut : 1 m² de plus ne change presque rien.
  for (const name of ['terrace', 'garden']) {
    assert.ok(wish(name, { surface: 300 }).min > wish(name, { surface: 90 }).min, name);
    for (let s = 60; s < 700; s++) { const step = wish(name, { surface: s + 1 }).min - wish(name, { surface: s }).min; assert.ok(step >= 0 && step < 2500000, `${name} ${s}`); }
  }
  const plan = (sizes: object, wishes = ['pool', 'garage', 'terrace', 'garden'], model = 'single_storey') => sitePlan({ surface: 150, model: model as 'r1', wishes: wishes as [], sizes });
  assert.deepEqual([plan({}).cars, plan({ garageCars: 3 }).garage, plan({}, [], 'r1_flat').cars, plan({}, [], 'r1_flat').kitchens], [1, 60, 2, 2]);
  // Terrain connu : les options proposées tiennent sur le terrain ; ce que le visiteur fixe est respecté, et signalé si cela déborde.
  for (const land of [206, 250, 400, 1000]) { const p = plan({ land }); assert.ok(p.used <= land && !p.over, `${land} ${p.used}`); }
  assert.equal(plan({ land: 400, pool: 32 }).garden, 100);
  // Garage : progression régulière, jamais un doublement pour 1 m² de plus ; une place choisie vaut toujours 20 m².
  for (const model of ['r1', 'r1_flat']) for (let s = 40; s < 1100; s++) {
    const at = (surface: number) => sitePlan({ surface, model: model as 'r1', wishes: ['garage'] }).garage;
    assert.ok(at(s + 1) >= at(s) && at(s + 1) - at(s) <= 2, `${model} ${s}`);
  }
  // Jardin : un grand terrain agrandit le jardin proposé, sans prendre toute la place libre.
  const lawn = (land?: number) => sitePlan({ surface: 120, model: 'single_storey', wishes: ['garden'], sizes: land ? { land } : {} }).garden;
  assert.deepEqual([undefined, 300, 1000, 5000].map(lawn), [80, 80, 260, 600]);
  // Terrain serré : une part reste libre pour les accès, ou le rapport le signale.
  for (const land of [250, 300, 400, 1000]) { const p = plan({ land }); assert.ok(p.free >= land * .1 - 1 && !p.tight, `${land} ${p.free}`); }
  assert.ok(plan({ land: 206 }).tight);
  assert.ok(simulate(own, validateAnswers({ ...house, model: 'single_storey', wishes: ['garden'], sizes: { surface: 200, land: 210 } })).checks.some(c => c.title === 'Accès et reculs'));
  assert.equal(plan({ land: 206, pool: 50 }).pool, 50); assert.equal(plan({ land: 206, pool: 50 }).over, true);
  const crowded = simulate(own, validateAnswers({ ...house, model: 'single_storey', wishes: ['pool'], sizes: { surface: 200, land: 206, pool: 50 } }));
  assert.ok(crowded.checks.some(c => c.title === 'Place sur le terrain'));
  // Cuisine : 10 m de meubles pour toutes les maisons, une par logement, modifiable, et selon la gamme ; environ 20 000 TND TTC en confort pour 10 m de meubles.
  const kitchen = wish('kitchen', { surface: 150 });
  for (const surface of [70, 100, 400]) assert.equal(wish('kitchen', { surface }).min, kitchen.min);
  assert.ok(Math.abs(wish('kitchen', { surface: 300 }, 'r1_flat').min - 2 * kitchen.min) <= 500000); // arrondi
  assert.equal(wish('kitchen', { surface: 300, kitchenCount: 1 }, 'r1_flat').min, kitchen.min);
  const byTier = (tier: 'standard' | 'premium') => wishEstimate(pricesOf(own)!, 'kitchen', sitePlan({ wishes: ['kitchen'] }), tier);
  assert.ok(byTier('standard').max < kitchen.min && byTier('premium').min > kitchen.max);
  // Aucun double comptage : le prix au m² ne contient ni les options, ni les meubles de cuisine.
  for (const code of Object.values(WISH_WORKS)) assert.equal(includesWork(code, null, null), false, code);
  // Chambres et salles de bain : les nombres habituels sont déjà dans le prix au m² ; seul l'écart compte, dans les deux sens.
  assert.deepEqual([100, 150, 300, 1000].map(s => Object.values(usualRooms(s))), [[2, 2], [3, 2], [5, 3], [6, 4]]);
  const rooms = (sizes: object) => cost({ ...house, sizes: { surface: 150, ...sizes } });
  assert.deepEqual(rooms({ bedroomCount: 3, bathroomCount: 2 }).lines, rooms({}).lines);
  const more = rooms({ bathroomCount: 3 }), less = rooms({ bathroomCount: 1 }), usualCost = rooms({});
  assert.equal(more.totalMin - usualCost.totalMin, usualCost.totalMin - less.totalMin); assert.ok(more.totalMin > usualCost.totalMin);
  assert.ok(rooms({ bedroomCount: 4 }).totalMax > usualCost.totalMax);
  for (const bad of [0, 31, 1.5, '2']) assert.throws(() => validateAnswers({ ...house, sizes: { surface: 150, bathroomCount: bad } }), SimulatorInputError);

  // Décocher un travail retire son poste, le recocher rend le prix ; un travail ajouté hors prix est signalé.
  const flat = { kind: 'renovation', dwelling: 'apartment', condition: 'full', rooms: ['whole'], sizes: { whole: 100, kitchen: 12 } };
  const works = ['btp_work_painting', 'btp_work_tiling', 'btp_work_water_network', 'btp_work_electrical_network', 'btp_work_selective_demolition'];
  for (const rooms of [['whole'], ['kitchen']]) for (const work of works)
    assert.ok(cost({ ...flat, rooms, removed: [work] }).totalMin < cost({ ...flat, rooms }).totalMin, `${rooms[0]} sans ${work}`);
  assert.equal(cost({ ...flat, added: ['btp_work_painting'] }).totalMin, cost(flat).totalMin);
  assert.equal(cost({ ...flat, rooms: ['kitchen'], removed: [...works, 'btp_work_kitchen'] }).status, 'unavailable');
  // Un travail coché en plus est chiffré, y compris une piscine dont la surface n'a pas été demandée.
  const terrace = cost({ ...flat, added: ['btp_work_terrace'] });
  assert.deepEqual([terrace.status, terrace.unpriced.length], ['complete', 0]);
  assert.equal(terrace.totalMin - cost(flat).totalMin, terrace.lines.find(l => l.code === 'estimate.renovation.added.btp_work_terrace')!.min);
  assert.equal(cost({ ...house, sizes: { surface: 200 }, added: ['btp_work_pool'] }).totalMin, 260000000 + 32 * 1525000);
  assert.ok(cost({ ...house, removed: ['btp_work_painting'] }).totalMin < base.totalMin);
  const facade = simulate(own, validateAnswers({ kind: 'renovation', dwelling: 'house', rooms: ['facade'], condition: 'full', sizes: { facade: 100 } }));
  assert.ok(facade.lots.every(l => l.works.every(w => !w.selected || w.code === 'btp_work_facade_render')), 'une façade ne demande ni carrelage ni électricité');

  const building = (use: string, levels: number) => cost({ kind: 'building', use, levels, base: 'none', sizes: { total: 800 } }).totalMin;
  assert.equal(building('housing', 4), 960000000);
  assert.ok(building('housing', 8) > building('housing', 6));
  assert.ok(building('mixed', 4) > building('housing', 4));
});

// Repères en ligne avant la liste de prix unique (26/12/2026), en dinars : prix de départ inchangés, montants inchangés.
// Cuisine : 10 m de meubles depuis le 29/12/2026 (accord du propriétaire).
// Clôtures : quantités revues le 28/12/2026 d'après des devis, voir le test suivant pour les montants en ligne.
const BEFORE: Record<string, [number, number]> = {
  'building.basement.full': [1100, 1475], 'building.basement.park': [875, 1200], 'building.commercial.confort': [1000, 1350], 'building.commercial.premium': [1325, 1775], 'building.commercial.standard':
  [825, 1125], 'building.housing.confort': [1200, 1625], 'building.housing.premium': [1600, 2175], 'building.housing.standard': [975, 1325], 'building.mixed.confort': [1200, 1625],
  'building.mixed.premium': [1600, 2175], 'building.mixed.standard': [975, 1325], 'building.office.confort': [1375, 1850], 'building.office.premium': [1875, 2525], 'building.office.standard': [1100,
  1500], 'construction.house.confort': [1300, 1750], 'construction.house.premium': [1875, 2525], 'construction.house.standard': [1075, 1450], 'other.extension.confort': [1300, 1750],
  'other.extension.premium': [1725, 2325], 'other.extension.standard': [1075, 1450], 'other.fence_mesh.low': [60, 80], 'other.fence_mesh.medium': [80, 110], 'other.fence_mesh.tall': [105, 140],
  'other.fence_stone.low': [250, 335], 'other.fence_stone.medium': [405, 545], 'other.fence_stone.tall': [500, 680], 'other.fence_wall.low': [170, 230], 'other.fence_wall.medium': [275, 370],
  'other.fence_wall.tall': [340, 455], 'other.hangar.metal': [375, 525], 'other.hangar.precast': [700, 925], 'other.pool.concrete': [1525, 2050], 'other.pool.shell': [1575, 2125],
  'renovation.apartment.full': [975, 1300], 'renovation.apartment.refresh': [340, 460], 'renovation.bathroom.all': [7250, 12000], 'renovation.facade.all': [45, 65], 'renovation.house.full': [1175,
  1575], 'renovation.house.refresh': [400, 540], 'renovation.kitchen.all': [26500, 44000],
};
// Clôture en mur (29/12/2026) : quantité relevée d'après trois devis ; seuls ces repères ont bougé depuis l'origine.
const wallFence = (key: string) => /^other\.fence_(wall|stone)\./.test(key);
test('price list: starting prices give exactly the amounts already online; one change moves only what uses it', () => {
  const prices = Object.fromEntries(workPrices.map(p => [p.code, p.amount]));
  assert.equal(workPrices.length, 28);
  const start = referenceRanges(prices);
  assert.deepEqual(Object.fromEntries(Object.entries(start).filter(([k]) => !wallFence(k)).map(([k, v]) => [k, v.map(x => x / 1000)]).sort()), Object.fromEntries(Object.entries(BEFORE).filter(([k]) => !wallFence(k)).sort()));
  for (const key of Object.keys(BEFORE).filter(wallFence)) assert.ok(start[key][0] / 1000 / BEFORE[key][0] > 1.15 && start[key][0] / 1000 / BEFORE[key][0] < 1.4, key);
  const dearer = referenceRanges({ ...prices, btp_work_tiling: prices.btp_work_tiling * 1.4 });
  for (const key of ['construction.house.confort', 'renovation.apartment.full', 'renovation.bathroom.all', 'building.housing.confort', 'other.extension.confort']) assert.ok(dearer[key][1] > BEFORE[key][1] * 1000, key);
  for (const key of ['other.fence_wall.medium', 'other.hangar.metal', 'renovation.facade.all', 'building.basement.park']) assert.deepEqual(dearer[key], start[key], key);

  // La liste des prix utiles au simulateur est complète.
  referenceRanges(Object.fromEntries([...SIMULATOR_PRICE_CODES].filter(code => code in prices).map(code => [code, prices[code]])));

  // Les montants servis avec le barème sont ignorés dès que la liste existe ; une valeur sourcée et vérifiée est gardée.
  const own = { code: 'estimation-dao', title: 'Estimation', publisher: 'D.A.O.', uri: null, kind: 'dao_rule', publishedOn: null, accessedOn: '2026-12-26' };
  const guides = [{ ...R({ variant: 'confort', min: 1, max: 2 }), source: own }];
  const demo = R({ projectKind: 'building', scope: 'office', variant: 'confort', min: 1, max: 2, sourceCode: 'valeur-factice-dao' });
  const sourced = R({ projectKind: 'building', scope: 'housing', variant: 'confort', min: 900_000, max: 950_000 });
  const list = { ...catalog, sources: [], guides, rates: [demo, sourced], workPrices };
  const total = (answers: object, c: SimCatalog = list) => simulate(c, validateAnswers(answers)).cost.totalMin;
  const villa = { kind: 'construction', model: 'r1', sizes: { surface: 100 } };
  assert.equal(total(villa), 130_000_000);
  assert.equal(total({ kind: 'building', use: 'office', levels: 3, base: 'none', sizes: { total: 100 } }), 137_500_000);
  assert.equal(total({ kind: 'building', use: 'housing', levels: 3, base: 'none', sizes: { total: 100 } }), 90_000_000);
  const raised = { ...list, workPrices: workPrices.map(p => p.code === 'btp_work_structure' ? { ...p, amount: p.amount * 1.2 } : p) };
  assert.ok(total(villa, raised) > total(villa));
  // Un prix minuscule ne fait jamais disparaître le prix d'un parcours.
  const tiny = referenceRanges(Object.fromEntries(workPrices.map(p => [p.code, 1])));
  assert.ok(Object.values(tiny).every(([min, max]) => min > 0 && max >= min));
});

// Montants en ligne : baisse générale de 30 % (27/12/2026, migration 20270101030000), puis sept prix et les murs de clôture relevés d'après des devis (20270101040000).
test('price list: 30 % off, then seven prices and walls raised from field quotes', () => {
  const lowered = Object.fromEntries(workPrices.map(p => { const step = p.amount < 100_000 ? 500 : p.amount < 1_000_000 ? 5_000 : 50_000; return [p.code, Math.round(p.amount * 7 / 10 / step) * step]; }));
  Object.assign(lowered, { btp_work_masonry: 45_000, dao_price_inner_plaster: 19_000, btp_work_facade_render: 26_000, btp_work_tiling: 60_000, btp_work_floor_screed_surface: 18_000, btp_work_demolition_surface: 18_000, btp_work_terrace: 110_000 });
  const online = Object.fromEntries(Object.entries(referenceRanges(lowered)).map(([key, value]) => [key, value.map(x => x / 1000)]));
  for (const [key, value] of Object.entries(online)) if (!wallFence(key)) for (const i of [0, 1]) assert.ok(value[i] / BEFORE[key][i] > .64 && value[i] / BEFORE[key][i] < .9, `${key} ${value}`);
  // Huit prix nommés sortis de « Divers » (20270101160000) : mêmes totaux, puis chacun ne change que ce qui l'utilise.
  const named = Object.fromEntries([...readFileSync(new URL('../../supabase/migrations/20270101160000_btp_dao_prices_named_items_v1.sql', import.meta.url), 'utf8')
    .matchAll(/^ {2}\(27\d,'([a-z0-9_]+)','[a-z0-9]+','[^']+',(\d+)/gm)].map(m => [m[1], Number(m[2])]));
  assert.equal(Object.keys(named).length, 8);
  const split = { ...lowered, ...named };
  assert.deepEqual([...SIMULATOR_PRICE_CODES].filter(code => !(split[code] > 0)), []);
  assert.deepEqual(referenceRanges(split), referenceRanges(lowered));
  const moved = (code: string) => { const next = referenceRanges({ ...split, [code]: split[code] * 2 }); return Object.keys(next).filter(key => next[key][0] !== online[key][0] * 1000).map(key => key.replace(/\.[a-z]+$/, '')).filter((key, i, all) => all.indexOf(key) === i).sort().join(); };
  assert.deepEqual(Object.keys(named).map(moved), ['other.hangar', 'other.hangar', 'other.fence_mesh', 'other.fence_stone', 'building.housing,building.mixed', 'building.mixed,building.office', 'building.basement', 'building.basement']);
  const expected = { 'construction.house.confort': [950, 1300], 'renovation.apartment.full': [750, 1000], 'other.hangar.metal': [275, 350], 'renovation.kitchen.all': [18750, 31250],
    'other.fence_mesh.low': [40, 55], 'other.fence_mesh.medium': [60, 80], 'other.fence_mesh.tall': [75, 100], 'other.fence_wall.low': [195, 265], 'other.fence_wall.medium': [320, 430],
    'other.fence_wall.tall': [395, 535], 'other.fence_stone.low': [250, 340], 'other.fence_stone.medium': [410, 555], 'other.fence_stone.tall': [510, 690] };
  for (const [key, value] of Object.entries(expected)) assert.deepEqual(online[key], value, key);
});

// #836 : chaque travail que le visiteur peut cocher finit par un prix, sans compter deux fois ce qui est déjà compris.
test('added works: priced from the list, equivalents only add the difference, never counted twice', () => {
  const prices: Record<string, number> = { ...Object.fromEntries(workPrices.map(p => [p.code, p.amount])), btp_work_parquet_massif_ou_contrecolle: 88000, btp_work_sol_stratifie_ou_parquet_flottant: 44000,
    btp_work_zellige_ou_marbre: 170000, btp_work_fenetre_en_bois: 1050000, btp_work_fenetre_en_aluminium_isolante: 730000, btp_work_climatiseur_split_12_000_btu: 1850000, btp_work_piscine_en_coque: 1550000 };
  const W = (code: string) => ({ code: `btp_work_${code}`, label: code });
  const apartment = { rooms: ['whole' as const], condition: 'full' as const, dwelling: 'apartment' as const, model: null, sizes: { whole: 100 }, removed: new Set<string>() };
  const price = (codes: string[], scope: object = {}, list = prices) => addedEstimates(list, codes.map(W), { ...apartment, ...scope });
  const one = (code: string, scope: object = {}) => price([code], scope).lines[0];

  // 3 climatiseurs × 1 850 TND HT, TVA de 19 %, plus ou moins 20 %.
  assert.deepEqual(one('climatiseur_split_12_000_btu'), { ...one('climatiseur_split_12_000_btu'), basis: 'quantité : 3', min: 5300000, max: 7950000 });
  assert.ok(one('climatiseur_split_12_000_btu', { sizes: { whole: 200 } }).min > one('climatiseur_split_12_000_btu').max, 'la surface compte');

  // Parquet à la place du carrelage : la différence seulement ; carrelage décoché : le prix entier.
  assert.equal(one('parquet_massif_ou_contrecolle').basis, 'environ 40 m², différence de prix');
  assert.equal(one('parquet_massif_ou_contrecolle', { removed: new Set(['btp_work_tiling']) }).basis, 'environ 40 m²');
  assert.ok(one('parquet_massif_ou_contrecolle').max < one('parquet_massif_ou_contrecolle', { removed: new Set(['btp_work_tiling']) }).min);
  assert.deepEqual(price(['sol_stratifie_ou_parquet_flottant']).included.map(w => w.code), ['btp_work_sol_stratifie_ou_parquet_flottant'], 'moins cher que le carrelage déjà compté');
  // Deux fenêtres cochées se partagent les mêmes ouvertures.
  const both = price(['fenetre_en_bois', 'fenetre_en_aluminium_isolante']).lines;
  assert.ok(both.every(l => l.max < one(l.label).min));
  // Une seule piscine, en coque si elle est cochée.
  assert.deepEqual(price(['pool', 'piscine_en_coque']).lines.map(l => l.basis), ['environ 32 m²']);
  assert.equal(price(['pool', 'piscine_en_coque']).lines[0].label, 'piscine_en_coque');
  // Neuf ouvrages tirés de devis (28/12/2026) : tous chiffrés en rénovation, l'escalier d'une maison neuve est déjà compris.
  const quoted = { btp_work_mur_de_cloture_enduit: 230000, btp_work_mur_exterieur_double: 59000, btp_work_escalier_en_beton: 2850000, btp_work_marche_en_marbre: 115000, btp_work_seuil_en_marbre: 100000,
    btp_work_enduit_monocouche: 36000, btp_work_forme_de_pente_du_toit: 30000, btp_work_etancheite_liquide_avec_fibre_de_verre: 25000, btp_work_trottoir: 70000 };
  const nine = Object.keys(quoted).map(code => code.replace('btp_work_', ''));
  const added = price(nine, {}, { ...prices, ...quoted });
  assert.equal(added.lines.length + added.included.length, 9); assert.equal(added.unpriced.length, 0);
  // 60 m × 230 TND HT, TVA de 19 %, plus ou moins 20 %.
  assert.deepEqual([added.lines[0].basis, added.lines[0].min, added.lines[0].max], ['environ 60 m', 13150000, 19700000]);
  const house = price(nine, { rooms: null, condition: null, dwelling: null, model: 'r1', sizes: { surface: 150 } }, { ...prices, ...quoted });
  assert.ok(!house.lines.some(l => l.code === 'btp_work_escalier_en_beton')); assert.equal(house.unpriced.length, 0);
  // Ouvrages de la migration du 29/12/2026 : chacun a un prix et une quantité, en rénovation comme en construction.
  const quotes = Object.fromEntries([...readFileSync(new URL('../../supabase/migrations/20270102020000_btp_quotes_works_v1.sql', import.meta.url), 'utf8')
    .matchAll(/^ {6}\(\d+,'(btp_work_[a-z0-9_]+)','btp_sub_[a-z_]+','[^']+','[a-z0-9]+',\d+(?:::bigint)?,(\d+)/gm)].map(m => [m[1], Number(m[2])]));
  const fresh = Object.keys(quotes).map(code => code.replace('btp_work_', ''));
  assert.equal(fresh.length, 14);
  for (const scope of [{}, { rooms: null, condition: null, dwelling: null, model: 'r1', sizes: { surface: 150 } }]) {
    const priced = price(fresh, scope, { ...prices, ...quotes });
    assert.equal(priced.lines.length, fresh.length); assert.equal(priced.unpriced.length, 0);
  }
  // Sans prix dans la liste ou ouvrage inconnu : signalé, jamais une erreur.
  assert.deepEqual(price(['climatiseur_split_12_000_btu', 'ouvrage_inconnu'], {}, Object.fromEntries(workPrices.map(p => [p.code, p.amount]))).unpriced.length, 2);
});

// ---- Audit de PILOT 14 (27/12/2026) : #03, #04, #06, #07 et #14 ----
const auditSource = { code: 'estimation-dao', title: 'Estimation', publisher: 'D.A.O.', uri: null, kind: 'dao_rule', publishedOn: null, accessedOn: '2026-12-27' };
const auditCatalog = (): SimCatalog => {
  const ranges = Object.keys(BEFORE).map(key => { const [projectKind, scope, variant] = key.split('.'); return { projectKind: projectKind as any, scope, variant }; });
  const basis = (r: { projectKind: string; scope: string }) => r.projectKind === 'renovation' && ['kitchen', 'bathroom'].includes(r.scope) ? 'unit' as const : 'm2' as const;
  const demo = (r: typeof ranges[number]) => R({ code: `d.${r.projectKind}.${r.scope}.${r.variant}`, ...r, basis: r.scope.startsWith('fence') ? 'unit' : 'm2', min: 1, max: 2, sourceCode: DEMO });
  return { ...catalog, workPrices, sources: [{ code: DEMO, title: 'Valeur factice de démonstration, à remplacer', publisher: 'D.A.O.', uri: null, kind: 'dao_rule', publishedOn: null, accessedOn: '2026-12-21' }],
    rates: ranges.filter(r => ['building', 'other'].includes(r.projectKind)).map(demo),
    guides: ranges.filter(r => ['construction', 'renovation'].includes(r.projectKind)).map(r => ({ ...R({ code: `g.${r.projectKind}.${r.scope}.${r.variant}`, ...r, basis: basis(r), min: 1, max: 2 }), source: auditSource })) };
};
const cross = (options: Record<string, unknown[]>) => Object.entries(options).reduce<any[]>((list, [key, values]) => list.flatMap(a => values.map(v => ({ ...a, [key]: v }))), [{}]);

test('audit #03: two simulations with different prices never give the assistant the same text', () => {
  const list = auditCatalog();
  const tier = ['standard', 'confort', 'premium'];
  const cases = [
    ...cross({ kind: ['other'], other: ['fence'], fenceType: ['mesh', 'wall', 'stone'], fenceHeight: ['low', 'medium', 'tall'], sizes: [{ fence: 5 }, { fence: 150 }] }),
    ...cross({ kind: ['other'], other: ['extension'], extLevels: [1, 2], tier, sizes: [{ extension: 20 }, { extension: 60 }] }),
    ...cross({ kind: ['other'], other: ['hangar'], hangarType: ['metal', 'precast'], sizes: [{ hangar: 200 }, { hangar: 5000 }] }),
    ...cross({ kind: ['other'], other: ['pool'], poolType: ['concrete', 'shell'], sizes: [{ pool: 20 }, { pool: 40 }] }),
    ...cross({ kind: ['building'], use: ['housing', 'commercial', 'office', 'mixed'], levels: [2, 8], base: ['none', 'park', 'full'], tier, sizes: [{ total: 500 }, { total: 900 }] }),
    ...cross({ kind: ['construction'], model: ['single_storey', 'r1', 'r1_flat'], stage: ['land'], tier, wishes: [[], ['garden'], ['garage', 'kitchen']], sizes: [{ surface: 100 }, { surface: 280 }] }),
    ...cross({ kind: ['renovation'], dwelling: ['house', 'apartment'], condition: ['refresh', 'medium', 'full'], rooms: [['whole'], ['kitchen'], ['bathroom', 'kitchen'], ['facade']], sizes: [{ whole: 100, kitchen: 12, bathroom: 5, facade: 90 }] }),
  ];
  const seen = new Map<string, number>();
  for (const answers of cases) {
    const valid = validateAnswers(answers), report = simulate(list, valid), text = assistantDescription(valid, report);
    assert.ok(report.cost.totalMin > 0, text);
    assert.equal(seen.get(text) ?? report.cost.totalMin, report.cost.totalMin, text);
    seen.set(text, report.cost.totalMin);
  }
  const fence = { kind: 'other', other: 'fence', fenceType: 'stone', fenceHeight: 'medium', sizes: { fence: 150 }, governorate: 'Sousse' };
  const text = assistantDescription(validateAnswers(fence), simulate(list, validateAnswers(fence)));
  assert.match(text, /Clôture de 150 m, pierre ou béton décoratif, hauteur 2 m\./);
  assert.equal(extractFacts(text).find(f => f.key === 'fence')?.value, '150 m, pierre ou béton décoratif, hauteur 2 m');
  const house = { kind: 'construction', model: 'r1', tier: 'premium', sizes: { surface: 150 } };
  assert.equal(extractFacts(assistantDescription(validateAnswers(house), simulate(list, validateAnswers(house)))).find(f => f.key === 'finish')?.value, 'premium');
});

test('audit #07: the summary keeps the rooms and the level of work', () => {
  const at = (rooms: string[], condition: string) => { const r = simulate(auditCatalog(), validateAnswers({ kind: 'renovation', dwelling: 'house', rooms, condition, sizes: { kitchen: 12, whole: 100 } })); return [r.title, ...r.summary].join(' '); };
  assert.match(at(['kitchen'], 'full'), /À refaire entièrement : cuisine\./);
  assert.doesNotMatch(at(['kitchen'], 'full'), /Le logement/);
  assert.match(at(['whole'], 'refresh'), /^Rafraîchissement d’une maison/);
  assert.match(at(['whole'], 'full'), /^Rénovation complète d’une maison/);
  assert.match(at(['whole'], 'medium'), /^Rénovation moyenne d’une maison.*Le logement demande une rénovation moyenne\./);
  assert.match(at(['kitchen'], 'medium'), /Rénovation moyenne : cuisine\./);
});

test('audit #04 and #14: exclusions next to the amount, readable sources everywhere', () => {
  const list = auditCatalog();
  const pdfText = (answers: object) => { const a = validateAnswers(answers), report = simulate(list, a);
    return { report, text: Buffer.from(renderSimulationPdf({ reference: 'SIM-261227-ABCDE', firstName: 'Test', createdAt: new Date('2026-12-27'), answers: a, report, publicUrl: 'https://x' })).toString('latin1') }; };
  for (const answers of [{ kind: 'other', other: 'fence', fenceType: 'stone', fenceHeight: 'medium', sizes: { fence: 150 } }, { kind: 'building', use: 'housing', levels: 4, base: 'none', sizes: { total: 800 } }]) {
    const { report, text } = pdfText(answers);
    assert.doesNotMatch(JSON.stringify(report) + text, /factice/);
    assert.match(text, /source : D\.A\.O\./);
    assert.equal(report.sources.length, 1);
  }
  const base = simulate(list, validateAnswers({ kind: 'construction', model: 'r1', sizes: { surface: 150 } })).cost;
  assert.equal(exclusions({ ...base, unpriced: [{ code: 'x', label: 'Isolation extérieure' }] }), 'Hors isolation extérieure');
  assert.equal(exclusions({ ...base, unpriced: [1, 2, 3].map(n => ({ code: `${n}`, label: `Poste ${n}` })) }), 'Hors poste 1 et 2 autres postes');
  assert.equal(exclusions({ ...base, unpriced: [] }), '');
});

test('audit #06: the 24 governorates of the simulator reach the database names', async () => {
  // Noms relevés dans la base de dao.tn le 27/12/2026.
  const database = ['Ariana', 'Béja', 'Ben Arous', 'Bizerte', 'Gabès', 'Gafsa', 'Jendouba', 'Kairouan', 'Kasserine', 'Kebili', 'Le Kef', 'Mahdia', 'Manouba', 'Médenine', 'Monastir', 'Nabeul', 'Sfax', 'Sidi Bou Zid', 'Siliana', 'Sousse', 'Tataouine', 'Tozeur', 'Tunis', 'Zaghouan'];
  assert.equal(new Set(database.map(governorateKey)).size, 24);
  const reached = new Set<string>();
  for (const governorate of GOVERNORATES) {
    await claimSimulation({ report: async raw => { const answers = validateAnswers(raw); return { answers, report: simulate(catalog, answers) }; },
      governorates: async () => database.map(name_fr => ({ id: name_fr, name_fr })),
      assistant: { edit: async () => ({}), analyze: async (_actor, input) => {
        assert.ok(input.governorateId, governorate); reached.add(input.governorateId!);
        assert.equal((input.simulationOrigin!.answers as any).governorate, governorate);
        return { draftId: 'd', revision: 1, proposal: { items: [] } }; } } }, 'user', { answers: { kind: 'construction', model: 'r1', governorate } });
  }
  assert.equal(reached.size, 24);
  for (const name of database) assert.equal(governorateKey(detectGovernorate(`Villa à ${name}`)!.name), governorateKey(name));
});

test('audit #08 to #10: every project gets a duration that grows with its size', () => {
  const days = { building: [540, 900], extension: [90, 210], pool: [60, 150], hangar: [90, 240], fence: [15, 60] } as const;
  const guide = { code: 'g', projectKind: 'renovation', scope: 'apartment', variant: 'full', basis: 'm2', label: 'Tout refaire', min: 1, max: 2,
    source: { code: 'estimation-dao', title: 'Estimation D.A.O.', publisher: 'D.A.O.', kind: 'dao_rule', uri: null, publishedOn: null, accessedOn: '2026-12-26' } } as const;
  const served: SimCatalog = { ...catalog, guides: [guide], rates: [...rates, ...Object.entries(days).map(([scope, [min, max]]) => R({ measure: 'duration', basis: 'project',
    projectKind: scope === 'building' ? 'building' : 'other', scope: scope === 'building' ? 'housing' : scope, min, max, label: scope }))] };
  const schedule = (answers: object) => simulate(served, validateAnswers(answers)).schedule;
  const grows = (list: object[]) => list.map(schedule).reduce((previous, next) => {
    assert.ok(next.totalMinDays > previous.totalMinDays && next.totalMaxDays > previous.totalMaxDays); return next; });
  grows([30, 800, 5000].map(hangar => ({ kind: 'other', other: 'hangar', sizes: { hangar } })));
  grows([10, 100, 2000].map(fence => ({ kind: 'other', other: 'fence', sizes: { fence } })));
  grows([8, 32, 100].map(pool => ({ kind: 'other', other: 'pool', sizes: { pool } })));
  grows([1, 2].map(extLevels => ({ kind: 'other', other: 'extension', extLevels, sizes: { extension: 40 } })));
  grows([100, 3000, 20000].map(total => ({ kind: 'building', use: 'housing', sizes: { total } })));
  grows([60, 150, 600].map(surface => ({ kind: 'construction', model: 'r1', sizes: { surface } })));
  // La taille de référence rend la durée du barème telle quelle.
  assert.deepEqual([schedule({ kind: 'other', other: 'hangar', sizes: { hangar: 800 } })].map(s => [s.totalMinDays, s.totalMaxDays]), [[90, 240]]);

  for (const dwelling of ['house', 'apartment', null]) for (const room of ['whole', 'kitchen', 'bathroom', 'living', 'bedrooms', 'facade']) {
    for (const condition of ['refresh', 'medium', 'full', null]) {
      const at = (size?: number) => ({ kind: 'renovation', dwelling, condition, rooms: [room], sizes: size ? { [room]: size } : {} });
      assert.equal(schedule(at()).status, 'partial'); assert.match(schedule(at()).notes[0], /^Taille non précisée/);
      assert.ok(schedule(at()).totalMinDays > 0);
      grows([at(15), at(40)]);
    }
    const total = (condition: string) => schedule({ kind: 'renovation', dwelling, condition, rooms: [room], sizes: { [room]: 30 } }).totalMaxDays;
    assert.ok(total('full') > total('medium') && total('medium') > total('refresh'));
  }
  const report = simulate(served, validateAnswers({ kind: 'renovation', dwelling: 'house', condition: 'full', rooms: ['whole', 'kitchen'], sizes: { whole: 100 } }));
  assert.deepEqual(report.schedule.phases.map(p => p.label), ['Tout le logement — tout refaire']); // la cuisine est déjà comprise
  assert.ok(report.sources.some(s => s.code === 'estimation-dao'));
  const level = (hangar: number) => simulate(served, validateAnswers({ kind: 'other', other: 'hangar', sizes: { hangar } })).complexity.level;
  assert.deepEqual([100, 800, 5000].map(level), [1, 2, 3]);
});

// #1098: the existing D.A.O. price list can yield an indicative bathroom estimate;
// it must remain distinct from a professionally verified benchmark.
test('D.A.O. guide: 4,5 m² bathroom is chiffrable with the existing price list', () => {
  const source = { code:'estimation-dao', title:'Estimation indicative D.A.O.', publisher:'D.A.O.', uri:'https://dao.tn/simulateur', kind:'dao_rule', publishedOn:null, accessedOn:'2026-12-25' } as const;
  const guides = [{ ...R({ projectKind:'renovation', scope:'bathroom', variant:'all', basis:'unit', min:7250000, max:12000000 }), source }];
  const report = simulate({ ...catalog, rates:[], sources:[], workPrices, guides }, validateAnswers({ kind:'renovation', dwelling:'apartment', condition:'full', rooms:['bathroom'], sizes:{ bathroom:4.5 } }));
  assert.equal(report.cost.status, 'complete');
  assert.equal(report.cost.guide, true);
  assert.equal(report.cost.totalMin, 7000000);
  assert.equal(report.cost.totalMax, 11500000);
  assert.equal(report.cost.lines[0].basis, '4,5 m²');
  assert.match(report.cost.notes[0], /pas encore relus par un professionnel/);
});
