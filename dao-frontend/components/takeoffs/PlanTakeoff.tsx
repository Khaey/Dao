'use client';
import { useEffect, useState } from 'react';
import { Card } from '../ui';
import { fieldClass, secondaryAction } from '../../app/app/projects/_components/ProjectUi';
import { loadDossier, currentRevision, type DossierDocument } from '../documents/dossier-model';
import { UNIT_SYMBOLS, scopeKeyFrom } from '../../../dao-backend/src/btp-takeoff-ui/presentation';
import { calibration, measure, positive, finishes, type Opening, type Point } from './planGeometry';
import PlanViewer from './PlanViewer';

type Plan = { file: DossierDocument; version: number; revision: string; title: string };
type Props = {
  projectId: string;
  items: { id: string; label: string; unit: string; precision: number }[];
  save: (body: Record<string, unknown>) => Promise<boolean>;
  busy: boolean;
  error: string;
};
const action =
  'rounded-xl bg-[#F26B1D] px-4 py-3 font-bold text-white disabled:bg-stone-200 disabled:text-stone-500';
const fmt = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 4 });
export default function PlanTakeoff(props: Props) {
  const [plans, setPlans] = useState<Plan[]>(),
    [id, setId] = useState(''),
    [page, setPage] = useState(1),
    [pages, setPages] = useState(1),
    [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    loadDossier(props.projectId)
      .then((d) => {
        if (active)
          setPlans(
            d.families.flatMap((f) => {
              const r = currentRevision(f),
                file = r?.document;
              return file &&
                r.fileStatus === 'approved' &&
                ['application/pdf', 'image/jpeg', 'image/png'].includes(file.mimeType)
                ? [{ file, version: r.revisionNo, revision: r.id, title: f.title }]
                : [];
            }),
          );
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [props.projectId]);
  const plan = plans?.find((p) => p.revision === id);
  return (
    <fieldset disabled={props.busy} className="min-w-0 space-y-2 text-sm text-ink">
      <select
        aria-label="Plan du dossier"
        className={fieldClass}
        value={id}
        onChange={(e) => {
          setId(e.target.value);
          setPage(1);
          setPages(1);
        }}
      >
        <option value="">
          {error
            ? 'Dossier indisponible'
            : !plans
              ? 'Chargement…'
              : !plans.length
                ? 'Ajoutez un PDF, JPG ou PNG approuvé dans Documents'
                : 'Choisir un plan du dossier'}
        </option>
        {plans?.map((p) => (
          <option key={p.revision} value={p.revision}>
            {p.title} · V{p.version} · {p.file.originalName}
          </option>
        ))}
      </select>
      {plan && (
        <Workspace
          {...props}
          key={id + ':' + page}
          plan={plan}
          page={page}
          pages={pages}
          setPage={setPage}
          setPages={setPages}
        />
      )}
    </fieldset>
  );
}
function Workspace({
  plan,
  page,
  pages,
  setPage,
  setPages,
  items,
  save,
  error,
  busy,
}: Props & {
  plan: Plan;
  page: number;
  pages: number;
  setPage: (n: number) => void;
  setPages: (n: number) => void;
}) {
  const [step, go] = useState(0),
    [marks, setMarks] = useState<Point[]>([]),
    [points, setPoints] = useState<Point[]>([]);
  const [multi, setMulti] = useState(false),
    [zone, setZone] = useState<Point[]>([]);
  const [first, setFirst] = useState(''),
    [second, setSecond] = useState(''),
    [accepted, accept] = useState(false);
  const [mode, setMode] = useState('Pièce'),
    [name, setName] = useState('');
  const [height, setHeight] = useState(''),
    [thickness, setThickness] = useState('');
  const [openings, setOpenings] = useState<Opening[]>([]),
    [confirmed, confirm] = useState(false);
  const [selection, select] = useState<Record<string, string>>({}),
    [sent, setSent] = useState<string[]>([]),
    [sending, setSending] = useState(false);
  const scale = calibration(marks, first, second);
  const line = mode === 'Ligne',
    slab = mode === 'Dalle',
    room = !line && !slab;
  const shape = scale && measure(points, scale.scale, !line);
  const finish = shape && finishes(shape.length, height, openings, confirmed);
  const zoning = multi && zone.length < 2;
  const active = step ? points : zoning ? zone : marks;
  const update = step ? setPoints : zoning ? setZone : setMarks;
  const rows = shape
    ? [
        { key: 'sol', title: 'Sol', unit: 'm2', value: room ? shape.area : 0, formula: 'Contour intérieur' },
        { key: 'ligne', title: 'Ligne', unit: 'm', value: line ? shape.length : 0, formula: 'Somme des segments' },
        {
          key: 'plinthe',
          title: 'Plinthes',
          unit: 'm',
          value: room && finish ? finish.base : 0,
          formula: fmt(shape.length) + ' − ' + fmt(finish?.doors ?? 0) + ' m de portes',
        },
        {
          key: 'murs',
          title: 'Murs intérieurs à enduire ou peindre',
          unit: 'm2',
          value: room && finish ? finish.walls : 0,
          formula: fmt(shape.length) + ' × ' + height + ' − ' + fmt(finish?.deductions ?? 0) + ' m²',
        },
        {
          key: 'dalle',
          title: 'Dalle',
          unit: 'm3',
          value: slab ? (shape.area * positive(thickness)) / 100 : 0,
          formula: fmt(shape.area) + ' m² × ' + thickness + ' cm / 100',
        },
      ].filter((r) => r.value > 0 && Number.isFinite(r.value))
    : [];
  function field(label: string, value: string, set: (v: string) => void) {
    return (
      <label className="block">
        {label}
        <input
          className={fieldClass}
          inputMode="decimal"
          maxLength={14}
          value={value}
          onChange={(e) => {
            set(e.target.value);
            accept(false);
          }}
        />
      </label>
    );
  }
  function reset() {
    setPoints([]);
    setOpenings([]);
    confirm(false);
    setHeight('');
    setThickness('');
    select({});
    setSent([]);
    setName('');
  }
  function recalibrate() {
    reset();
    setZone([]);
    setMarks([]);
    setFirst('');
    setSecond('');
    accept(false);
    go(0);
  }
  const chosen = rows.filter((r) => selection[r.key] !== undefined && !sent.includes(r.key));
  const match = (r: (typeof rows)[number]) => items.find((i) => i.id === selection[r.key] && i.unit === r.unit);
  const valid =
    chosen.length > 0 &&
    chosen.every((r) => {
      const i = match(r);
      return i && r.value < 1e9 && Number(r.value.toFixed(i.precision)) > 0;
    });
  async function send() {
    if (!valid || !scale || sending) return;
    setSending(true);
    try {
      for (const r of chosen) {
        const item = match(r)!;
        const scope = 'plan-' + r.key + '-' + scopeKeyFrom(name).slice(0, 55);
        const reference =
          `Plan ${plan.file.id} · révision ${plan.revision} V${plan.version} · p. ${page} · ${first} m, contrôle ${second} m (écart ${fmt(scale.percent)} %) · ${r.formula} · ${plan.title}`.slice(
            0,
            300,
          );
        if (
          !(await save({
            action: 'enter_quantity',
            work_item_id: item.id,
            scope_key: scope,
            label: name.trim() + ' · ' + r.title,
            reference,
            quantity: { value: r.value.toFixed(6), unit: item.unit },
          }))
        )
          break;
        setSent((s) => [...s, r.key]);
      }
    } finally {
      setSending(false);
    }
  }
  return (
    <>
      <div className="flex items-center gap-1 overflow-x-auto whitespace-nowrap rounded-xl bg-white p-1 text-xs font-semibold sm:gap-3 sm:text-sm">
        {['Échelle', 'Tracé', 'Surfaces', 'Métrés'].map((t, i) => (
          <button
            key={t}
            className={step === i ? 'rounded-lg bg-[#F26B1D] p-2 text-white' : 'py-2'}
            disabled={i >= step || !!sent.length}
            onClick={() => {
              if (i === 0) recalibrate();
              else {
                go(i);
                select({});
              }
            }}
          >
            {t}
          </button>
        ))}
        <select
          className="ml-auto max-w-24"
          aria-label="Page"
          value={page}
          onChange={(e) => setPage(+e.target.value)}
        >
          {Array.from({ length: pages }, (_, i) => (
            <option value={i + 1} key={i}>
              P.{i + 1}/{pages}
            </option>
          ))}
        </select>
        {scale && <span title="Échelle en mètres par pixel">{fmt(scale.scale)} m/px</span>}
      </div>
      <div className="grid gap-2 lg:grid-cols-[minmax(0,1fr)_320px]">
        <PlanViewer
          file={plan.file}
          page={page}
          onPages={setPages}
          points={active}
          limit={step ? 500 : zoning ? 2 : 4}
          closed={!!step && !line}
          zone={multi ? zone : undefined}
          colors={!step}
          change={
            step > 1
              ? undefined
              : (p) => {
                  if (zoning && p.length === 2 && (Math.abs(p[0].x - p[1].x) < 2 || Math.abs(p[0].y - p[1].y) < 2))
                    return;
                  update(p);
                  accept(false);
                  confirm(false);
                }
          }
        />
        <Card className="min-w-0 space-y-3 p-3 [&_button]:min-h-10">
          {step === 0 && (
            <>
              <h3 className="font-bold">Indiquer l’échelle</h3>
              <label>
                <input
                  type="checkbox"
                  checked={multi}
                  onChange={() => {
                    setMulti(!multi);
                    recalibrate();
                  }}
                />{' '}
                Plusieurs échelles sur cette page
              </label>
              <p>
                {zoning
                  ? 'Zone à mesurer · Touchez deux angles opposés.'
                  : marks.length < 2
                    ? 'Touchez les deux extrémités de la première cote.'
                    : 'Contrôlez avec une deuxième cote distincte, si possible perpendiculaire.'}
              </p>
              {!zoning && (
                <>
                  {field('Première cote (m)', first, setFirst)}
                  {field('Deuxième cote (m)', second, setSecond)}
                </>
              )}
              {scale && (
                <p>
                  Mesure {fmt(scale.measured)} m · Écart {fmt(scale.gap)} m ({fmt(scale.percent)} %)
                </p>
              )}
              {scale && Math.abs(scale.percent) > 0.0001 && (
                <label className="block">
                  <input type="checkbox" checked={accepted} onChange={(e) => accept(e.target.checked)} /> J’ai
                  vérifié cet écart et je conserve la première cote.
                </label>
              )}
              <p className="text-xs">
                Une photo oblique déforme les mesures. Changer de page ou de plan efface le tracé en cours.
              </p>
              <button
                className={action}
                disabled={!scale || (!accepted && Math.abs(scale.percent) > 0.0001)}
                onClick={() => go(1)}
              >
                Valider l’échelle
              </button>
            </>
          )}
          {step === 1 && (
            <>
              <div className="flex gap-2">
                {['Pièce', 'Ligne', 'Dalle'].map((t) => (
                  <button
                    key={t}
                    className={'rounded-lg border px-3 ' + (mode === t ? 'border-[#F26B1D] font-bold' : '')}
                    onClick={() => {
                      if (mode !== t) {
                        reset();
                        setMode(t);
                      }
                    }}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <p>
                {slab
                  ? 'Tracez le contour extérieur de la dalle, indépendamment de la pièce.'
                  : line
                    ? 'Touchez les extrémités de la ligne.'
                    : 'Touchez chaque angle intérieur. Déplacez un point pour le corriger.'}
              </p>
              {points.length >= (line ? 2 : 3) && !shape && (
                <p role="alert">Tracé croisé ou dégénéré. Déplacez un point.</p>
              )}
            </>
          )}
          {!!step && shape && (
            <p className="font-bold">
              {!line && fmt(shape.area) + ' m² · '}
              {fmt(shape.length)} m
            </p>
          )}
          {step < 2 && (
            <div className="flex flex-wrap gap-3">
              <button
                disabled={!active.length}
                onClick={() => {
                  update(active.slice(0, -1));
                  accept(false);
                }}
              >
                Annuler
              </button>
              <button onClick={() => (step ? reset() : recalibrate())}>Effacer</button>
            </div>
          )}
          {(step === 1 || step === 2) && room && (
            <>
              <div className="flex gap-2">
                {['Porte', 'Fenêtre'].map((type) => (
                  <button
                    className={secondaryAction}
                    key={type}
                    onClick={() => {
                      setOpenings([...openings, { type, width: '', height: '' }]);
                      confirm(false);
                    }}
                  >
                    + {type}
                  </button>
                ))}
              </div>
              {openings.map((o, i) => (
                <div key={i}>
                  {o.type} {i + 1}{' '}
                  <button
                    onClick={() => {
                      setOpenings(openings.filter((_, j) => j !== i));
                      confirm(false);
                    }}
                  >
                    Retirer
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    {(['width', 'height'] as const).map((k) => (
                      <div key={k}>
                        {field(k === 'width' ? 'Largeur (m)' : 'Hauteur (m)', o[k], (v) => {
                          setOpenings(openings.map((a, j) => (j === i ? { ...a, [k]: v } : a)));
                          confirm(false);
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </>
          )}
          {step === 1 && (
            <button className={action} disabled={!shape} onClick={() => go(2)}>
              Voir les surfaces
            </button>
          )}
          {step === 2 && (
            <>
              <label className="block">
                Pièce ou repère
                <input
                  className={fieldClass}
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              {slab && field('Épaisseur de la dalle (cm)', thickness, setThickness)}
              {room && (
                <>
                  {field('Hauteur des murs (m), facultatif', height, setHeight)}
                  <label className="block">
                    <input type="checkbox" checked={confirmed} onChange={(e) => confirm(e.target.checked)} />{' '}
                    {openings.length ? 'Je confirme les ouvertures' : 'Je confirme l’absence d’ouvertures'}
                  </label>
                  {confirmed && !finish && <p role="alert">Vérifiez les dimensions des ouvertures.</p>}
                </>
              )}
              {rows.map((r) => (
                <p key={r.key}>
                  {r.title} · {fmt(r.value)} {UNIT_SYMBOLS[r.unit]}
                  <br />
                  <small>{r.formula}</small>
                </p>
              ))}
              <button
                className={action}
                disabled={
                  !name.trim() ||
                  !rows.length ||
                  (room &&
                    ((!!height && !positive(height)) || ((!!height || !!openings.length || confirmed) && !finish)))
                }
                onClick={() => go(3)}
              >
                Voir les quantités
              </button>
            </>
          )}
          {step === 3 && (
            <>
              <h3 className="font-bold">
                {name} · V{plan.version} · p. {page}
              </h3>
              {rows.map((r) => {
                const options = items.filter((i) => i.unit === r.unit),
                  item = match(r),
                  checked = r.key in selection;
                return (
                  <div key={r.key} className="border-b pb-2">
                    <label>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!options.length || sent.includes(r.key)}
                        onChange={(e) => {
                          const next = { ...selection };
                          if (e.target.checked) next[r.key] = '';
                          else delete next[r.key];
                          select(next);
                        }}
                      />{' '}
                      {r.title} · {item ? r.value.toFixed(item.precision).replace('.', ',') : fmt(r.value)}{' '}
                      {UNIT_SYMBOLS[r.unit]}
                    </label>
                    {!options.length ? (
                      <p>Aucun ouvrage compatible disponible.</p>
                    ) : (
                      checked && (
                        <select
                          className={fieldClass}
                          aria-label={'Ouvrage · ' + r.title}
                          disabled={sent.includes(r.key)}
                          value={selection[r.key]}
                          onChange={(e) => select({ ...selection, [r.key]: e.target.value })}
                        >
                          <option value="">Choisir un ouvrage</option>
                          {options.map((i) => (
                            <option key={i.id} value={i.id}>
                              {i.label} · {UNIT_SYMBOLS[i.unit]}
                            </option>
                          ))}
                        </select>
                      )
                    )}
                    {sent.includes(r.key) && <p role="status">Brouillon enregistré</p>}
                  </div>
                );
              })}
              {error && <p role="alert">{error}</p>}
              <button disabled={!valid || busy || sending} className={action} onClick={send}>
                Envoyer en brouillon
              </button>
              <button
                className="block"
                onClick={() => {
                  reset();
                  go(1);
                }}
              >
                Nouveau tracé
              </button>
            </>
          )}
        </Card>
      </div>
    </>
  );
}
