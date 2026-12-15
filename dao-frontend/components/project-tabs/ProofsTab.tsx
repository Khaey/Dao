'use client';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { AlertTriangle, Camera, ChevronDown, ClipboardCheck, FileText, Layers } from 'lucide-react';
import SiteExecutionJournal, { type JournalSnapshot } from '../SiteExecutionJournal';
import ProofThumb from '../dashboard/ProofThumb';
import { Card } from '../ui';
import { secondaryAction } from '../../app/app/projects/_components/ProjectUi';
import type { ProjectDetailContext } from './context';

// #619 maquette Preuves : quatre compteurs, filtres, grille de justificatifs, puis « Contrôles, réserves et situations ».
// Le carnet, l'historique d'exécution et les documents (fonctions historiques) restent accessibles, repliés en bas de page.
type ProofCard = { key: string; level: 'attached' | 'declared'; title: string; meta: string; at: string; documentId?: string; mime?: string };
type Filter = 'all' | 'attached' | 'declared';
const shortDate = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit' }).format(d); };
const daysSince = (iso: string): number | null => { const t = Date.parse(iso); return Number.isFinite(t) ? Math.max(0, Math.floor((Date.now() - t) / 86_400_000)) : null; };
const sectionOf: Record<string, string> = { reserves: 'planning', situations: 'planning' };
const plural = (n: number, one: string, many: string) => (n > 1 ? many : one);

export function buildProofCards(snapshot: JournalSnapshot | null): ProofCard[] {
  if (!snapshot) return [];
  const lots = new Map(snapshot.lots.map(lot => [lot.award_item_id, lot.title]));
  const cards: ProofCard[] = [];
  for (const event of snapshot.events) {
    if (event.kind === 'milestone') continue;
    const lot = lots.get(event.award_item_id) ?? 'Lot';
    const when = event.work_date || event.created_at;
    const meta = [lot, shortDate(when)].filter(Boolean).join(' · ');
    if (event.evidence.length === 0) {
      cards.push({ key: `declared-${event.id}`, level: 'declared', title: event.title || event.note || (event.kind === 'progress' ? `Avancement déclaré${event.percent != null ? ` : ${event.percent} %` : ''}` : 'Intervention déclarée'), meta, at: when });
      continue;
    }
    for (const proof of event.evidence) cards.push({ key: `${event.id}-${proof.document_id}`, level: 'attached', title: proof.name, meta, at: when, documentId: proof.document_id, mime: proof.mime_type });
  }
  return cards.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export default function ProofsTab({ ctx }: { ctx: ProjectDetailContext }) {
  const { documents, id, publishedLike, selectTab, trackedDecisions, userId } = ctx;
  const [snapshot, setSnapshot] = useState<JournalSnapshot | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const onLoaded = useCallback((next: JournalSnapshot | null) => setSnapshot(next), []);
  const cards = useMemo(() => buildProofCards(snapshot), [snapshot]);
  const attached = cards.filter(card => card.level === 'attached').length;
  const declared = cards.length - attached;
  const shown = cards.filter(card => filter === 'all' || card.level === filter);
  const ready = trackedDecisions.status === 'ready' && trackedDecisions.view !== null;
  const reserves = ready ? trackedDecisions.view!.byKind.reserve?.total ?? 0 : null;
  const situations = ready ? trackedDecisions.view!.byKind.situation?.total ?? 0 : null;
  const follow = (trackedDecisions.view?.items ?? []).filter(item => item.kind === 'reserve' || item.kind === 'situation');
  const pills: [Filter, string, number][] = [['all', 'Tous', cards.length], ['attached', 'Justificatif joint', attached], ['declared', 'Déclaré', declared]];
  const tile = (icon: ReactNode, value: string, label: string) => <div className="flex items-center gap-2.5 rounded-panel border border-[#e7ded2] bg-[#fbf8f4] px-3 py-3 min-[701px]:gap-4 min-[701px]:px-[18px] min-[701px]:py-[18px]"><span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-vif/15 text-vif min-[701px]:h-11 min-[701px]:w-11">{icon}</span><div><p className="text-[24px] font-bold leading-none tabular-nums text-ink min-[701px]:text-[32px]" data-testid="proof-tile-value">{value}</p><p className="mt-1 text-xs text-black/60 min-[701px]:text-sm">{label}</p></div></div>;
  return (
    <div className="space-y-3 lg:space-y-[14px]">
      <div className="grid grid-cols-2 gap-2.5 min-[701px]:grid-cols-4 lg:gap-[14px]" data-testid="proof-tiles">
        {tile(<Camera size={20} />, String(attached), plural(attached, 'justificatif joint', 'justificatifs joints'))}
        {tile(<AlertTriangle size={20} />, String(declared), plural(declared, 'déclaré sans justificatif', 'déclarés sans justificatif'))}
        {tile(<ClipboardCheck size={20} />, reserves === null ? '—' : String(reserves), plural(reserves ?? 0, 'réserve ouverte', 'réserves ouvertes'))}
        {tile(<Layers size={20} />, situations === null ? '—' : String(situations), plural(situations ?? 0, 'situation de travaux', 'situations de travaux'))}
      </div>
      <section aria-label="Justificatifs" data-testid="proof-gallery" className="rounded-panel border border-[#e7ded2] bg-[#fbf8f4] p-3.5 min-[701px]:px-5 min-[701px]:py-[18px]">
        <div className="flex flex-wrap gap-2">{pills.map(([key, label, count]) => <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)} className={`rounded-full border px-3.5 py-1.5 text-sm ${filter === key ? 'border-vif bg-vif font-semibold text-white' : 'border-[#e7ded2] bg-white font-medium text-ink'}`}>{label} <span className={filter === key ? 'text-white/90' : 'text-ink/60'}>{count}</span></button>)}</div>
        {shown.length === 0
          ? <p className="py-6 text-center text-sm text-ink/60">{snapshot === null ? 'Chargement des preuves…' : cards.length === 0 ? 'Aucune preuve pour le moment.' : 'Aucune preuve pour ce filtre.'}</p>
          : <ul className="mt-3 grid grid-cols-2 gap-2.5 min-[701px]:grid-cols-3 lg:grid-cols-4 lg:gap-3">{shown.map(card => <li key={card.key} data-testid="proof-card" className="overflow-hidden rounded-[10px] border border-[#e7ded2] bg-white">
            {card.documentId ? <ProofThumb documentId={card.documentId} mime={card.mime ?? ''} name={card.title} /> : <div aria-hidden="true" className="flex h-[100px] w-full items-center justify-center bg-sand text-xs font-semibold text-black/50 sm:h-[130px]">Déclaration</div>}
            <div className="p-2.5 text-sm"><p className="line-clamp-2 font-bold text-ink">{card.title}</p><p className="mt-0.5 truncate text-xs text-black/60">{card.meta}</p><span className={`mt-1.5 inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${card.level === 'attached' ? 'bg-emerald-700 text-white' : 'bg-sand text-ink/75'}`}>{card.level === 'attached' ? 'Justificatif joint' : 'Déclaré'}</span></div>
          </li>)}</ul>}
      </section>
      <section aria-labelledby="proof-follow-title" className="rounded-panel border border-[#e7ded2] bg-[#fbf8f4] p-3.5 min-[701px]:px-5 min-[701px]:py-[18px]">
        <div className="flex items-baseline justify-between gap-3"><h2 id="proof-follow-title" className="text-xl font-bold text-ink">Contrôles, réserves et situations</h2>{publishedLike && <Link href={`/app/native-execution/${id}`} className="shrink-0 text-sm font-semibold text-teal hover:underline">Suivi détaillé →</Link>}</div>
        {follow.length > 0
          ? <ul className="mt-2">{follow.map(item => { const days = daysSince(item.since); return <li key={`${item.kind}-${item.id}`} className="flex items-center justify-between gap-3 border-b border-[#e7ded2] py-3 last:border-b-0"><div className="min-w-0"><p className="font-bold text-ink">{item.title}</p><p className="text-xs text-black/60">{item.kind === 'reserve' ? `Réserve ouverte${days !== null ? ` depuis ${days} j` : ''}` : 'Situation de travaux à valider'}{item.detail ? ` · ${item.detail}` : ''}</p></div><Link href={`/app/native-execution/${id}?section=${sectionOf[item.target] ?? 'planning'}`} className="shrink-0 whitespace-nowrap text-sm font-bold text-teal hover:underline">Ouvrir →</Link></li>; })}</ul>
          : <p className="mt-2 text-sm text-black/60">{ready ? 'Aucune réserve ni situation en attente.' : 'Chargement…'}</p>}
      </section>
      <details data-testid="proof-journal" className="group rounded-panel border border-[#e7ded2] bg-[#fbf8f4] p-3.5 min-[701px]:px-5 min-[701px]:py-[18px]">
        <summary className="flex min-h-8 cursor-pointer list-none items-center justify-between gap-3 text-base font-bold text-ink"><span>Carnet de chantier, historique d’exécution et documents</span><ChevronDown size={18} aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-180" /></summary>
        <div className="mt-4 space-y-4">
          <SiteExecutionJournal projectId={id} userId={userId} documents={documents} onLoaded={onLoaded} />
          <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6"><div className="min-w-0"><h3 className="text-base font-bold text-ink">Documents du chantier</h3><p className="mt-1 text-sm text-ink/65">{documents.length ? `${documents.length} document${documents.length > 1 ? 's' : ''} accessible${documents.length > 1 ? 's' : ''} : plans, photos, procès-verbaux et versions.` : 'Aucun document accessible pour l’instant.'}</p></div><button type="button" className={secondaryAction} onClick={() => selectTab('documents')}><FileText size={16} aria-hidden="true" />Voir tous les documents</button></Card>
        </div>
      </details>
    </div>
  );
}
