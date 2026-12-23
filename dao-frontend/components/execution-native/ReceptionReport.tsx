'use client';

// #850 — Bilan technique de réception : constats, réserves, corrections et levées par lot, imprimable en PDF.
// Lecture seule des contrôles techniques existants (#434), avec les droits de chaque lecture. Ce n'est ni un
// procès-verbal de réception, ni une acceptation des travaux, ni un point de départ de garantie.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { Button, Card, DataTable, SectionHeading, StatusBadge, type DataColumn } from '../ui';
import { lotIcon } from '../ui/lot-icon';
import { readNativeExecutionPlan } from './read-native-plan';
import { categories, inspectionStatus, qualityApi, reserveStatus, severities, type HistoryEvent, type Inspection, type Page, type Reserve } from './NativeTechnicalQuality';

type Row = { id: string; type: 'Contrôle' | 'Réserve'; title: string; detail: string; status: string; tone: 'success' | 'waiting' | 'problem' | 'neutral'; since: string; closed: string | null; events: HistoryEvent[]; more: boolean };
type LotReport = { id: string; title: string; contractor: string | null; rows: Row[]; openReserves: number; reserves: number; checks: number; checksDone: number; truncated: boolean };
const day = (raw: string) => new Date(raw).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const roles: Record<string, string> = { client: 'Client', contractor: 'Artisan', manager: 'Gestionnaire' };
const MAX_PAGES = 5;

async function readAll<T>(path: string, query: string) {
  const items: T[] = []; let cursor: string | null = null; let truncated = false;
  for (let page = 0; page < MAX_PAGES; page++) {
    const next: Page<T> = await qualityApi<Page<T>>(`${path}?${query}&limit=50${cursor ? `&before=${encodeURIComponent(cursor)}` : ''}`);
    items.push(...next.items); cursor = next.nextCursor; truncated = Boolean(next.hasMore && cursor);
    if (!truncated) break;
  }
  return { items, truncated };
}
/** Au plus quatre lectures à la fois : un chantier chargé ne sature pas l'API. */
async function pool<A, B>(list: A[], work: (item: A) => Promise<B>) {
  const out: B[] = new Array(list.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, list.length) }, async () => { while (next < list.length) { const i = next++; out[i] = await work(list[i]); } }));
  return out;
}

async function readReport(projectId: string): Promise<LotReport[]> {
  const plan = await readNativeExecutionPlan(projectId);
  const lots = plan.lots.filter(lot => lot.award);
  return pool(lots, async lot => {
    const query = `project_id=${encodeURIComponent(projectId)}&award_item_id=${encodeURIComponent(lot.award!.awardItemId)}`;
    const [inspections, reserves] = await Promise.all([readAll<Inspection>('inspections', query), readAll<Reserve>('reserves', query)]);
    const events = async (target: 'inspection' | 'reserve', id: string) => qualityApi<Page<HistoryEvent>>(`${target}s/events?${target}_id=${encodeURIComponent(id)}&limit=50`);
    const rows: Row[] = [];
    for (const item of inspections.items) {
      const history = await events('inspection', item.id); const done = item.status === 'technical_check_complete';
      rows.push({ id: item.id, type: 'Contrôle', title: item.requestNote ?? 'Contrôle technique', detail: '', status: inspectionStatus[item.status] ?? item.status, tone: done ? 'success' : item.status === 'withdrawn' ? 'neutral' : 'waiting',
        since: item.createdAt, closed: done ? item.latestEvent?.createdAt ?? null : null, events: history.items, more: history.hasMore });
    }
    for (const item of reserves.items) {
      const history = await events('reserve', item.id); const lifted = item.status === 'resolved_confirmed';
      rows.push({ id: item.id, type: 'Réserve', title: item.title, detail: [categories[item.category] ?? item.category, severities[item.severity] ?? item.severity, item.location].filter(Boolean).join(' · '), status: reserveStatus[item.status] ?? item.status,
        tone: lifted ? 'success' : item.status === 'withdrawn' ? 'neutral' : item.status === 'open' || item.status === 'reopened' ? 'problem' : 'waiting', since: item.createdAt,
        closed: lifted ? history.items.find(e => e.status === 'resolved_confirmed')?.createdAt ?? null : null, events: history.items, more: history.hasMore });
    }
    const live = reserves.items.filter(r => r.status !== 'withdrawn');
    return { id: lot.award!.awardItemId, title: lot.title ?? 'Lot attribué', contractor: lot.award!.contractorName, rows, reserves: live.length, openReserves: live.filter(r => r.status !== 'resolved_confirmed').length,
      checks: inspections.items.filter(i => i.status !== 'withdrawn').length, checksDone: inspections.items.filter(i => i.status === 'technical_check_complete').length, truncated: inspections.truncated || reserves.truncated };
  });
}

const situation = (lot: LotReport): { label: string; tone: 'success' | 'waiting' | 'problem' | 'neutral' } => lot.openReserves > 0 ? { label: `${lot.openReserves} réserve${lot.openReserves > 1 ? 's' : ''} non levée${lot.openReserves > 1 ? 's' : ''}`, tone: 'problem' }
  : lot.checksDone > 0 ? { label: lot.reserves ? 'Contrôlé, réserves levées' : 'Contrôlé, sans réserve', tone: 'success' } : lot.checks > 0 ? { label: 'Contrôle en cours', tone: 'waiting' }
    : lot.reserves > 0 ? { label: 'Réserves levées, sans contrôle terminé', tone: 'waiting' } : { label: 'Aucun contrôle', tone: 'neutral' };

export default function ReceptionReport({ projectId }: { projectId: string }) {
  const [lots, setLots] = useState<LotReport[] | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true; setLots(null); setError('');
    readReport(projectId).then(result => { if (live) setLots(result); }).catch(e => { if (live) setError(e?.message ?? 'Bilan indisponible.'); });
    return () => { live = false; };
  }, [projectId, attempt]);
  const summary: DataColumn<LotReport>[] = [
    { id: 'lot', header: 'Lot', sortValue: l => l.title, cell: l => { const [Icon, color] = lotIcon(l.title); return <span className="flex items-center gap-2.5"><Icon size={18} aria-hidden="true" className="flex-none" style={{ color }} /><span><span className="block font-semibold">{l.title}</span><span className="block text-xs font-normal text-ink/60">{l.contractor ?? 'Titulaire'}</span></span></span>; } },
    { id: 'checks', header: 'Contrôles terminés', stackLabel: 'Contrôles', align: 'right', cell: l => `${l.checksDone}/${l.checks}` },
    { id: 'reserves', header: 'Réserves levées', stackLabel: 'Réserves levées', align: 'right', cell: l => `${l.reserves - l.openReserves}/${l.reserves}` },
    { id: 'state', header: 'Constat', cell: l => <StatusBadge vivid tone={situation(l).tone}>{situation(l).label}</StatusBadge> },
  ];
  return <div className="space-y-4" data-testid="reception-report">
    <style>{'@media print { nav, aside, header[role="banner"], [data-print-hide] { display: none !important; } [data-testid="reception-report"] { color: #000; } [data-report-item] { break-inside: avoid; } }'}</style>
    <Card className="space-y-4 p-3.5 sm:p-6">
      <SectionHeading title="Contrôles, réserves et levées" description={`État au ${day(new Date().toISOString())}. Document technique : ce n’est ni un procès-verbal de réception, ni une acceptation des travaux, et il ne fait courir aucune garantie.`}
        action={lots?.length ? <span data-print-hide><Button type="button" className="gap-2 rounded-field bg-vif font-bold hover:bg-teal" onClick={() => window.print()}><Printer size={16} aria-hidden="true" />Imprimer ou enregistrer en PDF</Button></span> : undefined} />
      {!lots && !error && <p role="status" className="text-sm text-ink/60">Chargement du bilan…</p>}
      {error && <div className="space-y-2"><p role="alert" className="text-sm text-red-700">{error}</p><Button type="button" className="rounded-field bg-vif font-bold hover:bg-teal" onClick={() => setAttempt(n => n + 1)}>Réessayer</Button></div>}
      {lots && <DataTable label="Bilan technique par lot" rows={lots} columns={summary} rowKey={l => l.id} deck empty="Aucun lot attribué visible avec votre accès." />}
    </Card>
    {lots?.map(lot => { const [Icon, color] = lotIcon(lot.title); return <Card key={lot.id} className="space-y-3 p-3.5 sm:p-6" data-testid="reception-lot">
      <h2 className="flex items-center gap-2.5 rounded-r-field border-l-4 border-vif bg-deck-open px-3 py-3 text-[15px] font-bold text-ink"><Icon size={18} aria-hidden="true" className="flex-none" style={{ color }} />{lot.title}</h2>
      {lot.rows.length === 0 ? <p className="text-sm text-ink/65">Aucun contrôle ni réserve sur ce lot. <Link data-print-hide href={`/app/native-execution/${projectId}`} className="font-semibold text-teal hover:underline">Demander un contrôle</Link></p>
        : <ul className="divide-y divide-deck-line">{lot.rows.map(row => <li key={row.id} data-report-item className="space-y-2 py-3.5 text-sm">
          <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="font-bold text-ink">{row.type} : <span className="break-words">{row.title}</span></p>{row.detail && <p className="text-ink/65">{row.detail}</p>}</div>
            <StatusBadge vivid tone={row.tone}>{row.status}</StatusBadge></div>
          <ol className="space-y-1 border-l-2 border-deck-line pl-3 text-ink/75">{[...row.events].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(e => <li key={e.id}><span className="font-semibold text-ink">{day(e.createdAt)}</span> · {roles[e.actorRole ?? ''] ?? 'Participant'} · {e.kind.endsWith('comment') ? 'Commentaire' : (row.type === 'Contrôle' ? inspectionStatus : reserveStatus)[e.status] ?? e.status}
            {e.note && <span className="block whitespace-pre-wrap break-words">{e.note}</span>}{e.evidence?.length ? <span className="block">Justificatifs : {e.evidence.map(f => f.name).join(', ')}</span> : null}</li>)}</ol>
          {row.more && <p className="text-xs text-ink/60">Les 50 événements les plus récents sont affichés.</p>}
        </li>)}</ul>}
      {lot.truncated && <p className="text-xs text-ink/60">Ce lot a trop d’éléments : une partie seulement figure dans ce bilan.</p>}
    </Card>; })}
  </div>;
}
