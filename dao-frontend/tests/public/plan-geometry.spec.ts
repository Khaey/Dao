import { test, expect } from '@playwright/test';
import { calibration, finishes, measure, positive } from '../../components/takeoffs/planGeometry';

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
  const l = points([0, 0], [500, 0], [500, 250], [300, 250], [300, 400], [0, 400]);
  expect(measure(l, 0.01)).toEqual({ area: 17, length: 18 });
  expect(measure(l.reverse(), 0.01)?.area).toBe(17);
  expect(measure(room.slice(0, 3), 0.01, false)?.length).toBe(9);
  expect(measure([room[0], room[2], room[1], room[3]], 0.01)).toBeNull();
  expect(measure([...room, room[0]], 0.01)).toBeNull();
});
test('Dalle avec murs de 20 cm, contour séparé obligatoire', () => {
  expect(measure(room, 0.01)?.area).toBe(20);
  expect(measure([], 0.01)).toBeNull();
  const outer = measure(points([-20, -20], [520, -20], [520, 420], [-20, 420]), 0.01)!;
  expect(outer.area).toBeCloseTo(23.76);
  expect((outer.area * 15) / 100).toBeCloseTo(3.564);
});
test('Finitions, confirmation explicite et ouvertures impossibles', () => {
  const openings = [
    { type: 'Porte', width: '0,90', height: '2' },
    { type: 'Fenêtre', width: '1,20', height: '1' },
  ];
  expect(finishes(18, '2,5', openings, false)).toBeNull();
  expect(finishes(18, '2,5', openings, true)).toMatchObject({ base: 17.1, walls: 42 });
  expect(finishes(18, '1', openings, true)).toBeNull();
});
