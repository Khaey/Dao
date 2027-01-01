'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Move, MousePointer2, SquareDashed, Slash, DoorOpen, Undo2, RotateCcw, RotateCw, ZoomIn, ZoomOut } from 'lucide-react';
import { ToolButton } from '../ui';
import { signedDocumentUrl, type DossierDocument } from '../documents/dossier-model';
import { distance, type Point } from './planGeometry';
import { PDF_THEME, type PdfRgb } from '../../../dao-backend/src/services/pdfTheme';

const pdfColor = (rgb: PdfRgb) => `rgb(${rgb.map(c => Math.round(c * 255)).join(',')})`;

type Frame = { url: string; width: number; height: number; pages: number };
type PrintSheet = {
  title: string;
  scale: string;
  traces: { id: string; name: string; points: Point[]; closed: boolean; assumptions: string }[];
  quantities: { trace: string; title: string; value: string; formula: string; selected: boolean }[];
};
async function raster(file: DossierDocument, page: number, signal: AbortSignal): Promise<Frame> {
  const response = await fetch(await signedDocumentUrl(file.id), { signal });
  if (!response.ok) throw Error();
  const canvas = document.createElement('canvas'),
    ctx = canvas.getContext('2d')!;
  let pages = 1;
  if (file.mimeType === 'application/pdf') {
    const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs');
    pdf.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).toString();
    const task = pdf.getDocument({ data: await response.arrayBuffer(), isEvalSupported: false });
    const cancel = () => {
      void task.destroy();
    };
    signal.addEventListener('abort', cancel);
    try {
      const doc = await task.promise;
      pages = doc.numPages;
      const sheet = await doc.getPage(page),
        base = sheet.getViewport({ scale: 1 });
      const viewport = sheet.getViewport({ scale: 4096 / Math.max(base.width, base.height) });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await sheet.render({ canvas, canvasContext: ctx, viewport }).promise;
    } finally {
      signal.removeEventListener('abort', cancel);
      await task.destroy();
    }
  } else {
    const bitmap = await createImageBitmap(await response.blob());
    const ratio = Math.min(1, 4096 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.round(bitmap.width * ratio);
    canvas.height = Math.round(bitmap.height * ratio);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
  }
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(Error()))),
  );
  return { url: URL.createObjectURL(blob), width: canvas.width, height: canvas.height, pages };
}
export default function PlanViewer({
  file,
  page,
  points,
  change,
  closed,
  limit,
  onPages,
  zone,
  colors,
  compact = false,
  otherTraces,
  onUndo,
  onDelete,
  onContour,
  onLine,
  onOpening,
  printSheet,
  onFrame,
}: {
  file: DossierDocument;
  page: number;
  points: Point[];
  change?: (p: Point[]) => void;
  closed: boolean;
  limit: number;
  onPages: (n: number) => void;
  zone?: Point[];
  colors?: boolean;
  compact?: boolean;
  otherTraces?: { points: Point[]; closed: boolean }[];
  onUndo?: () => void;
  onDelete?: () => void;
  onContour?: () => void;
  onLine?: () => void;
  onOpening?: () => void;
  printSheet?: PrintSheet;
  onFrame?: (size: { width: number; height: number }) => void;
}) {
  const [frame, setFrame] = useState<Frame>(),
    [error, setError] = useState(false);
  const [zoom, setZoom] = useState(1),
    [angle, setAngle] = useState(0),
    [pan, setPan] = useState(false);
  const [cursor, setCursor] = useState<Point>(),
    [offset, setOffset] = useState({ x: 0, y: 0 });
  const layer = useRef<SVGGElement>(null);
  const drag = useRef<{ id: number; index: number; start: Point; origin: Point } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let url = '';
    raster(file, page, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) {
          URL.revokeObjectURL(result.url);
          return;
        }
        url = result.url;
        setFrame(result);
        onPages(result.pages);
        onFrame?.({ width: result.width, height: result.height });
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [file, page, onPages, onFrame]);
  if (!frame)
    return (
      <p role="status">
        {error ? 'Lecture impossible. Vérifiez le format et l’accès au plan.' : 'Ouverture du plan…'}
      </p>
    );
  const { width: w, height: h, url } = frame,
    rotated = angle % 180 !== 0;
  const point = (e: React.PointerEvent<SVGSVGElement>, root = false) => {
    const matrix = (root ? e.currentTarget : layer.current!).getScreenCTM()!;
    const { x, y } = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
    return { x, y };
  };
  const inside = (p: Point) =>
    p.x >= 0 &&
    p.x <= w &&
    p.y >= 0 &&
    p.y <= h &&
    (!zone ||
      zone.length !== 2 ||
      ['x', 'y'].every((k) => {
        const key = k as keyof Point;
        return (p[key] - zone[0][key]) * (p[key] - zone[1][key]) <= 0;
      }));
  const radius = Math.max(w, h) / zoom / 85;
  function aim(e: React.PointerEvent<SVGSVGElement>) {
    const p = point(e),
      last = points[points.length - 1];
    if (limit > 4 && last && drag.current?.index === -1) {
      if (Math.abs(last.x - p.x) < radius) p.x = last.x;
      if (Math.abs(last.y - p.y) < radius) p.y = last.y;
    }
    return p;
  }
  const displayed = points.map((p, i) => (cursor && drag.current?.index === i ? cursor : p));
  const path = (p: Point[]) => p.map(({ x, y }) => x + ',' + y).join(' ');
  const drawingTool = 'min-w-0 shrink-0 justify-center gap-1 px-2 py-1 text-xs aria-pressed:bg-deck-open aria-pressed:text-teal max-[500px]:flex-col max-[500px]:gap-0.5 max-[500px]:px-1 max-[500px]:text-[10px]';
  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-panel border border-deck-line bg-white">
      {!compact && <div role="toolbar" aria-label="Outils du plan" className="flex flex-wrap gap-1 border-b border-deck-line bg-deck-card p-1">
        <ToolButton className={drawingTool} aria-pressed={pan} onClick={() => setPan(true)}><Move size={17} aria-hidden />Déplacer</ToolButton>
        {onContour ? <>
          <ToolButton className={drawingTool} onClick={() => { setPan(false); onContour(); }}><SquareDashed size={17} aria-hidden />Contour</ToolButton>
          <ToolButton className={drawingTool} onClick={() => { setPan(false); onLine?.(); }}><Slash size={17} aria-hidden />Ligne</ToolButton>
          {onOpening && <ToolButton className={drawingTool} onClick={onOpening}><DoorOpen size={17} aria-hidden />Ouverture</ToolButton>}
        </> : <ToolButton className={drawingTool} aria-pressed={!pan} onClick={() => setPan(false)}><MousePointer2 size={17} aria-hidden />Points de calibration</ToolButton>}
        <ToolButton className={drawingTool} disabled={!points.length} onClick={onUndo}><Undo2 size={17} aria-hidden />Annuler</ToolButton>
        <ToolButton className={drawingTool} disabled={!points.length} onClick={onDelete}>Supprimer</ToolButton>
      </div>}
      <div className="relative min-w-0 flex-1 overflow-hidden">
        {compact && <div role="toolbar" aria-label="Outils du plan" className="flex flex-wrap gap-1 border-b border-deck-line bg-deck-card p-1">
          <ToolButton className="justify-center px-2" aria-label="Déplacer le plan" aria-pressed={pan} onClick={() => setPan(!pan)}><Move size={17} aria-hidden /><span className="hidden sm:inline">Déplacer</span></ToolButton>
          <ToolButton className="justify-center px-2" aria-label="Réduire" onClick={() => setZoom(Math.max(1, zoom / 1.5))}><ZoomOut size={16} aria-hidden />−</ToolButton>
          <ToolButton className="justify-center px-2" aria-label="Agrandir" onClick={() => setZoom(Math.min(16, zoom * 1.5))}><ZoomIn size={16} aria-hidden />+</ToolButton>
          <ToolButton className="justify-center px-2" aria-label="Recentrer" onClick={() => { setOffset({ x: 0, y: 0 }); setZoom(1); }}><RotateCcw size={15} aria-hidden /><span className="hidden sm:inline">Recentrer</span></ToolButton>
          <ToolButton className="justify-center px-2" aria-label="Tourner 90°" onClick={() => setAngle((angle + 90) % 360)}><RotateCw size={15} aria-hidden />90°</ToolButton>
        </div>}
        <svg
          className={compact ? "aspect-[16/9] w-full lg:aspect-[4/3]" : "h-[min(42dvh,322px)] min-h-56 w-full touch-none lg:h-[min(72dvh,780px)] lg:min-h-[480px]"}
          aria-label="Plan à mesurer"
          viewBox={rotated ? '0 0 ' + h + ' ' + w : '0 0 ' + w + ' ' + h}
          onPointerDown={(e) => {
            if (drag.current || (!pan && !change)) return;
            const p = point(e);
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = {
              id: e.pointerId,
              index: points.findIndex((q) => distance(q, p) < radius * 2),
              start: point(e, true),
              origin: offset,
            };
            if (!pan && inside(p)) setCursor(p);
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d || d.id !== e.pointerId) return;
            if (pan) {
              const p = point(e, true);
              setOffset({ x: d.origin.x + p.x - d.start.x, y: d.origin.y + p.y - d.start.y });
            } else {
              const p = aim(e);
              setCursor(inside(p) ? p : undefined);
            }
          }}
          onPointerCancel={() => {
            drag.current = null;
            setCursor(undefined);
          }}
          onPointerUp={(e) => {
            const d = drag.current;
            if (!d || d.id !== e.pointerId) return;
            const p = aim(e);
            if (!pan && inside(p) && change) {
              if (d.index >= 0) change(points.map((q, i) => (i === d.index ? p : q)));
              else if (points.length < limit) change([...points, p]);
            }
            drag.current = null;
            setCursor(undefined);
          }}
        >
          <g
            ref={layer}
            transform={`translate(${(rotated ? h : w) / 2 + offset.x} ${(rotated ? w : h) / 2 + offset.y}) rotate(${angle}) scale(${zoom}) translate(${-w / 2} ${-h / 2})`}
          >
            <image href={url} width={w} height={h} />
            {zone?.length === 2 && (
              <rect
                x={Math.min(zone[0].x, zone[1].x)}
                y={Math.min(zone[0].y, zone[1].y)}
                width={Math.abs(zone[0].x - zone[1].x)}
                height={Math.abs(zone[0].y - zone[1].y)}
                className="fill-teal/10 stroke-teal"
                strokeWidth={radius / 3}
              />
            )}
            {otherTraces?.map((t, i) => t.closed ? <polygon key={i} points={path(t.points)} className="fill-vif/5 stroke-vif/50" strokeWidth={radius / 3} /> : <polyline key={i} points={path(t.points)} fill="none" className="stroke-vif/50" strokeWidth={radius / 3} />)}
            <g className="stroke-vif" strokeWidth={radius / 2} fill="none">
              {colors ? (
                <>
                  <polyline points={path(displayed.slice(0, 2))} />
                  <polyline className="stroke-emerald-700" points={path(displayed.slice(2))} />
                </>
              ) : closed ? (
                <polygon points={path(displayed)} className="fill-vif/15" />
              ) : (
                <polyline points={path(displayed)} />
              )}
              {displayed.map((p, i) => (
                <g key={i}>
                  <circle cx={p.x} cy={p.y} r={radius} fill="white" className={colors && i > 1 ? 'stroke-emerald-700' : undefined} />
                  <text x={p.x + radius * 1.2} y={p.y - radius * 1.2} className="fill-ink stroke-none" fontSize={radius * 1.8} fontWeight="700">
                    {colors ? ['A', 'B', 'C', 'D'][i] : `${i + 1}`}
                  </text>
                </g>
              ))}
            </g>
          </g>
        </svg>
        {cursor && (
          <svg
            aria-label="Loupe de visée"
            className="pointer-events-none absolute right-2 top-2 h-24 w-24 rounded-full border-2 border-ink bg-white"
            viewBox="-35 -35 70 70"
          >
            <g transform={`rotate(${angle}) scale(${(1 / radius) * 10}) translate(${-cursor.x} ${-cursor.y})`}>
              <image href={url} width={w} height={h} />
            </g>
            <path d="M-14 0H14 M0 -14V14" className="stroke-vif" />
          </svg>
        )}
      {!compact && <div className="flex gap-1 border-t border-deck-line bg-deck-card p-1 text-xs font-semibold">
        <ToolButton className="justify-center px-2" aria-label="Réduire" onClick={() => setZoom(Math.max(1, zoom / 1.5))}><ZoomOut size={16} aria-hidden />−</ToolButton>
        <ToolButton className="justify-center px-2" aria-label="Recentrer" title="Recentrer" onClick={() => { setOffset({ x: 0, y: 0 }); setZoom(1); }}><RotateCcw size={15} aria-hidden /></ToolButton>
        <ToolButton className="justify-center px-2" aria-label="Agrandir" onClick={() => setZoom(Math.min(16, zoom * 1.5))}><ZoomIn size={16} aria-hidden />+</ToolButton>
        <ToolButton className="justify-center px-2" aria-label="Tourner 90°" title="Tourner 90°" onClick={() => setAngle((angle + 90) % 360)}><RotateCw size={15} aria-hidden /></ToolButton>
      </div>}
      {printSheet && <>
        {createPortal(
          <div data-plan-print className="hidden">
            <style>{`@media print {
              body > :not([data-plan-print]) { display: none !important; }
              body > [data-plan-print] { display: block !important; color: ${pdfColor(PDF_THEME.ink)}; background: ${pdfColor(PDF_THEME.white)}; padding: 8mm; font: 11pt sans-serif; }
              [data-plan-print] svg { width: 100%; max-height: 155mm; }
              [data-plan-print] section { break-inside: avoid; margin: 4mm 0; }
              [data-plan-print] table { width: 100%; border-collapse: collapse; }
              [data-plan-print] td, [data-plan-print] th { border-bottom: 1px solid ${pdfColor(PDF_THEME.line)}; padding: 2mm; text-align: left; }
            }`}</style>
            <h1>{printSheet.title}</h1>
            <p>{printSheet.scale}</p>
            <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Plan annoté">
              <image href={url} width={w} height={h} />
              {printSheet.traces.map((trace, index) => {
                const color = pdfColor([PDF_THEME.orangeDark, PDF_THEME.ink, PDF_THEME.muted, PDF_THEME.orange][index % 4]);
                const points = path(trace.points);
                const start = trace.points[0];
                return <g key={index} stroke={color} strokeWidth={Math.max(w, h) / 300}>
                  {trace.closed ? <polygon points={points} fill={color} fillOpacity=".12" /> : <polyline points={points} fill="none" />}
                  {start && <text x={start.x} y={start.y} fill={color} stroke={pdfColor(PDF_THEME.white)} strokeWidth={Math.max(w, h) / 350}
                    paintOrder="stroke" fontSize={Math.max(w, h) / 45} fontWeight="bold">{index + 1} · {trace.name}</text>}
                </g>;
              })}
            </svg>
            {printSheet.traces.map((trace, index) => <section key={trace.id}>
              <strong>{index + 1} · {trace.name}</strong><p>{trace.assumptions}</p>
              <table><thead><tr><th>Quantité</th><th>Valeur</th><th>Calcul</th><th>Retenue</th></tr></thead>
                <tbody>{printSheet.quantities.filter(q => q.trace === trace.id).map((q, i) => <tr key={i}>
                  <td>{q.title}</td><td>{q.value}</td><td>{q.formula}</td><td>{q.selected ? 'Oui' : 'Non'}</td>
                </tr>)}</tbody>
              </table>
            </section>)}
            <p>Aperçu de calcul : seules les quantités explicitement enregistrées et validées font foi.</p>
          </div>, document.body,
        )}
      </>}
      </div>
    </div>
  );
}
