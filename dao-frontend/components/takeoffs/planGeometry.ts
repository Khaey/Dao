export type Point = { x: number; y: number };
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export function positive(s: string) {
  const n = Number(s.trim().replace(',', '.'));
  return /^\d+([.,]\d+)?$/.test(s.trim()) && Number.isFinite(n) && n > 0 ? n : 0;
}
export function calibration(p: Point[], first: string, second: string) {
  if (p.length !== 4 || !positive(first) || !positive(second)) return null;
  const a = distance(p[0], p[1]),
    b = distance(p[2], p[3]);
  if (Math.min(a, b) < 2 || [p[2], p[3]].every((q) => p.slice(0, 2).some((r) => distance(q, r) < 1))) return null;
  const scale = positive(first) / a,
    measured = b * scale,
    gap = measured - positive(second);
  return { scale, measured, gap, percent: (100 * gap) / positive(second) };
}
const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
function overlap(a: number, b: number, c: number, d: number) {
  return Math.max(Math.min(a, b), Math.min(c, d)) <= Math.min(Math.max(a, b), Math.max(c, d));
}
export function measure(p: Point[], scale: number, closed = true) {
  if (p.length < (closed ? 3 : 2) || !(scale > 0)) return null;
  let length = 0,
    twice = 0;
  const count = closed ? p.length : p.length - 1;
  for (let i = 0; i < count; i++) {
    const a = p[i],
      b = p[(i + 1) % p.length],
      next = p[(i + 2) % p.length];
    if (distance(a, b) < 0.001) return null;
    if (
      (closed || i + 1 < count) &&
      cross(a, b, next) === 0 &&
      (a.x - b.x) * (next.x - b.x) + (a.y - b.y) * (next.y - b.y) > 0
    )
      return null;
    length += distance(a, b);
    twice += a.x * b.y - b.x * a.y;
    for (let j = i + 2; j < count; j++) {
      if (closed && i === 0 && j === count - 1) continue;
      const c = p[j],
        d = p[(j + 1) % p.length];
      if (
        overlap(a.x, b.x, c.x, d.x) &&
        overlap(a.y, b.y, c.y, d.y) &&
        cross(a, b, c) * cross(a, b, d) <= 0 &&
        cross(c, d, a) * cross(c, d, b) <= 0
      )
        return null;
    }
  }
  const area = closed ? (Math.abs(twice) * scale * scale) / 2 : 0;
  return (closed && !area) || !Number.isFinite(area + length * scale) ? null : { area, length: length * scale };
}
export type Opening = { type: string; width: string; height: string };
export function finishes(perimeter: number, h: string, openings: Opening[], confirmed: boolean) {
  if (
    !confirmed ||
    openings.some(
      (o) => !positive(o.width) || !positive(o.height) || (positive(o.height) > positive(h) && positive(h) > 0),
    )
  )
    return null;
  const doors = openings.reduce((n, o) => n + (o.type === 'Porte' ? positive(o.width) : 0), 0);
  const deductions = openings.reduce((n, o) => n + positive(o.width) * positive(o.height), 0);
  const walls = perimeter * positive(h) - deductions;
  if (doors > perimeter || (positive(h) && walls < 0)) return null;
  return { base: perimeter - doors, walls: positive(h) ? walls : 0, deductions, doors };
}
