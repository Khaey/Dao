'use client';

import { useEffect, useMemo, useState, useRef } from 'react';
import { Card, DataTable, StatusBadge, ToolButton, type DataColumn } from '../ui';
import { StaffButton } from '../backoffice/PageChrome';
import { fieldClass, secondaryAction } from '../../app/app/projects/_components/ProjectUi';
import { loadDossier, type DossierDocument } from '../documents/dossier-model';
import { UNIT_SYMBOLS } from '../../../dao-backend/src/btp-takeoff-ui/presentation';
import { calibration, measure, positive, finishes, type Opening, type Point } from './planGeometry';
import { comparePlans, readPlanArchive, withSnapshot, type PlanArchive, type PlanSnapshot, type PlanWork, type ShapeKind, type Trace } from './plan-work';
import PlanViewer from './PlanViewer';
import { planPersistence, type SavedPlan } from './plan-persistence';
import { openingLabel, planDisplayName } from './plan-labels';

type Plan = { file: DossierDocument; familyId: string; version: number; revision: string; title: string; photo: boolean; current: boolean };
type QuantityRow = {
  key: string;
  title: string;
  unit: string;
  value: number | null;
  formula: string;
  unavailable?: string;
  displayOnly?: boolean;
  referenceTerms?: RegExp;
};
type Props = {
  projectId: string;
  lots: { id: string; label: string }[];
  items: { id: string; requestId: string; label: string; unit: string; precision: number }[];
  busy: boolean;
  error: string;
};
const emptyTrace = (id: string, kind: ShapeKind, name: string): Trace => ({ id, kind, name, points: [], height: '', heightConfirmed: false, thickness: '', openings: [], openingsConfirmed: false });
type GroupedRow = QuantityRow & { trace: Trace; quantityKey: string };

const fmt = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 4 });
const formatQuantity = (n: number, precision: number) => n.toFixed(precision).replace('.', ',');
const canonical = (value: unknown): string => JSON.stringify(value, (_key, v) =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v);
const sameWork = (a: PlanWork, b: PlanWork) => canonical(a) === canonical(b);

export default function PlanTakeoff(props: Props) {
  const [plans, setPlans] = useState<Plan[]>(),
    [id, setId] = useState(''),
    [page, setPage] = useState(1),
    [pages, setPages] = useState(1),
    [error, setError] = useState(false);
  const [history, setHistory] = useState<PlanSnapshot[]>([]);
  const [lot, setLot] = useState('');
  const [ready, setReady] = useState(false);
  const [central, setCentral] = useState<SavedPlan>();
  const [centralError, setCentralError] = useState('');
  const [centralLoading, setCentralLoading] = useState(false);
  const [rebaseApproved, setRebaseApproved] = useState(false);
  const [historyView, setHistoryView] = useState(false);
  const [reload, setReload] = useState(0);
  const [restore, setRestore] = useState<PlanSnapshot>();
  const [restoreKey, setRestoreKey] = useState(0);
  const pendingRestore = useRef<PlanSnapshot | undefined>(undefined);
  const [dirty, setDirty] = useState(false);
  const [archiveMessage, setArchiveMessage] = useState('');
  const [comparison, setComparison] = useState<[number, number]>([0, 0]);
  useEffect(() => {
    let active = true;
    loadDossier(props.projectId)
      .then((d) => {
        if (active)
          setPlans(
            d.families.flatMap((f) => f.revisions.flatMap(revision => {
              const file = revision.document;
              return file && revision.fileStatus === 'approved' && ['application/pdf', 'image/jpeg', 'image/png'].includes(file.mimeType)
                ? [{ file, familyId: f.id, version: revision.revisionNo, revision: revision.id, title: f.title, photo: f.category === 'photo' || file.mimeType === 'image/jpeg' || file.mimeType === 'image/png', current: revision.isCurrent }] : [];
            })),
          );
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [props.projectId]);
  const plan = plans?.find((candidate) => candidate.revision === id);
  const canLeave = () => !dirty || window.confirm('Des modifications ne sont pas enregistrées dans D.A.O. Quitter ce travail ?');
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  useEffect(() => {
    let active = true;
    setCentral(undefined); setRestore(undefined); setReady(false); setCentralLoading(false); setRebaseApproved(false);
    if (!plan || !lot) return () => { active = false; };
    setCentralLoading(true);
    planPersistence.list(props.projectId).then(list => {
      const found = list.find(s => s.requestId === lot && s.familyId === plan.familyId && s.page === page);
      return found ? planPersistence.read(found.id) : undefined;
    }).then(s => {
      if (!active) return;
      setCentral(s); setReady(true);
      if (pendingRestore.current?.revisionId === plan.revision && pendingRestore.current.page === page) {
        setRestore(pendingRestore.current); pendingRestore.current = undefined; setRestoreKey(k => k + 1);
      } else if (s && s.work.revisionId === plan.revision) {
        setRestore({ ...s.work, savedAt: s.createdAt }); setRestoreKey(k => k + 1);
      }
    }).catch(() => { if (active) setCentralError('Reprise impossible : vérifiez vos droits ou rechargez le travail.'); })
      .finally(() => { if (active) setCentralLoading(false); });
    return () => { active = false; };
  }, [props.projectId, plan, lot, page, reload]);
  function updateCentral(s: SavedPlan) {
    setCentral(s);
  }
  async function saveCentral(work: PlanWork) {
    if (!lot || !ready || centralLoading || centralError || historyView || (central && central.work.revisionId !== work.revisionId && !rebaseApproved)) return false;
    setCentralError('');
    try { updateCentral(await planPersistence.save(props.projectId, lot, central?.currentRevision ?? 0, work)); setDirty(false); return true; }
    catch (e) { setCentralError((e instanceof Error ? e.message : 'Sauvegarde impossible.') + ' Rechargez la version centrale avant de réessayer.'); return false; }
  }
  async function integrate(traceId: string, quantityKey: string, itemId: string) {
    if (!central) return false;
    setCentralError('');
    try {
      const link = central.links.filter(l => l.traceId === traceId && l.quantityKey === quantityKey).at(-1);
      updateCentral(await planPersistence.integrate(central.id, central.currentRevision, traceId, quantityKey, itemId, link?.takeoffRevision));
      return true;
    } catch (e) { setCentralError(e instanceof Error ? e.message : 'Intégration impossible.'); return false; }
  }
  async function openCentralRevision(revision: number) {
    if (!central || !canLeave()) return;
    try {
      const historical = await planPersistence.read(central.id, revision);
      const target = plans?.find(p => p.revision === historical.work.revisionId);
      if (!target) throw Error('Plan historique inaccessible.');
      const snapshot = { ...historical.work, savedAt: historical.createdAt };
      if (id !== target.revision || page !== historical.work.page) pendingRestore.current = snapshot;
      setHistoryView(revision !== central.currentRevision);
      setId(target.revision); setPage(historical.work.page); setRestore(snapshot); setRestoreKey(k => k + 1); setDirty(false);
    } catch (e) { setCentralError(e instanceof Error ? e.message : 'Version inaccessible.'); }
  }
  function openSnapshot(snapshot: PlanSnapshot) {
    if (!canLeave()) return;
    if (id !== snapshot.revisionId || page !== snapshot.page) pendingRestore.current = snapshot;
    setId(snapshot.revisionId); setPage(snapshot.page); setPages(1); setRestore(snapshot); setRestoreKey(k => k + 1);
    setDirty(true);
  }
  async function importArchive(file?: File) {
    if (!file) return;
    try {
      if (file.size > 2_000_000) throw Error();
      const archive = readPlanArchive(await file.text(), props.projectId);
      if (!archive || !archive.snapshots.every(s => plans?.some(p => p.file.id === s.documentId && p.revision === s.revisionId))) throw Error();
      setHistory(archive.snapshots); setComparison([0, archive.snapshots.length - 1]);
      openSnapshot(archive.snapshots[archive.snapshots.length - 1]);
      setArchiveMessage('Travail rouvert. Seuls les plans accessibles dans ce dossier sont utilisés.');
    } catch { setArchiveMessage('Fichier invalide, autre chantier ou plan inaccessible. Aucun travail importé.'); }
  }
  function saveArchive(work: PlanWork) {
    try {
      const next = withSnapshot(history, work);
      const archive: PlanArchive = { format: 'dao-plan-work-v1', projectId: props.projectId, snapshots: next };
      const contents = JSON.stringify(archive);
      if (new Blob([contents]).size > 2_000_000) throw Error('Fichier trop volumineux. Créez une nouvelle série de versions.');
      const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url; link.download = 'metre-plan-travail.json'; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setHistory(next); setComparison([Math.max(0, next.length - 2), next.length - 1]);
      setArchiveMessage('Fichier de travail exporté. Il contient les tracés et leur historique, pas le plan original. Partagez-le uniquement avec les personnes habilitées.');
    } catch (e) { setArchiveMessage(e instanceof Error ? e.message : 'Export impossible.'); }
  }
  const before = history[comparison[0]], after = history[comparison[1]];
  return (
    <div data-plan-workspace className="min-w-0 space-y-3 text-sm text-ink">
      <label className="sr-only" htmlFor="takeoff-plan">Plan du dossier</label>
      <select
        id="takeoff-plan"
        className={`${fieldClass} max-w-full sm:max-w-md`}
        disabled={props.busy}
        value={id}
        onChange={(event) => {
          if (!canLeave()) return;
          setDirty(false);
          setHistoryView(false);
          setId(event.target.value);
          setRestore(undefined);
          setPage(1);
          setPages(1);
        }}
      >
        <option value="">
          {error
            ? 'Dossier indisponible'
            : !plans
              ? 'Chargement des plans…'
              : !plans.length
                ? 'Ajoutez un PDF, JPG ou PNG approuvé dans Documents'
                : 'Choisir un plan du dossier'}
        </option>
        {plans?.map((candidate) => (
          <option key={candidate.revision} value={candidate.revision}>
            {planDisplayName(candidate.title)} · V{candidate.version}{candidate.current ? '' : ' (remplacée, à revérifier)'} · {planDisplayName(candidate.file.originalName)}
          </option>
        ))}
      </select>
      <label className="block text-xs font-semibold">Lot du métré
        <select className={`${fieldClass} max-w-full sm:max-w-md`} value={lot} disabled={props.busy} onChange={event => {
          if (canLeave()) { setDirty(false); setHistoryView(false); setLot(event.target.value); setRestore(undefined); }
        }}><option value="">Choisir un lot</option>{props.lots.map(l => <option key={l.id} value={l.id}>{l.label}</option>)}</select>
      </label>
      {centralError && <p role="alert" className="text-sm font-semibold text-red-700">{centralError} <button type="button" className={secondaryAction} onClick={() => {
        if (canLeave()) { setDirty(false); setCentralError(''); setReload(n => n + 1); }
      }}>Recharger la version centrale</button></p>}
      {centralLoading && <p role="status">Chargement du travail central…</p>}
      {central && <div className="space-y-1 rounded-field border border-deck-line p-2">
        <p role="status" className="text-xs font-semibold">Travail central v{central.currentRevision} · {central.work.revisionId === plan?.revision ? 'plan courant sélectionné' : 'autre révision du plan'}</p>
        {central.work.revisionId !== plan?.revision && <button type="button" className={secondaryAction} onClick={() => {
          if (!canLeave() || !plan) return;
          setRestore({ ...central.work, documentId: plan.file.id, revisionId: plan.revision, page,
            savedAt: central.createdAt, marks: [], zone: [], acceptedScale: false, traces: central.work.traces.map(t => ({ ...t, heightConfirmed: false, openingsConfirmed: false })) });
          setRebaseApproved(true); setRestoreKey(k => k + 1); setDirty(true);
        }}>Reporter les tracés sur ce plan et recalibrer</button>}
        {central.work.revisionId !== plan?.revision && !rebaseApproved && central.links.length === 0 && <button type="button" className={secondaryAction} onClick={() => {
          if (!plan || !canLeave()) return;
          // A fresh trace must not inherit the identity of a quantity linked
          // on the previous plan. Only an explicit report preserves identities.
          setRestore({ documentId: plan.file.id, revisionId: plan.revision, page, savedAt: central.createdAt,
            marks: [], zone: [], multipleScales: false, first: '', second: '', acceptedScale: false,
            traces: [emptyTrace(crypto.randomUUID(), 'piece', 'Pièce 1')] });
          setRebaseApproved(true); setRestoreKey(k => k + 1); setDirty(true);
        }}>Commencer une nouvelle version sans reporter les tracés</button>}
        {central.history.length > 1 && <label className="block text-xs">Versions centrales
          <select className={fieldClass} value="" onChange={e => void openCentralRevision(Number(e.target.value))}>
            <option value="">Rouvrir une version</option>{central.history.map(h => <option key={h.revision} value={h.revision}>v{h.revision} · {h.createdAt}</option>)}
          </select>
        </label>}
      </div>}
      {historyView && <p role="status" className="text-sm font-semibold">Version historique : consultation uniquement.{' '}
        <button type="button" className={secondaryAction} onClick={() => {
          if (!central) return;
          setHistoryView(false); setDirty(false); setId(central.work.revisionId); setPage(central.page); setReload(n => n + 1);
        }}>Revenir à la version centrale actuelle</button>
      </p>}
      <details className="rounded-field border border-deck-line bg-deck-card px-3 py-2">
        <summary className="cursor-pointer text-xs font-semibold text-ink">Rouvrir un fichier de travail du chantier</summary>
        <label className="mt-2 inline-flex min-h-10 cursor-pointer items-center rounded-field border border-deck-line px-3 text-xs font-semibold focus-within:outline focus-within:outline-2 focus-within:outline-teal">
          Choisir un fichier JSON
          <input type="file" aria-label="Rouvrir un fichier de travail du chantier" accept=".json,application/json" className="sr-only" disabled={!plans || !lot || props.busy}
            onChange={event => { void importArchive(event.target.files?.[0]); event.target.value = ''; }} />
        </label>
      </details>
      {archiveMessage && <p role="status" className="text-xs text-ink/70">{archiveMessage}</p>}
      {plan && !plan.current && <p role="note" className="rounded-field bg-deck-closed p-2 text-sm font-semibold">Plan remplacé : les mesures de cette version restent inchangées et sont à revérifier.</p>}
      {history.length > 1 && <details className="rounded-field border border-deck-line p-3">
        <summary className="cursor-pointer font-semibold">Historique et comparaison des tracés</summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {([0, 1] as const).map(slot => <label key={slot} className="text-xs font-semibold">{slot ? 'Version comparée' : 'Version de référence'}
            <select className={fieldClass} value={comparison[slot]} onChange={e => setComparison(c => slot ? [c[0], Number(e.target.value)] : [Number(e.target.value), c[1]])}>
              {history.map((s, i) => <option key={i} value={i}>Travail {i + 1} · plan {s.revisionId.slice(0, 8)} · p. {s.page}</option>)}
            </select>
          </label>)}
        </div>
        {before && after && <>
          {before.revisionId !== after.revisionId && <p role="note" className="my-2 font-semibold text-amber-800">Plans différents : mesures à revérifier, aucun recalcul automatique sur le nouveau plan.</p>}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs"><thead><tr><th>Tracé</th><th>Référence</th><th>Comparaison</th></tr></thead>
              <tbody>{comparePlans(before, after).map(row => <tr key={row.key} className="border-t border-deck-line">
                <th scope="row" className="py-2 pr-2">{row.name}</th>
                {[row.before, row.after].map((metrics, i) => <td key={i} className="py-2 pr-2">
                  {metrics ? Object.entries(metrics).map(([unit, value]) => `${({ area: 'sol / surface (m²)', length: 'longueur (m)', baseboards: 'plinthes (m)', walls: 'murs (m²)', volume: 'volume (m³)' } as Record<string, string>)[unit]} : ${fmt(value)}`).join(' · ') : 'Absent ou incomplet'}
                </td>)}
              </tr>)}</tbody>
            </table>
          </div>
          <button type="button" className={secondaryAction} onClick={() => openSnapshot(after)}>Rouvrir cette version</button>
        </>}
      </details>}
      {plan && lot && ready && !centralLoading && (historyView || !central || central.work.revisionId === plan.revision || rebaseApproved) && (
        <Workspace
          {...props}
          key={`${id}:${lot}:${page}:${restoreKey}`}
          plan={plan}
          page={page}
          pages={pages}
          setPage={n => { if (canLeave()) { setDirty(false); setHistoryView(false); setPage(n); } }}
          setPages={setPages}
          initial={restore?.revisionId === id && restore.page === page ? restore : undefined}
          onSave={saveArchive} central={central} lot={lot} saveCentral={saveCentral} integrate={integrate}
          onDirty={setDirty}
          historyView={historyView}
        />
      )}
    </div>
  );
}
function Workspace({
  plan,
  page,
  pages,
  setPage,
  setPages,
  items,
  error,
  busy,
  initial,
  onSave,
  central, lot, saveCentral, integrate, onDirty, historyView,
}: Props & {
  plan: Plan;
  page: number;
  pages: number;
  setPage: (n: number) => void;
  setPages: (n: number) => void;
  initial?: PlanSnapshot;
  onSave: (work: PlanWork) => void;
  central?: SavedPlan; lot: string; saveCentral: (work: PlanWork) => Promise<boolean>;
  integrate: (traceId: string, quantityKey: string, itemId: string) => Promise<boolean>;
  onDirty: (dirty: boolean) => void;
  historyView: boolean;
}) {
  const [step, setStep] = useState(initial?.acceptedScale ? 1 : 0);
  const [marks, setMarks] = useState<Point[]>(initial?.marks ?? []);
  const [zone, setZone] = useState<Point[]>(initial?.zone ?? []);
  const [multipleScales, setMultipleScales] = useState(initial?.multipleScales ?? false);
  const [first, setFirst] = useState(initial?.first ?? '');
  const [second, setSecond] = useState(initial?.second ?? '');
  const [acceptedScale, setAcceptedScale] = useState(initial?.acceptedScale ?? false);
  const [frameSize, setFrameSize] = useState<{ width: number; height: number }>();
  const [traces, setTraces] = useState<Trace[]>(initial?.traces ?? [emptyTrace('1', 'piece', 'Pièce 1')]);
  const [activeId, setActiveId] = useState(initial?.traces[0]?.id ?? '1');
  const trace = traces.find((candidate) => candidate.id === activeId) ?? traces[0];
  const { kind, points, name, height, thickness, openings, openingsConfirmed, heightConfirmed } = trace;
  function editTrace(changes: Partial<Trace>) {
    setTraces(previous => previous.map(current => current.id === trace.id ? { ...current, ...changes } : current));
  }
  const setName = (name: string) => editTrace({ name });
  const setHeight = (height: string) => editTrace({ height, heightConfirmed: false });
  const setThickness = (thickness: string) => editTrace({ thickness });
  const setOpenings = (openings: Opening[]) => editTrace({ openings, openingsConfirmed: false });
  const setOpeningsConfirmed = (openingsConfirmed: boolean) => editTrace({ openingsConfirmed });
  const setHeightConfirmed = (heightConfirmed: boolean) => editTrace({ heightConfirmed });
  function addTrace(kind: ShapeKind) {
    const id = crypto.randomUUID();
    const count = traces.filter(t => t.kind === kind).length + 1;
    setTraces(previous => [...previous, emptyTrace(id, kind, kind === 'piece' ? 'Pièce ' + count : kind === 'slab' ? 'Dalle ' + count : 'Ligne ' + count)]);
    setActiveId(id);
  }
  function selectKind(kind: ShapeKind) {
    const existing = traces.find(t => t.kind === kind);
    if (existing) setActiveId(existing.id);
    else addTrace(kind);
  }
  const [selection, setSelection] = useState<Record<string, string>>({});
  const [sent, setSent] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [saving, setSaving] = useState(false);
  const work: PlanWork = useMemo(() => ({ documentId: plan.file.id, revisionId: plan.revision, page, marks, zone,
    multipleScales, first, second, acceptedScale, traces }),
  [plan.file.id, plan.revision, page, marks, zone, multipleScales, first, second, acceptedScale, traces]);
  const baseline = useRef(initial && central ? canonical(central.work) : initial ? '' : canonical(work));
  const workKey = canonical(work);
  useEffect(() => { onDirty(!historyView && workKey !== baseline.current); }, [workKey, onDirty, historyView]);
  const saved = Boolean(!historyView && central && central.revision === central.currentRevision && sameWork(central.work, work));
  async function persist() {
    setSaving(true);
    try { if (await saveCentral(work)) { baseline.current = workKey; onDirty(false); setSent([]); } }
    finally { setSaving(false); }
  }

  const scale = useMemo(() => calibration(marks, first, second), [marks, first, second]);
  const allPoints = [...marks, ...zone, ...traces.flatMap(t => t.points)];
  const withinFrame = Boolean(frameSize && allPoints.every(p => p.x >= 0 && p.y >= 0 && p.x <= frameSize.width && p.y <= frameSize.height));
  const scaleWithinFrame = Boolean(frameSize && [...marks, ...zone].every(p => p.x >= 0 && p.y >= 0 && p.x <= frameSize.width && p.y <= frameSize.height));
  const line = kind === 'line';
  const slab = kind === 'slab';
  const room = kind === 'piece';
  const shape = scale && measure(points, scale.scale, !line);
  const zoning = multipleScales && zone.length < 2;
  const activePoints = step === 0 ? (zoning ? zone : marks) : points;
  const updatePoints = step === 0
    ? (zoning ? setZone : setMarks)
    : (next: Point[]) => editTrace({ points: next });
  const photo = plan.photo;

  const rows = useMemo<GroupedRow[]>(() => traces.flatMap(trace => {
    const { kind, points, thickness, height, heightConfirmed, openingsConfirmed, openings } = trace;
    const line = kind === 'line', slab = kind === 'slab';
    const shape = scale && measure(points, scale.scale, !line);
    if (!shape) return [];
    function group(rows: QuantityRow[]): GroupedRow[] {
      return rows.map(row => ({ ...row, key: trace.id + ':' + row.key, quantityKey: row.key, trace }));
    }
    if (line)
      return group([{ key: 'line', title: 'Ligne · longueur de maçonnerie', unit: 'm', value: shape.length, formula: 'Longueur de la ligne tracée', referenceTerms: /maçon|mur porteur|mur de|brique|bloc béton/i }]);
    if (slab) {
      const volume = positive(thickness) ? (shape.area * positive(thickness)) / 100 : null;
      return group([
        { key: 'slab-area', title: 'Surface du contour extérieur', unit: 'm2', value: shape.area, formula: 'Contour extérieur séparé · murs compris', displayOnly: true },
        { key: 'slab-volume', title: 'Dalle · volume', unit: 'm3', value: volume, formula: `${fmt(shape.area)} m² × ${thickness || 'épaisseur à indiquer'} cm / 100`, unavailable: positive(thickness) ? undefined : 'Indiquer l’épaisseur', referenceTerms: /dalle|plancher|béton|ossature/i },
      ]);
    }
    const wallsReady = positive(height) > 0 && heightConfirmed && openingsConfirmed;
    const openingsReady = openingsConfirmed && openings.every((opening) => positive(opening.width) > 0 && positive(opening.height) > 0);
    const invalidOpeningHeight = openings.some((opening) => positive(height) > 0 && positive(opening.height) > positive(height));
    const completedFinish = openingsReady && wallsReady ? finishes(shape.length, height, openings, true) : null;
    const plinthsReady = openingsReady ? finishes(shape.length, '', openings, true) : null;
    return group([
      { key: 'floor', title: 'Sol', unit: 'm2', value: shape.area, formula: 'Surface du contour intérieur', referenceTerms: /sol|carrelage|faïence|revêtement/i },
      { key: 'walls', title: 'Murs intérieurs à enduire ou peindre', unit: 'm2', value: completedFinish?.walls ?? null, formula: `${fmt(shape.length)} m × ${height || 'hauteur à indiquer'} m − ouvertures`, unavailable: !positive(height) || !heightConfirmed ? 'Indiquer la hauteur' : !openingsConfirmed ? 'Confirmer portes et fenêtres' : !openingsReady || invalidOpeningHeight ? 'Vérifier les ouvertures' : undefined, referenceTerms: /enduit|peinture|plâtre|revêtement.*mur|mur.*(enduit|peint|plâtre)/i },
      { key: 'baseboards', title: 'Plinthes', unit: 'm', value: plinthsReady?.base ?? null, formula: `${fmt(shape.length)} m − largeur des portes`, unavailable: !openingsConfirmed ? 'Confirmer portes et fenêtres' : !openingsReady ? 'Vérifier les ouvertures' : undefined, referenceTerms: /plinthe/i },
    ]);
  }), [traces, scale]);

  const eligible = (row: QuantityRow) => row.value !== null && Number.isFinite(row.value) && row.value > 0 && !row.unavailable;
  const optionsFor = (row: QuantityRow) => items.filter((item) => item.requestId === lot && item.unit === row.unit && (!row.referenceTerms || row.referenceTerms.test(item.label)));
  const isUsed = (row: GroupedRow, itemId: string) => Boolean(central?.links.some(
    l => l.traceId === row.trace.id && l.quantityKey === row.quantityKey && (l.planRevision === central.currentRevision || l.workItemId !== itemId),
  ));
  const selectedRows = rows.filter((row) => row.key in selection && !sent.includes(row.key));
  const matched = (row: GroupedRow) => items.find(
    (item) => item.id === selection[row.key] && item.unit === row.unit && optionsFor(row).some((option) => option.id === item.id),
  );
  const valid = !historyView && saved && withinFrame && step === 2 && acceptedScale && Boolean(scale) && selectedRows.length > 0 && selectedRows.every((row) => {
    const item = matched(row);
    return Boolean(row.trace.name.trim() && item && eligible(row) && !isUsed(row, item.id) && row.value !== null && row.value < 1e9 && Number(row.value.toFixed(item.precision)) > 0);
  });

  function field(label: string, value: string, set: (value: string) => void, onEdit?: () => void) {
    return (
      <label className="grid grid-cols-[minmax(0,1fr)_6.5rem] items-center gap-2 text-sm font-semibold text-ink">
        <span>{label}</span>
        <input
          className={`${fieldClass} min-w-0 text-right`}
          inputMode="decimal"
          maxLength={14}
          value={value}
          onChange={(event) => {
            set(event.target.value);
            onEdit?.();
          }}
        />
      </label>
    );
  }

  async function send() {
    if (!valid || !scale || sending) return;
    setSending(true);
    try {
      for (const row of selectedRows) {
        const item = matched(row);
        if (!item || row.value === null || isUsed(row, item.id)) continue;
        if (!await integrate(row.trace.id, row.quantityKey, item.id)) break;
        setSent((previous) => [...previous, row.key]);
      }
    } finally {
      setSending(false);
    }
  }

  function choice(row: GroupedRow) {
        const options = optionsFor(row);
        const checked = row.key in selection;
        const chosen = matched(row);
        const alreadyAdded = chosen ? isUsed(row, chosen.id) : false;
        if (row.displayOnly) return <StatusBadge vivid tone="neutral">Surface calculée</StatusBadge>;
        if (!eligible(row) && !checked) return <button type="button" className={secondaryAction} onClick={() => { setActiveId(row.trace.id); setStep(1); setSelection({}); }}>{row.unavailable ?? 'Quantité à vérifier'}</button>;
        if (!options.length && !checked) return row.quantityKey === 'baseboards' ? null : <span className="text-xs text-ink/60">Ouvrage à ajouter dans Travaux</span>;
        return (
          <div className="min-w-0 space-y-1">
            {checked && options.length > 1 && (
              <select
                className={fieldClass}
                aria-label={`Ouvrage du référentiel · ${row.trace.name} · ${row.title}`}
                disabled={sent.includes(row.key)}
                value={selection[row.key]}
                onChange={(event) => setSelection({ ...selection, [row.key]: event.target.value })}
              >
                <option value="">Choisir un ouvrage</option>
                {options.map((item) => {
                  const used = isUsed(row, item.id);
                  return <option key={item.id} value={item.id} disabled={used}>{item.label} · {UNIT_SYMBOLS[item.unit]}{used ? ' · déjà présent' : ''}</option>;
                })}
              </select>
            )}
            {alreadyAdded && <p className="text-xs font-semibold text-ink/65">Déjà présent dans les métrés</p>}
            {sent.includes(row.key) && <StatusBadge vivid tone="success">Brouillon enregistré</StatusBadge>}
          </div>
        );
  }

  function selectable(row: GroupedRow) {
    return !row.displayOnly && ((eligible(row) && optionsFor(row).length > 0) || row.key in selection);
  }
  function selectQuantity(row: GroupedRow, checked: boolean) {
    const next = { ...selection };
    const available = optionsFor(row).filter(item => !isUsed(row, item.id));
    if (checked) next[row.key] = available.length === 1 ? available[0].id : '';
    else delete next[row.key];
    setSelection(next);
  }
  const columns: DataColumn<GroupedRow>[] = [
    {
      id: 'work',
      header: 'Ouvrage et calcul',
      cell: row => (
        <div className="min-w-0 space-y-1">
          <div className="min-w-0">
            {selectable(row) ? <label className="flex min-h-8 items-start gap-2 font-semibold text-ink">
              <input type="checkbox" className="mt-1 shrink-0 accent-vif"
                aria-label={`Conserver · ${row.trace.name} · ${row.title}`}
                checked={row.key in selection} disabled={sent.includes(row.key)}
                onChange={event => selectQuantity(row, event.target.checked)} />
              <span>{row.title}</span>
            </label> : <p className="font-semibold text-ink">{row.title}</p>}
            {optionsFor(row).length === 1 && !row.displayOnly && <p className="hidden text-xs text-ink/65 sm:block">{optionsFor(row)[0].label.split(' · ').slice(1).join(' · ') || optionsFor(row)[0].label}</p>}
            <p className="text-xs leading-relaxed text-ink/65">{row.formula}</p>
            {row.quantityKey === 'baseboards' && optionsFor(row).length === 0 && <StatusBadge vivid tone="neutral">Hors référentiel</StatusBadge>}
          </div>
          {choice(row)}
        </div>
      ),
    },
    {
      id: 'quantity',
      header: 'Quantité',
      align: 'right',
      cell: (row) => {
        const item = matched(row);
        return <span className="whitespace-nowrap font-bold tabular-nums">{row.value === null ? 'À préciser' : `${formatQuantity(row.value, item?.precision ?? 2)} ${UNIT_SYMBOLS[row.unit]}`}</span>;
      },
    },
  ];

  const measureDetails = <>
              {room && (
                <>
                  {field('Hauteur des murs (m)', height, setHeight, () => setHeightConfirmed(false))}
                  {!!height && positive(height) > 0 && (
                    <label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" checked={heightConfirmed} onChange={(event) => setHeightConfirmed(event.target.checked)} /><span>Je confirme cette hauteur.</span></label>
                  )}
                  <fieldset id="plan-openings" className="space-y-2 border-t border-deck-line pt-3">
                    <legend className="text-sm font-bold">Portes et fenêtres</legend>
                    <div className="flex flex-wrap gap-2">
                      {(['Porte', 'Fenêtre'] as const).map((type) => <ToolButton key={type} onClick={() => { setOpenings([...openings, { type, width: '', height: '' }]); setOpeningsConfirmed(false); }}>+ {type}</ToolButton>)}
                    </div>
                    {openings.map((opening, index) => openingsConfirmed && positive(opening.width) > 0 && positive(opening.height) > 0 ? (
                      <div key={index} className="flex flex-wrap items-center justify-between gap-2 border-b border-deck-line py-2 text-xs">
                        <span className="font-semibold">{openingLabel(openings, index)}</span>
                        <span className="tabular-nums">{formatQuantity(positive(opening.width), 2)} × {formatQuantity(positive(opening.height), 2)} m</span>
                        <button type="button" className="font-semibold text-vif underline" onClick={() => setOpeningsConfirmed(false)}>Modifier</button>
                      </div>
                    ) : (
                      <div key={`${opening.type}-${index}`} className="rounded-field border border-deck-line p-3">
                        <div className="mb-2 flex items-center justify-between gap-2"><p className="font-semibold">{openingLabel(openings, index)}</p><button type="button" className="text-xs font-semibold text-vif underline" onClick={() => { setOpenings(openings.filter((_, position) => position !== index)); setOpeningsConfirmed(false); }}>Retirer</button></div>
                        <div className="grid grid-cols-2 gap-2">
                          {(['width', 'height'] as const).map((key) => <label key={key} className="text-xs font-semibold">{key === 'width' ? 'Largeur' : 'Hauteur'} (m)<input className={`${fieldClass} mt-1`} inputMode="decimal" value={opening[key]} onChange={(event) => { setOpenings(openings.map((candidate, position) => position === index ? { ...candidate, [key]: event.target.value } : candidate)); setOpeningsConfirmed(false); }} /></label>)}
                        </div>
                      </div>
                    ))}
                    <label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" checked={openingsConfirmed} onChange={(event) => setOpeningsConfirmed(event.target.checked)} /><span>{openings.length ? 'Je confirme les portes et fenêtres saisies.' : 'Je confirme qu’il n’y a pas de porte ni de fenêtre à déduire.'}</span></label>
                    {openingsConfirmed && openings.some((opening) => !positive(opening.width) || !positive(opening.height)) && <p role="alert" className="text-xs font-semibold text-red-700">Saisissez la largeur et la hauteur de chaque ouverture.</p>}
                  </fieldset>
                </>
              )}
              {slab && field('Épaisseur de la dalle (cm)', thickness, setThickness)}
  </>;

  return (
    <fieldset disabled={busy || sending || saving || historyView} className="min-w-0 space-y-3 border-0 p-0">
      <nav aria-label="Étapes du métré sur plan" className="flex min-h-11 items-center gap-0.5 whitespace-nowrap rounded-field border border-deck-line bg-deck-card px-1 py-1 sm:gap-2">
        {['Échelle', 'Tracé', 'Quantités'].map((label, index) => (
          <button
            key={label}
            type="button"
            aria-current={step === index ? 'step' : undefined}
            className={step === index ? 'min-h-9 shrink-0 rounded-chip bg-vif px-1.5 text-[11px] font-bold text-white min-[701px]:px-3 min-[701px]:text-sm' : 'min-h-9 shrink-0 rounded-chip px-1.5 text-[11px] font-semibold text-ink hover:bg-deck-closed min-[701px]:px-3 min-[701px]:text-sm'}
            disabled={index > step || (step === 2 && sent.length > 0)}
            onClick={() => {
              if (index === 0) { setStep(0); setSelection({}); }
              else if (index < step) setStep(index);
            }}
          >
            <span className="min-[701px]:hidden">{label}</span><span className="hidden min-[701px]:inline">{index + 1}. {label}</span>
          </button>
        ))}
        <span className="ml-auto flex shrink-0 items-center gap-1 pl-1 min-[701px]:gap-2 min-[701px]:pl-2">
          <span className="shrink-0 whitespace-nowrap" aria-live="polite">{scale && acceptedScale && step > 0 ? <StatusBadge vivid tone="success">Échelle OK</StatusBadge> : <StatusBadge vivid tone="waiting">{scale ? 'À confirmer' : 'À calibrer'}</StatusBadge>}</span>
          <label className="sr-only" htmlFor="takeoff-page">Page du plan</label>
          <span aria-hidden="true" className="hidden text-xs font-semibold min-[701px]:inline">Page</span>
          <select id="takeoff-page" className="min-h-9 w-[3.5rem] shrink-0 rounded-chip border border-deck-line bg-deck-card px-1 text-xs font-semibold min-[701px]:w-auto min-[701px]:max-w-24 min-[701px]:px-2" value={page} onChange={(event) => setPage(Number(event.target.value))}>
            {Array.from({ length: pages }, (_, index) => <option value={index + 1} key={index}>{index + 1}/{pages}</option>)}
          </select>
        </span>
      </nav>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={secondaryAction} disabled={historyView || saved || saving} onClick={() => void persist()}>
          {saving ? 'Sauvegarde…' : 'Enregistrer le travail dans D.A.O.'}
        </button>
        <span role="status" className="text-xs text-ink/70">{saved ? `Version centrale v${central?.currentRevision} enregistrée` : 'Travail non enregistré dans D.A.O.'}</span>
      </div>

      {step !== 2 && <button type="button" className={`${secondaryAction} lg:hidden print:hidden`} onClick={() => window.dispatchEvent(new Event('dao:open-assistant'))}>Aide D.A.O.</button>}
      <div className={`grid min-w-0 gap-3 ${step === 2 ? 'lg:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]' : 'lg:grid-cols-[minmax(0,1fr)_18rem] xl:grid-cols-[minmax(0,2.4fr)_minmax(18rem,1fr)]'}`}>
        <section id="plan-mesures" aria-label="Plan à mesurer" className="min-w-0 scroll-mt-24 lg:sticky lg:top-24 lg:self-start">
          <PlanViewer
            file={plan.file}
            page={page}
            onPages={setPages}
            onFrame={setFrameSize}
            points={activePoints}
            limit={step === 0 ? (zoning ? 2 : 4) : line ? 500 : 80}
            closed={step > 0 && !line}
            zone={multipleScales ? zone : undefined}
            colors={step === 0 && !zoning}
            compact={step === 2}
            printSheet={step === 2 && scale ? {
              title: `Plan annoté · ${planDisplayName(plan.title)} · V${plan.version} · page ${page}`,
              scale: `Échelle A–B : ${first} m · contrôle C–D : ${second} m · écart : ${fmt(scale.percent)} %`,
              traces: traces.filter(t => t.points.length > 1).map(t => ({
                id: t.id, name: t.name, points: t.points, closed: t.kind !== 'line',
                assumptions: t.kind === 'slab' ? `Dalle : épaisseur ${t.thickness || 'non indiquée'} cm, contour extérieur.`
                  : t.kind === 'line' ? 'Longueur de la ligne tracée.'
                  : `Pièce : hauteur ${t.height || 'non indiquée'} m · ${t.openingsConfirmed
                    ? t.openings.map(o => `${o.type} ${o.width} × ${o.height} m`).join(', ') || 'aucune ouverture à déduire'
                    : 'ouvertures à confirmer'}.`,
              })),
              quantities: rows.map(r => ({
                trace: r.trace.id, title: r.title,
                value: r.value === null ? 'À préciser' : `${formatQuantity(r.value, matched(r)?.precision ?? 2)} ${UNIT_SYMBOLS[r.unit]}`,
                formula: r.formula, selected: r.key in selection,
              })),
            } : undefined}
            otherTraces={step > 0 ? traces.filter(t => t.id !== trace.id && t.points.length > 1).map(t => ({ points: t.points, closed: t.kind !== 'line' })) : undefined}
            onUndo={step < 2 ? () => { updatePoints(activePoints.slice(0, -1)); if (step === 0) setAcceptedScale(false); else { setSelection({}); } } : undefined}
            onDelete={step < 2 ? () => {
              if (step === 0) { setMarks([]); setZone([]); setAcceptedScale(false); }
              else {
                const remaining = traces.filter(t => t.id !== trace.id);
                if (remaining.length) { setTraces(remaining); setActiveId(remaining[0].id); }
                else { const id = crypto.randomUUID(); setTraces([emptyTrace(id, trace.kind, trace.name)]); setActiveId(id); }
                setSelection({}); setSent([]);
              }
            } : undefined}
            onContour={step === 1 ? () => { if (line) selectKind('piece'); } : undefined}
            onLine={step === 1 ? () => { if (!line) selectKind('line'); } : undefined}
            onOpening={step === 1 && room ? () => document.getElementById('plan-openings')?.scrollIntoView({ block: 'center' }) : undefined}
            change={step > 1 ? undefined : (next) => {
              if (zoning && next.length === 2 && (Math.abs(next[0].x - next[1].x) < 2 || Math.abs(next[0].y - next[1].y) < 2)) return;
              updatePoints(next);
              if (step > 0) {
                setSelection({});
                setSent([]);
              } else {
                setAcceptedScale(false);
              }
              setOpeningsConfirmed(false);
              setHeightConfirmed(false);
            }}
          />
        </section>

        <Card className="flex min-w-0 flex-col gap-3 p-3 lg:p-4">
          {step === 0 && (
            <>
              <div>
                <h2 className="text-base font-bold">Indiquer l’échelle</h2>
                <p className="mt-1 text-sm text-ink/65">Placez A et B sur une longueur cotée. Contrôlez avec une deuxième longueur, C et D.</p>
              </div>
              {multipleScales && <p className="text-xs text-ink/65">Délimitez d’abord la zone de cette échelle avec deux angles opposés.</p>}
              {!zoning && (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
                  {field('Longueur A–B (m)', first, setFirst, () => setAcceptedScale(false))}
                  {field('Contrôle C–D (m)', second, setSecond, () => setAcceptedScale(false))}
                </div>
              )}
              {scale && (
                <div className="rounded-field bg-deck-card border border-deck-line p-3" aria-live="polite">
                  <p className="font-semibold">Contrôle C–D avec l’échelle A–B : {fmt(scale.measured)} m</p>
                  <p className="mt-1 text-sm">Écart avec C–D : {fmt(Math.abs(scale.gap))} m ({fmt(Math.abs(scale.percent))} %)</p>
                </div>
              )}
              {scale && Math.abs(scale.percent) > 0.0001 && (
                <label className="flex items-start gap-2 text-sm">
                  <input className="mt-1" type="checkbox" checked={acceptedScale} onChange={(event) => setAcceptedScale(event.target.checked)} />
                  <span>J’ai vérifié l’écart et je conserve la cote A–B.</span>
                </label>
              )}
              <label className="flex min-h-10 items-center gap-2 text-sm font-semibold">
                <input type="checkbox" checked={multipleScales} onChange={(event) => { setMultipleScales(event.target.checked); setZone([]); setMarks([]); setAcceptedScale(false); }} />
                Plusieurs échelles sur cette page
              </label>
              {photo && <p className="rounded-field bg-deck-closed p-3 text-xs leading-relaxed">Une photo oblique peut déformer les mesures. Vérifiez les deux cotes sur le plan.</p>}
              <StaffButton className="mt-auto w-full" disabled={!scaleWithinFrame || !scale || (!acceptedScale && Math.abs(scale.percent) > 0.0001) || (multipleScales && zone.length !== 2)} onClick={() => { setAcceptedScale(true); setStep(1); }}>Confirmer l’échelle</StaffButton>
            </>
          )}

          {step === 1 && (
            <>
              <div>
                <h2 className="text-base font-bold">Tracer une mesure</h2>
                <p className="mt-1 text-sm text-ink/65">Touchez chaque angle, puis déplacez un point pour le corriger.</p>
              </div>
              <div className="flex flex-wrap gap-1" role="group" aria-label="Type de tracé">
                {([['piece', 'Pièce'], ['line', 'Ligne'], ['slab', 'Dalle']] as const).map(([value, label]) => (
                  <button key={value} type="button" aria-pressed={kind === value} className={kind === value ? 'min-h-10 rounded-chip bg-deck-card px-2 text-sm font-bold text-vif shadow-sm' : 'min-h-10 rounded-chip px-2 text-sm font-semibold text-ink'} onClick={() => selectKind(value)}>{label}</button>
                ))}
              </div>
              <div role="group" aria-label="Contours tracés" className="flex flex-wrap gap-2">
                {traces.map(t => <button key={t.id} type="button" aria-pressed={t.id === trace.id} className={t.id === trace.id ? 'rounded-chip border border-vif bg-deck-open px-2 py-1 text-sm font-semibold' : 'rounded-chip border border-deck-line px-2 py-1 text-sm'} onClick={() => setActiveId(t.id)}>{t.name || 'Pièce sans nom'}</button>)}
                <button type="button" className={secondaryAction} onClick={() => addTrace('piece')}>+ Contour</button>
              </div>
              <label className="block text-sm font-semibold">Pièce ou repère<input className={fieldClass} maxLength={80} value={name} onChange={event => setName(event.target.value)} /></label>
              <p className="text-sm">
                {slab ? 'Contour extérieur de dalle, séparé du contour intérieur de la pièce et facultatif. Les murs sont compris.' : line ? 'Tracez une ligne distincte, par exemple pour une maçonnerie mesurée en longueur.' : 'Contour intérieur de la pièce.'}
              </p>
              {!!shape && <dl className="grid grid-cols-2 gap-2">{!line && <div className="rounded-field border border-deck-line p-2"><dt className="text-xs text-ink/65">{slab ? 'Surface' : 'Sol'}</dt><dd className="text-lg font-bold tabular-nums">{formatQuantity(shape.area, 2)} m²</dd></div>}<div className="rounded-field border border-deck-line p-2"><dt className="text-xs text-ink/65">{line ? 'Longueur' : slab ? 'Tour extérieur' : 'Tour de la pièce'}</dt><dd className="text-lg font-bold tabular-nums">{formatQuantity(shape.length, 2)} m</dd></div></dl>}
              {points.length >= (line ? 2 : 3) && !shape && <p role="alert" className="text-sm font-semibold text-red-700">Tracé croisé ou dégénéré. Déplacez un angle.</p>}
              {measureDetails}
              {!withinFrame && frameSize && <p role="alert">Un tracé dépasse le plan. Vérifiez le fichier de travail avant de poursuivre.</p>}
              <StaffButton className="mt-auto w-full" disabled={!withinFrame || !rows.length || !acceptedScale} onClick={() => setStep(2)}>Voir les quantités</StaffButton>
            </>
          )}

          {step === 2 && (
            <>
              <div>
                <h2 className="text-base font-bold">Quantités à ajouter</h2>
                <p className="mt-1 text-sm text-ink/65">{selectedRows.length || sent.length ? 'Vérifiez les ouvrages et quantités retenus.' : 'Aucune ligne n’est sélectionnée.'}</p>
                {!saved && <p className="mt-1 text-xs font-semibold">Enregistrez d’abord la version centrale avant d’ajouter des quantités.</p>}
                {rows.some(row => eligible(row) && !row.displayOnly && row.quantityKey !== 'baseboards' && !optionsFor(row).length) && <p className="mt-1 text-xs text-ink/65">Ajoutez les ouvrages manquants dans Travaux pour pouvoir les retenir.</p>}
              </div>
              {rows.length > 0 && <DataTable deck compactDeck collapsible label="Quantités calculées sur le plan" rows={rows} rowKey={(row) => row.key} columns={columns} groupBy={row => ({
                key: row.trace.id,
                label: row.trace.name || 'Pièce sans nom',
                action: <button type="button" className={secondaryAction} aria-label={'Modifier les mesures : ' + (row.trace.name || 'Pièce sans nom')} onClick={() => { setActiveId(row.trace.id); setStep(1); setSelection({}); }}>Modifier</button>,
              })} groupNoun={['quantité', 'quantités']} className="bg-deck-card" empty="Aucune quantité calculable." />}
              {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
              <p className="text-xs text-ink/65" role="status">{selectedRows.length ? selectedRows.length + ' quantité(s) cochée(s), en brouillon : rien n’est validé.' : 'Aucune quantité cochée.'}</p>
              <StaffButton className="w-full" disabled={!valid || busy || sending} onClick={() => void send()}>{sending || busy ? 'Enregistrement…' : 'Ajouter au brouillon du métré'}</StaffButton>
              {sent.length > 0 && <StatusBadge vivid tone="success">{sent.length} quantité{sent.length > 1 ? 's' : ''} enregistrée{sent.length > 1 ? 's' : ''}</StatusBadge>}
              <div className="space-y-1 border-t border-deck-line pt-2">
                <button type="button" className={secondaryAction} onClick={() => onSave({
                  documentId: plan.file.id, revisionId: plan.revision, page, marks, zone, multipleScales,
                  first, second, acceptedScale, traces,
                })}>Enregistrer / partager le fichier de travail</button>
                <button type="button" className={secondaryAction} onClick={() => window.print()}>
                  Imprimer ou enregistrer le plan annoté en PDF
                </button>
                <p className="text-xs text-ink/65">Export local facultatif, distinct de la sauvegarde centrale. Le plan reste privé dans le dossier.</p>
              </div>
              <button type="button" className={secondaryAction} onClick={() => { addTrace('piece'); setStep(1); }}>Nouveau tracé</button>
            </>
          )}
        </Card>
      </div>
    </fieldset>
  );
}
