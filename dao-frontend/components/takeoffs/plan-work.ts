import { calibration, finishes, measure, positive, type Opening, type Point } from './planGeometry';

export type ShapeKind = 'piece' | 'line' | 'slab';
export type Trace = {
  id: string; kind: ShapeKind; points: Point[]; name: string; height: string; heightConfirmed: boolean;
  thickness: string; openings: Opening[]; openingsConfirmed: boolean;
};
export type PlanWork = {
  documentId: string; revisionId: string; page: number; marks: Point[]; zone: Point[];
  multipleScales: boolean; first: string; second: string; acceptedScale: boolean; traces: Trace[];
};
export type PlanSnapshot = PlanWork & { savedAt: string };
export type PlanArchive = { format: 'dao-plan-work-v1'; projectId: string; snapshots: PlanSnapshot[] };

// A portable working file, not a command to the takeoff engine. The caller must
// resolve every document against the currently authorized dossier before use.
export function readPlanArchive(text: string, projectId: string): PlanArchive | null {
  try {
    const data = JSON.parse(text);
    const uuid = (v: unknown) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
    const short = (v: unknown, max = 80): v is string => typeof v === 'string' && v.length <= max;
    const points = (v: unknown, max: number): v is Point[] => Array.isArray(v) && v.length <= max &&
      v.every(p => p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.y >= 0 && p.x <= 4096 && p.y <= 4096);
    const trace = (t: Trace) => t && (uuid(t.id) || (typeof t.id === 'string' && /^[1-9]\d{0,3}$/.test(t.id))) && ['piece', 'line', 'slab'].includes(t.kind) &&
      short(t.name) && short(t.height, 14) && short(t.thickness, 14) &&
      typeof t.heightConfirmed === 'boolean' && typeof t.openingsConfirmed === 'boolean' &&
      points(t.points, t.kind === 'line' ? 500 : 80) && Array.isArray(t.openings) && t.openings.length <= 100 &&
      t.openings.every(o => o && ['Porte', 'Fenêtre'].includes(o.type) && short(o.width, 14) && short(o.height, 14));
    if (!data || data.format !== 'dao-plan-work-v1' || data.projectId !== projectId ||
      !Array.isArray(data.snapshots) || !data.snapshots.length || data.snapshots.length > 50) return null;
    for (const s of data.snapshots) {
      if (!s || !uuid(s.documentId) || !uuid(s.revisionId) || !Number.isInteger(s.page) || s.page < 1 || s.page > 10000 ||
        !short(s.savedAt, 40) || !Number.isFinite(Date.parse(s.savedAt)) ||
        !points(s.marks, 4) || !points(s.zone, 2) || typeof s.multipleScales !== 'boolean' ||
        !short(s.first, 14) || !short(s.second, 14) || typeof s.acceptedScale !== 'boolean' ||
        !Array.isArray(s.traces) || !s.traces.length || s.traces.length > 50 ||
        !s.traces.every(trace) || new Set(s.traces.map((t: Trace) => t.id)).size !== s.traces.length) return null;
      if (s.acceptedScale && (!calibration(s.marks, s.first, s.second) || (s.multipleScales && s.zone.length !== 2))) return null;
      if (s.multipleScales && s.zone.length === 2) {
        const [a, b] = s.zone as Point[];
        const within = (p: Point) => (p.x - a.x) * (p.x - b.x) <= 0 && (p.y - a.y) * (p.y - b.y) <= 0;
        if (!s.marks.every(within) || !s.traces.every((t: Trace) => t.points.every(within))) return null;
      }
    }
    return data as PlanArchive;
  } catch { return null; }
}

export function traceMetrics(trace: Trace, work: PlanWork) {
  const scale = work.acceptedScale && calibration(work.marks, work.first, work.second);
  const shape = scale && measure(trace.points, scale.scale, trace.kind !== 'line');
  if (!shape) return null;
  if (trace.kind === 'line') return { length: shape.length };
  if (trace.kind === 'slab') return {
    area: shape.area, ...(positive(trace.thickness) ? { volume: shape.area * positive(trace.thickness) / 100 } : {}),
  };
  const finish = finishesForTrace(trace, shape.length);
  return { area: shape.area, length: shape.length, ...finish };
}
function finishesForTrace(trace: Trace, length: number) {
  const f = finishes(length, trace.heightConfirmed ? trace.height : '', trace.openings, trace.openingsConfirmed);
  return f ? { baseboards: f.base, ...(trace.heightConfirmed && positive(trace.height) ? { walls: f.walls } : {}) } : {};
}

export function withSnapshot(history: PlanSnapshot[], work: PlanWork): PlanSnapshot[] {
  const last = history[history.length - 1];
  if (last) {
    const { savedAt: _, ...previous } = last;
    if (JSON.stringify(previous) === JSON.stringify(work)) return history;
  }
  if (history.length >= 50) throw new Error('Limite de 50 versions atteinte. Exportez une nouvelle série.');
  return [...history, { ...work, savedAt: new Date().toISOString() }];
}

export function comparePlans(a: PlanSnapshot, b: PlanSnapshot) {
  const keyed = (s: PlanSnapshot) => new Map(s.traces.map(t => [t.kind + ':' + t.id, { name: t.name, metrics: traceMetrics(t, s) }]));
  const left = keyed(a), right = keyed(b);
  return [...new Set([...left.keys(), ...right.keys()])].map(key => ({
    key, name: right.get(key)?.name ?? left.get(key)?.name ?? key,
    before: left.get(key)?.metrics ?? null, after: right.get(key)?.metrics ?? null,
  }));
}
