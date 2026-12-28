'use client';
import { useEffect, useRef, useState } from 'react';
import { signedDocumentUrl, type DossierDocument } from '../documents/dossier-model';
import { distance, type Point } from './planGeometry';

type Frame = { url: string; width: number; height: number; pages: number };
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
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [file, page, onPages]);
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
  return (
    <div className="min-w-0">
      <div className="relative overflow-hidden rounded-xl border bg-white">
        <svg
          className="h-[44dvh] w-full touch-none lg:h-[62vh]"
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
                fill="#00808012"
                stroke="teal"
                strokeWidth={radius / 3}
              />
            )}
            <g stroke="#F26B1D" strokeWidth={radius / 2} fill="none">
              {colors ? (
                <>
                  <polyline points={path(displayed.slice(0, 2))} />
                  <polyline stroke="teal" points={path(displayed.slice(2))} />
                </>
              ) : closed ? (
                <polygon points={path(displayed)} fill="#F26B1D22" />
              ) : (
                <polyline points={path(displayed)} />
              )}
              {displayed.map((p, i) => (
                <circle key={i} cx={p.x} cy={p.y} r={radius} fill="white" />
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
            <path d="M-14 0H14 M0 -14V14" stroke="#F26B1D" />
          </svg>
        )}
      </div>
      <div className="flex flex-wrap gap-3 text-sm font-semibold [&>button]:min-h-11 [&>button]:px-2">
        <button aria-label="Réduire" onClick={() => setZoom(Math.max(1, zoom / 1.5))}>
          −
        </button>
        <button
          onClick={() => {
            setOffset({ x: 0, y: 0 });
            setZoom(1);
          }}
        >
          Recentrer
        </button>
        <button aria-label="Agrandir" onClick={() => setZoom(Math.min(16, zoom * 1.5))}>
          +
        </button>
        <button onClick={() => setAngle((angle + 90) % 360)}>↻ 90°</button>
        <button aria-pressed={pan} onClick={() => setPan(!pan)}>
          {pan ? 'Reprendre la visée' : 'Déplacer le plan'}
        </button>
      </div>
    </div>
  );
}
