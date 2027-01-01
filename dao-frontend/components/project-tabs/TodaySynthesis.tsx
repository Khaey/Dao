'use client';
// #619 Synthèse du chantier, selon la maquette validée : 4 compteurs, avancement par lot, à faire / retards, dernières preuves.
// Lecture seule (project_today_v1, schedule_delays_v1) ; aucune valeur inventée : un retard non lu reste « — ».
import type { ReactNode } from 'react';
import SummaryTile, { summaryGrid } from './SummaryTile';
import { DELAY_CAUSE_LABELS } from '../execution-native/ScheduleDelays';
import ProofThumb from '../dashboard/ProofThumb';
import { todayProofLabel, todayStatusLabel, type ProjectToday } from '../../../dao-backend/src/project-journey/today';
import type { DelaysSnapshot } from '../execution-native/ScheduleDelays';

const day = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
const proofTone: Record<string, string> = { 'Justificatif joint': 'bg-emerald-700 text-white', 'Déclaré': 'bg-sand text-ink/75', 'Non démarré': 'bg-sand text-ink/75' };
const agreementCopy: Record<string, string> = { pending: 'en attente du Client', contested: 'contesté par le Client', evidence_requested: 'justificatifs demandés', confirmed: 'confirmé par le Client' };
const card = 'rounded-panel border border-deck-line bg-deck-card p-3.5 min-[701px]:px-5 min-[701px]:py-[18px]';
const badge = (text: string) => <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${proofTone[text] ?? proofTone['Déclaré']}`}>{text}</span>;
const Bar = ({ value, label }: { value: number; label: string }) => <div className="h-2 w-full overflow-hidden rounded-full bg-[#e6ded3]" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}><span className="block h-full rounded-full bg-vif" style={{ width: `${value}%` }} /></div>;
const cols = 'md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_3.5rem_minmax(0,1.1fr)]';

export default function TodaySynthesis({ illustrations, finished = false, data, delays, decisions, onOpenDecisions, onOpenProofs, money, children }: { illustrations?: Record<string, string>; /** Chantier clôturé par le Client. */ finished?: boolean; data: ProjectToday; delays: DelaysSnapshot | null; decisions: number | null; onOpenDecisions: () => void; onOpenProofs: () => void; /** Bloc « Argent du chantier » (#850), rendu par la page selon les droits. */ money?: (cardClass: string) => ReactNode; children?: ReactNode }) {
  const lotNames = new Map(data.lots.map(l => [l.award_item_id, l.title]));
  const contractorOf = new Map(data.lots.map(l => [l.award_item_id, l.contractor_name]));
  const delayItems = [...(delays?.items ?? [])].sort((a, b) => b.daysLate - a.daysLate);
  const maxDelay = delayItems[0]?.daysLate ?? 0;
  const lotDelay = new Map<string, { days: number; cause: string | null }>();
  for (const d of delayItems) if (!lotDelay.has(d.awardItemId)) lotDelay.set(d.awardItemId, { days: d.daysLate, cause: d.cause ?? null });
  const running = finished ? 0 : data.lots_running;
  const done = finished ? data.lots_total : data.lots_done;
  const tiles: [string | number, string, boolean?][] = [
    [running, running > 1 ? 'lots en cours' : 'lot en cours'],
    [done, done > 1 ? 'lots terminés' : 'lot terminé'],
    [delays ? (maxDelay > 0 ? `+${maxDelay} j` : '—') : '—', 'retard maximal', maxDelay > 0],
    [decisions ?? '—', decisions !== null && decisions > 1 ? 'décisions en attente' : 'décision en attente'],
  ];
  return <div className="space-y-3 lg:space-y-[14px]" data-testid="today-synthesis">
    <div className={summaryGrid} data-testid="today-counters">
      {tiles.map(([value, label, alert]) => <SummaryTile key={label} value={String(value)} label={label} alert={alert} />)}
    </div>
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-[14px]">
      <section aria-labelledby="lots-title" className={`${card} lg:col-start-1 lg:row-start-1`}>
        <h2 id="lots-title" className="text-xl font-bold text-ink">Avancement par lot</h2>
        <div className={`mt-3 hidden grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_3.5rem_minmax(0,1.1fr)] gap-x-4 border-b border-black/[0.06] pb-2 text-[13px] font-medium text-black/55 md:grid`}><span>Lot</span><span>Avancement officiel</span><span className="text-right">%</span><span>Preuve</span></div>
        {data.lots.length === 0 ? <p className="mt-2 text-sm text-black/60">Aucun lot attribué : l’avancement apparaît dès la première attribution.</p> : <ul className="mt-2">{data.lots.map(lot => {
          // Clôturé sans avancement déclaré : « 0 % · Non démarré » serait faux.
          const undeclared = finished && lot.percent === 0;
          const proof = undeclared ? 'Terminé' : todayProofLabel(lot) ?? todayStatusLabel[lot.status];
          const late = lotDelay.get(lot.award_item_id);
          return <li key={lot.award_item_id} className="border-b border-black/[0.06] px-1">
            <div className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 py-3 ${cols} md:gap-x-4`}>
              <div className="min-w-0"><p className="truncate font-bold text-ink">{lot.title}</p><p className="truncate text-xs text-black/60">{lot.contractor_name}</p>{lot.declared_percent != null && <p className="mt-0.5 text-xs text-black/65">Dernière déclaration : {lot.declared_percent} % · {agreementCopy[lot.agreement_status ?? 'pending'] ?? 'état à préciser'}</p>}</div>
              <p className="text-right text-base font-bold tabular-nums text-ink md:order-3">{undeclared ? '—' : `${lot.percent} %`}</p>
              <div className="col-span-2 md:order-2 md:col-span-1"><Bar value={lot.percent} label={`Avancement ${lot.title}`} /></div>
              <div className="col-span-2 flex flex-wrap items-center gap-x-2 gap-y-1 md:order-4 md:col-span-1">{badge(proof)}{late ? <span className="text-xs font-semibold text-red-700">+{late.days} j{late.cause ? ` · ${DELAY_CAUSE_LABELS[late.cause] ?? late.cause}` : ''}</span> : null}</div>
            </div>
          </li>; })}</ul>}
        <p className="mt-2 border-l-2 border-black/10 pl-3 text-xs text-black/55">L’avancement global est pondéré par les montants des ouvrages : un lot cher pèse davantage qu’un petit lot.</p>
      </section>
      <div className="flex flex-col gap-3 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:gap-[14px]">
        <section aria-labelledby="todo-title" className={card}>
          <h2 id="todo-title" className="text-xl font-bold text-ink">À faire maintenant</h2>
          {decisions === null
            ? <p className="mt-2 text-sm text-black/60">Décisions indisponibles pour le moment.</p>
            : decisions > 0
            ? <ul className="mt-2 text-sm"><li className="flex items-center justify-between gap-3 py-2.5"><div><p className="font-bold text-ink">{decisions > 1 ? `${decisions} décisions à traiter` : '1 décision à traiter'}</p></div><button type="button" onClick={onOpenDecisions} className="shrink-0 text-sm font-semibold text-teal hover:underline">Ouvrir les décisions →</button></li></ul>
            : <p className="mt-2 text-sm text-black/60">Rien à faire pour le moment.</p>}
        </section>
        <section aria-labelledby="delays-title" className={card} data-testid="today-delays">
          <h2 id="delays-title" className="text-xl font-bold text-ink">Retards et prochaines actions</h2>
          {delayItems.length === 0 ? <p className="mt-2 text-sm text-black/60">{delays ? 'Aucun report de date.' : 'Retards indisponibles pour le moment.'}</p> : <ul className="mt-2 divide-y divide-black/[0.06] text-sm">{delayItems.slice(0, 5).map(d => <li key={d.subjectKind + d.subjectId} className="py-2.5">
            <p className="font-bold text-ink">{lotNames.get(d.awardItemId) ?? 'Lot attribué'}{d.title ? ` — ${d.title}` : ''} <span className="text-xs font-semibold text-red-700">+{d.daysLate} j</span></p>
            <p className="text-black/60">Cause : {d.cause ? <strong className="text-ink">{DELAY_CAUSE_LABELS[d.cause] ?? d.cause}</strong> : 'à renseigner'}{d.comment ? <span className="text-xs"> · {d.comment}</span> : null}</p>
          </li>)}</ul>}
          <p className="mt-3 text-xs text-black/55">Reports de date et leur cause ; informatif, sans effet contractuel ni financier.</p>
        </section>
        {money?.(card)}
      </div>
      <section aria-labelledby="proofs-title" className={`${card} lg:col-start-1 lg:row-start-2`}>
        <div className="flex items-baseline justify-between gap-3"><h2 id="proofs-title" className="text-xl font-bold text-ink">Dernières preuves</h2><button type="button" onClick={onOpenProofs} className="shrink-0 text-sm font-semibold text-teal hover:underline">Toutes les preuves →</button></div>
        {data.latest_proofs.length === 0 ? <p className="mt-2 text-sm text-black/60">Aucun justificatif joint pour le moment.</p> : <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">{data.latest_proofs.slice(0, 3).map((p, index) => <li key={p.document_id} className={`overflow-hidden rounded-field border border-deck-line bg-white ${index === 2 ? 'hidden sm:block' : ''}`}>
          <ProofThumb illustrations={illustrations} documentId={p.document_id} mime={p.mime_type} name={p.name} />
          <div className="p-2.5 text-sm"><p className="truncate font-bold text-ink" title={p.name}>{p.name}</p><p className="truncate text-xs text-black/60">{lotNames.get(p.award_item_id) ?? 'Lot attribué'}{contractorOf.get(p.award_item_id) ? ` · ${contractorOf.get(p.award_item_id)}` : ''} · {day(p.created_at)}</p><span className="mt-1.5 inline-block">{badge('Justificatif joint')}</span></div>
        </li>)}</ul>}
      </section>
    </div>
    {children}
  </div>;
}
