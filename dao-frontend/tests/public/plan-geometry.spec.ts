import { parsePlanSource, replacedPlan } from '../../components/takeoffs/plan-source';
import { test, expect } from '@playwright/test';
import { calibration, finishes, measure, positive } from '../../components/takeoffs/planGeometry';
import { comparePlans, readPlanArchive, withSnapshot, type PlanWork } from '../../components/takeoffs/plan-work';
import { openingLabel, planDisplayName } from '../../components/takeoffs/plan-labels';

const points = (...pairs: number[][]) => pairs.map(([x, y]) => ({ x, y }));
const room = points([0, 0], [500, 0], [500, 400], [0, 400]);
test('Échelle indépendante, écart et contrôle des cotes', () => {
  const scale = calibration(points([0, 0], [500, 0], [0, 0], [0, 408]), '5,00', '4')!;
  expect(scale.percent).toBeCloseTo(2);
  expect(scale.gap).toBeCloseTo(0.08);
  expect(calibration([...room.slice(0, 2), room[1], room[0]], '5', '5')).toBeNull();
  for (const bad of ['', '0', '-1', 'Infinity', '1e5']) expect(positive(bad)).toBe(0);
});
test('Pièce en L, lignes et refus des croisements', () => {
  const l = points([0, 0], [350, 0], [350, 260], [180, 260], [180, 400], [0, 400]);
  expect(measure(l, 0.01)?.area).toBeCloseTo(11.62);
  expect(measure(l, 0.01)?.length).toBeCloseTo(15);
  expect(measure(l.reverse(), 0.01)?.area).toBeCloseTo(11.62);
  expect(measure(room.slice(0, 3), 0.01, false)?.length).toBe(9);
  expect(measure([room[0], room[2], room[1], room[3]], 0.01)).toBeNull();
  expect(measure([...room, room[0]], 0.01)).toBeNull();
});
test('Dalle avec murs compris, contour extérieur séparé du contour de pièce', () => {
  expect(measure(room, 0.01)?.area).toBe(20);
  expect(measure([], 0.01)).toBeNull();
  const outer = measure(points([0, 0], [1210, 0], [1210, 880], [0, 880]), 0.01)!;
  expect(outer.area).toBeCloseTo(106.48);
  expect((outer.area * 15) / 100).toBeCloseTo(15.972);
  expect(Number(((outer.area * 15) / 100).toFixed(2))).toBe(15.97);
});
test('Finitions, confirmation explicite et ouvertures impossibles', () => {
  const openings = [
    { type: 'Porte', width: '0,90', height: '2' },
    { type: 'Fenêtre', width: '1,20', height: '1' },
  ];
  const mixed = [...openings, { type: 'Porte' as const, width: '0,8', height: '2' }];
  expect(mixed.map((_, i) => openingLabel(mixed, i))).toEqual(['Porte 1', 'Fenêtre 1', 'Porte 2']);
  expect(planDisplayName('HABS_salle-de-bain')).toBe('Plan relevé_salle-de-bain');
  expect(planDisplayName('HABITATION')).toBe('HABITATION');
  expect(finishes(18, '2,5', openings, false)).toBeNull();
  expect(finishes(18, '2,5', openings, true)).toMatchObject({ base: 17.1, walls: 42 });
  expect(finishes(18, '1', openings, true)).toBeNull();
});
test('Séjour 5 × 4 m : sol, tour, plinthes et murs après ouvertures', () => {
  const measured = measure(room, 0.01)!;
  const finish = finishes(measured.length, '2,5', [
    { type: 'Porte', width: '0,90', height: '2' },
    { type: 'Fenêtre', width: '1,20', height: '1' },
  ], true)!;
  expect(measured.area).toBe(20);
  expect(measured.length).toBe(18);
  expect(finish.base).toBeCloseTo(17.1);
  expect(finish.walls).toBe(42);
});

test('plan remplacé : avertissement uniquement pour une nouvelle révision visible de la même famille', () => {
  const documentId = '00000000-0000-4000-8000-000000000001';
  const revisionId = '00000000-0000-4000-8000-000000000002';
  const source = parsePlanSource(`Plan ${documentId} · révision ${revisionId} V1 · p. 2`)!;
  expect(source).toEqual({ documentId, revisionId, version: 1, page: 2 });
  const original = { id: revisionId, revisionNo: 1, isCurrent: true, document: { id: documentId } };
  const newer = { id: 'new-revision', revisionNo: 2, isCurrent: true, document: { id: 'new-file' } };
  expect(replacedPlan([{ revisions: [original] }], source)).toBe(false);
  expect(replacedPlan([{ revisions: [{ ...original, isCurrent: false }, newer] }], source)).toBe(true);
  expect(replacedPlan([{ revisions: [newer] }], source)).toBe(false);
  expect(replacedPlan([{ revisions: [{ ...original, isCurrent: false }, { ...newer, document: null }] }], source)).toBe(false);
  expect(parsePlanSource('Métré manuel')).toBeNull();
});

test('fichier de travail : versions, comparaison et refus des archives étrangères ou invalides', () => {
  const projectId = '00000000-0000-4000-8000-000000000003';
  const work: PlanWork = {
    documentId: '00000000-0000-4000-8000-000000000001', revisionId: '00000000-0000-4000-8000-000000000002', page: 1,
    marks: points([0, 0], [500, 0], [0, 0], [0, 400]), zone: [], multipleScales: false,
    first: '5', second: '4', acceptedScale: true,
    traces: [{ id: '1', kind: 'piece', name: 'Séjour', points: room, height: '2,5', heightConfirmed: true,
      thickness: '', openings: [{ type: 'Porte', width: '0,9', height: '2' }], openingsConfirmed: true }],
  };
  const first = withSnapshot([], work);
  expect(withSnapshot(first, work)).toBe(first);
  const second = withSnapshot(first, { ...work, traces: [{ ...work.traces[0], height: '3' }] });
  const text = JSON.stringify({ format: 'dao-plan-work-v1', projectId, snapshots: second });
  expect(readPlanArchive(text, projectId)?.snapshots).toHaveLength(2);
  expect(readPlanArchive(text, 'another-project')).toBeNull();
  expect(readPlanArchive('{', projectId)).toBeNull();
  expect(readPlanArchive(text.replace('"x":500', '"x":-500'), projectId)).toBeNull();
  expect(comparePlans(second[0], second[1])[0]).toMatchObject({ before: { area: 20, walls: 43.2 }, after: { area: 20, walls: 52.2 } });
});
