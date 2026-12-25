import { useMemo } from 'react';
import type { GanttRow } from '../execution-native/gantt-model';
import { toDay } from '../execution-native/gantt-model';

export const dayMonth = (value: string) => `${value.slice(8, 10)}/${value.slice(5, 7)}`;
const DAY = 86_400_000;

/** Diagramme de la maquette validée (#619) : une ligne par lot attribué, barre prévue, avancement en foncé, report hachuré, repère « aujourd'hui ». Lecture seule. */
export default function PlanningGantt({ rows, today }: { rows: GanttRow[]; today: string }) {
  const model = useMemo(() => {
    const dated = rows.filter(row => row.bar);
    if (dated.length === 0) return null;
    const starts = dated.map(row => toDay(row.bar!.start));
    const ends = dated.map(row => toDay(row.bar!.end) + Math.max(0, row.finishVarianceDays ?? 0));
    const a = Math.min(...starts, toDay(today)) - 5;
    const b = Math.max(...ends, toDay(today)) + 5; // le repère du jour reste dans la piste, même après la fin des lots
    const months: string[] = [];
    for (let t = new Date(a * DAY); t.getTime() <= b * DAY; t = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 1))) months.push(t.toLocaleDateString('fr-FR', { month: 'short', timeZone: 'UTC' }));
    return { a, b, months, pos: (day: number) => ((day - a) / (b - a)) * 100 };
  }, [rows, today]);
  return <div data-testid="planning-gantt">
    {model && <div className="grid grid-cols-1 gap-3 pb-1.5 text-[13px] text-[#6b6f6e] lg:grid-cols-[230px_1fr]"><div className="hidden lg:block" /><div className="flex justify-between">{model.months.map((m, i) => <span key={`${m}-${i}`} data-month={(new Date(model.a * DAY).getUTCMonth() + i) % 12 + 1}>{m}</span>)}</div></div>}
    <ul>
      {rows.map(row => {
        const late = Math.max(0, row.finishVarianceDays ?? 0);
        const percent = row.progress?.percent ?? 0;
        const bar = row.bar && model ? (() => { const left = model.pos(toDay(row.bar!.start)); const width = Math.max(model.pos(toDay(row.bar!.end)) - left, 0.6); return { left, width, lateWidth: (late / (model.b - model.a)) * 100 }; })() : null;
        return <li key={row.id} className="grid grid-cols-1 items-center gap-1.5 border-b border-deck-line py-2.5 last:border-b-0 lg:grid-cols-[230px_1fr] lg:gap-3">
          <div className="min-w-0 max-[700px]:leading-[22px]"><b className="block text-base leading-[23px] text-ink min-[701px]:leading-6">{row.title}</b><small className="text-[12.5px] leading-[15px] text-[#6b6f6e] min-[701px]:text-[13px] min-[701px]:leading-4">{row.bar ? `${dayMonth(row.bar.start)} → ${dayMonth(row.bar.end)}` : 'Dates non renseignées'}{late > 0 && <> · <span className="font-semibold text-[#c0392b]">+{late} j</span></>} · {percent} %</small></div>
          <div className="relative h-[26px] rounded-chip" style={{ background: 'repeating-linear-gradient(90deg,#f0e9df 0 1px,transparent 1px 8.33%)' }}>
            {bar && model && <>
              <div role="img" aria-label={`${row.title} : ${row.bar!.start} au ${row.bar!.end}, avancement ${percent} %${late > 0 ? `, report de ${late} jours` : ''}`} className="absolute top-1 h-[18px] min-w-[6px] rounded-[5px] bg-vif" style={{ insetInlineStart: `${bar.left}%`, width: `${bar.width}%` }}>
                <i className="absolute inset-y-0 left-0 rounded-[5px] bg-[#b84e0b]" style={{ width: `${Math.min(100, percent)}%` }} />
              </div>
              {late > 0 && <div aria-hidden="true" className="absolute top-1 h-[18px] rounded-r-[5px]" style={{ insetInlineStart: `${bar.left + bar.width}%`, width: `${bar.lateWidth}%`, background: 'repeating-linear-gradient(45deg,#e8a27a 0 4px,#f6d3bd 4px 8px)' }} />}
              <div aria-hidden="true" className="absolute -bottom-1 -top-1 w-0.5 bg-ink" style={{ insetInlineStart: `${model.pos(toDay(today))}%` }} />
            </>}
          </div>
        </li>;
      })}
    </ul>
  </div>;
}
