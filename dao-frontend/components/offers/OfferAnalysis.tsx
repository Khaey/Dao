'use client';
// Analyse D.A.O. pour le Client (#1012) : une aide à la discussion, jamais un jugement ni un choix à sa place.
import { useState } from 'react';
import { AlertTriangle, ArrowRight, Check, CheckCircle2, CircleHelp, Copy, ListChecks, Lock, MessageCircle, Ruler, Tag } from 'lucide-react';
import { projectApi } from '../../lib/collaboration';
import { addVat, COMMISSION_API, percentText, type Commission } from '../../lib/commission';
import { formatMillimes } from '../../lib/money';
import { analyseOffer, caughtUp, type Amount, type AnalysedWork, type AnalysisState, type Question, type Verdict, type WorkRange } from '../../lib/offer-analysis';
import { cn } from '../../lib/utils';
import { workItemKey } from '../work-items/workItemsApi';
import { ClientCommission } from '../commission/ClientCommission';
import { Primary } from '../payments/parts';
import SummaryTile, { summaryGrid } from '../project-tabs/SummaryTile';
import { Chips } from '../referential/DeckTools';
import { StatusBadge, type StatusTone } from '../ui/layout';
import type { ComparedOffer, ComparedWork } from './OfferComparison';

const grey = 'text-[#5E584F]', frame = 'space-y-3 rounded-tile border border-deck-line bg-white p-3 min-[701px]:p-4';
const bare = (value: number) => formatMillimes(value).replace(/\sTND$/, '');
const range = ({ low, high }: Amount) => low === high ? formatMillimes(low) : `${bare(low)} à ${formatMillimes(high)}`;
const VERDICT: Record<Verdict, [string, StatusTone]> = { in: ['Dans la fourchette', 'success'], high: ['Au-dessus', 'action'], low: ['En dessous', 'action'], missing: ['Sans prix', 'action'], no_range: ['Pas de prix D.A.O.', 'neutral'],
  tax: ['HT ou TTC ?', 'waiting'], supply: ['Matériaux ?', 'waiting'], labour: ['Pose seule', 'neutral'], delivery: ['Livraison en plus', 'neutral'] };

/** Les phrases ne disent jamais le prix D.A.O. ni celui d'un autre Artisan : elles partent telles quelles. */
export function questionText({ kind, labels, price, unit }: Question): string {
  const names = labels.join(', ');
  switch (kind) {
    case 'detail': return 'Pouvez-vous donner un prix pour chaque ouvrage ?';
    case 'tax': return 'Vos prix sont-ils HT ou TTC ?';
    case 'supply': return 'Vos prix comprennent-ils les matériaux ?';
    case 'missing': return `${names} : est-ce compris ? Sinon, quel est votre prix ?`;
    case 'delivery': return `${names} : combien coûte la livraison ?`;
    case 'high': return `${names} : que comprend votre prix de ${formatMillimes(price)} / ${unit} ?`;
    case 'low': return `${names} : votre prix de ${formatMillimes(price)} / ${unit} comprend-il tout ?`;
    case 'exclusions': return `Vous n’avez pas inclus : ${names}. Quel serait le prix ?`;
  }
}

/** La bande verte est la fourchette D.A.O., le trait est le prix de l'Artisan. */
function Gauge({ low, high, price }: { low: number; high: number; price: number }) {
  const span = Math.max(high - low, high * 0.1), min = low - span, max = high + span, at = (value: number) => Math.min(97, Math.max(3, ((value - min) / (max - min)) * 100));
  const mark = cn('absolute top-5 -translate-x-1/2 whitespace-nowrap text-xs tabular-nums', grey);
  return <span aria-hidden="true" dir="ltr" translate="no" className="relative block h-9 w-full"><span className="absolute inset-x-0 top-1 h-3 rounded-full bg-[#e6ded3]" /><span className="absolute top-1 h-3 bg-[#2E9E6B]" style={{ left: `${at(low)}%`, right: `${100 - at(high)}%` }} />
    <span className={cn('absolute top-0 h-5 w-1.5 -translate-x-1/2 rounded-full ring-2 ring-white', price > high || price < low ? 'bg-vif' : 'bg-ink')} style={{ left: `${at(price)}%` }} />
    {low === high ? <span className={mark} style={{ left: `${at(low)}%` }}>{bare(low)}</span> : <><span className={mark} style={{ left: `${at(low)}%` }}>{bare(low)}</span><span className={mark} style={{ left: `${at(high)}%` }}>{bare(high)}</span></>}</span>;
}

function WorkRow({ work }: { work: AnalysedWork }) {
  const [text, tone] = VERDICT[work.verdict], unit = work.unit ?? '', badge = <StatusBadge vivid tone={tone}>{text}</StatusBadge>;
  const onScale = work.range && work.ht != null && ['in', 'high', 'low'].includes(work.verdict);
  return <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 py-3 min-[701px]:grid-cols-[14rem_8rem_minmax(0,1fr)_10.5rem]">
    <span className="min-w-0 break-words text-sm font-semibold text-ink">{work.label}{work.quantityMilli != null && <span className={cn('block text-xs font-normal', grey)}><bdi>{`${work.quantityMilli / 1000} ${unit}`}</bdi></span>}</span>
    <span className="text-right text-sm font-bold tabular-nums text-ink">{work.ht == null ? <span className="max-[700px]:hidden">—</span> : <span className="whitespace-nowrap"><bdi>{formatMillimes(Math.round(work.ht / 100) * 100)}</bdi> / <bdi>{unit}</bdi></span>}<span className="mt-1 block font-normal min-[701px]:hidden">{badge}</span></span>
    {(onScale || work.range) && <span className="max-[700px]:col-span-2 max-[700px]:row-start-2">{onScale ? <Gauge low={work.range!.low} high={work.range!.high} price={work.ht!} /> : <span className={cn('text-[13px]', grey)}>{`Prix D.A.O. : ${range(work.range!)} / ${unit}`}</span>}</span>}
    <span className="text-right max-[700px]:hidden min-[701px]:col-start-4">{badge}</span></li>;
}

/** Message prêt : envoyé dans D.A.O. si l'Artisan y est joignable, sinon copié. */
function AskArtisan({ questions, lotTitle, projectId, contractorId, reachable }: { questions: string[]; lotTitle: string; projectId: string; contractorId: string; reachable: boolean }) {
  const [state, setState] = useState<'idle' | 'busy' | 'copied' | 'failed'>('idle'), [sent, setSent] = useState<string | null>(null), [error, setError] = useState(''), [key] = useState(() => crypto.randomUUID());
  const body = [`Bonjour, voici mes questions sur votre offre pour « ${lotTitle} » :`, ...questions.map(question => `- ${question}`)].join('\n');
  async function send() {
    setState('busy'); setError('');
    try { const id = await projectApi<string>('/api/messages/conversations', { project_id: projectId, contractor_id: contractorId }); await projectApi('/api/messages', { conversation_id: id, body, idempotency_key: key }); setSent(id); }
    catch (cause: any) { setError(cause?.message || 'Message non envoyé.'); }
    setState('idle');
  }
  async function copy() { try { await navigator.clipboard.writeText(body); setState('copied'); } catch { setState('failed'); } window.setTimeout(() => setState('idle'), 2500); }
  const link = 'mt-2 inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-teal hover:underline disabled:opacity-60';
  return <div className="rounded-field bg-deck-open p-3.5"><h4 className="flex items-center gap-2 text-sm font-bold text-ink"><CircleHelp size={18} aria-hidden="true" className="text-vif" />À demander à l’Artisan</h4>
    <ul className="mt-2 list-disc space-y-1.5 ps-5 text-sm text-ink marker:text-vif">{questions.map(question => <li key={question} className="break-words">{question}</li>)}</ul>
    {sent ? <p role="status" className="mt-2 flex flex-wrap items-center gap-x-3 text-sm text-ink"><span className="inline-flex items-center gap-1.5"><CheckCircle2 size={16} aria-hidden="true" className="text-deck-green" />Questions envoyées à l’Artisan.</span><a href={`/app/messages/${sent}`} className="inline-flex min-h-10 items-center font-semibold text-teal hover:underline">Voir la conversation</a></p>
      : reachable ? <button type="button" className={link} disabled={state === 'busy'} onClick={() => void send()}><MessageCircle size={16} aria-hidden="true" />{state === 'busy' ? 'Envoi…' : 'Envoyer à l’Artisan'}<ArrowRight size={15} aria-hidden="true" className="rtl:rotate-180" /></button>
      : <button type="button" className={link} onClick={() => void copy()}>{state === 'copied' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}<span aria-live="polite">{state === 'copied' ? 'Copié' : state === 'failed' ? 'Copie impossible' : 'Copier les questions'}</span></button>}
    {error && <p role="alert" className="mt-1 text-sm text-red-700">{error}</p>}</div>;
}

export type AnalysedOffer = ComparedOffer & { contractorId: string; exclusions: string | null };
export function OfferAnalysis({ lotTitle, projectId, offers, works, ranges, vatPercent, reachable }: { lotTitle: string; projectId: string; offers: AnalysedOffer[]; works: ComparedWork[]; ranges: WorkRange[]; vatPercent: number; reachable: string[] }) {
  const [chosen, setChosen] = useState('');
  const offer = offers.find(item => item.itemId === chosen) ?? offers[0];
  if (!offer || !works.some(work => ranges.some(item => item.workId === work.id))) return null;
  const result = analyseOffer(offer, offer.exclusions, offers, works, ranges, vatPercent), rival = caughtUp(offer, result, offers, works);
  const names = result.missing.map(work => work.label).join(', '), many = result.missing.length > 1, tax = result.tax === 'ttc' ? 'TTC' : 'HT';
  const questions = result.questions.map(questionText);
  return <section aria-label={`Analyse D.A.O. du lot ${lotTitle}`} data-testid="offer-analysis" className={frame}>
    <div className="flex flex-wrap items-center justify-between gap-3"><h4 className="text-lg font-bold text-ink">Analyse D.A.O.</h4>
      {offers.length > 1 && <Chips label="Offre analysée" value={offer.itemId} onChange={setChosen} options={offers.map(item => [item.itemId, `Offre ${item.number}`] as const)} />}</div>
    <div className={cn(summaryGrid, 'grid-cols-3', !result.lot !== !result.compared && 'grid-cols-2', !result.lot && !result.compared && 'grid-cols-1')}>
      <SummaryTile icon={<Tag size={20} />} label={result.probable ? 'Prix probable, avec les oublis' : 'Prix de l’offre'} value={result.probable ? range(result.probable) : formatMillimes(offer.priceMillimes)} />
      {result.lot && <SummaryTile icon={<Ruler size={20} />} label={result.lotWorks < works.length ? `Prix D.A.O. ${tax}, pour ${result.lotWorks} ouvrages sur ${works.length}` : `Prix D.A.O. ${tax} du lot`} value={range(result.lot)} />}
      {result.compared > 0 && <SummaryTile icon={<ListChecks size={20} />} label="Prix dans la fourchette" value={`${result.inside} sur ${result.compared}`} />}</div>
    {names && <div role="note" className="flex items-start gap-2.5 rounded-field border-l-4 border-deck-amber bg-[#FFF0C9] px-3.5 py-2.5 text-sm text-[#5c4400]"><AlertTriangle aria-hidden="true" size={18} className="mt-0.5 shrink-0" />
      <div><p className="font-semibold">{many ? `Sans prix dans cette offre : ${names}.` : `« ${names} » n’a pas de prix dans cette offre.`}</p>
        {result.added && <p>{`Comptez ${range(result.added)} ${tax} de plus.`}</p>}{rival && <p>{`L’Offre ${offer.number} peut donc coûter autant que l’Offre ${rival.number}.`}</p>}</div></div>}
    {result.detailed ? <div><div className="flex flex-wrap items-center justify-between gap-2 pb-1"><h5 className="text-sm font-bold text-ink">Prix par ouvrage</h5>
      {result.compared > 0 && <p className={cn('flex flex-wrap items-center gap-x-3 text-[13px]', grey)}><span className="flex items-center gap-1.5"><span className="h-2.5 w-5 rounded-full bg-[#2E9E6B]" />Fourchette D.A.O.</span><span className="flex items-center gap-1.5"><span className="h-4 w-1.5 rounded-full bg-ink" />Prix de l’Artisan</span></p>}</div>
      <ul className="divide-y divide-deck-line border-y border-deck-line">{result.works.map(work => <WorkRow key={work.id} work={work} />)}</ul></div>
      : <p className="text-sm text-ink">L’Artisan a donné un seul prix pour ce lot : il ne peut pas être comparé ouvrage par ouvrage.</p>}
    {questions.length > 0 && offer.contractorId && <AskArtisan key={offer.itemId} questions={questions} lotTitle={lotTitle} projectId={projectId} contractorId={offer.contractorId} reachable={reachable.includes(offer.contractorId)} />}
    <p className={cn('text-[13px]', grey)}>{result.trust === 'low' ? 'Prix indicatifs HT, matériaux compris, confiance faible.' : 'Prix indicatifs HT, matériaux compris, confiance moyenne.'} <span>Un écart peut s’expliquer par la qualité, l’accès ou la région.</span></p>
  </section>;
}

const GIVES = ['Chaque prix comparé à la fourchette D.A.O.', 'Les travaux oubliés et leur coût probable', 'Les questions à poser à chaque Artisan'];
/** Commission proposée et pas encore acceptée : dire simplement quand elle se paie, puis montrer les conditions. */
export function LockedAnalysis({ projectId, count, commission, onAccepted }: { projectId: string; count: number; commission: Commission | null; onAccepted: () => Promise<void> }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  if (!commission) return null;
  const fixed = commission.mode === 'fixed' ? formatMillimes(String(addVat(BigInt(commission.fixedMillimes ?? '0'), commission.vatBps).total)) : null, signed = Boolean(fixed && commission.contractSigned);
  async function accept(termsId: string) {
    setBusy(true); setError('');
    try { await projectApi(COMMISSION_API, { action: 'accept', termsId, projectId, idempotencyKey: workItemKey('commission-accept') }); await onAccepted(); }
    catch (cause: any) { setError(cause?.message || 'Opération refusée.'); }
    setBusy(false);
  }
  return <section aria-label="Analyse D.A.O." data-testid="offer-analysis-locked" className="space-y-3">
    <div className={cn(frame, 'grid items-center gap-5 space-y-0', !open && 'min-[701px]:grid-cols-[1fr_auto]')}><div className="space-y-3"><h3 className="text-lg font-bold text-ink">{count > 1 ? `Analyse D.A.O. de vos ${count} offres` : 'Analyse D.A.O. de votre offre'}</h3>
      <ul className="space-y-2 text-sm text-ink">{GIVES.map(text => <li key={text} className="flex gap-2"><CheckCircle2 size={18} aria-hidden="true" className="flex-none text-deck-green" />{text}</li>)}</ul></div>
      {!open && <div className="space-y-3 rounded-field bg-deck-open p-4 min-[701px]:w-80"><div><p className="text-lg font-bold leading-snug text-ink">{signed ? 'Contrat déjà signé : à payer après votre accord' : 'Rien à payer aujourd’hui'}</p>
        <p className="mt-1 text-sm text-ink/75">{signed ? `Commission de votre chantier : ${fixed}, TVA comprise.` : fixed ? `Ensuite, la commission de votre chantier : ${fixed} à la signature du contrat, TVA comprise.` : `Ensuite, la commission de votre chantier : ${percentText(commission.rateBps ?? 0).replace(' ', '\u00a0')}\u00a0HT de chaque paiement à l’Artisan.`}</p></div>
        <Primary type="button" onClick={() => setOpen(true)}><Lock size={16} aria-hidden="true" />Voir les conditions</Primary></div>}</div>
    {open && <ClientCommission commission={commission} busy={busy} onAct={body => { if (body.action === 'accept') void accept(body.termsId); }} />}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </section>;
}

/** Repère facultatif : une lecture refusée ou en panne laisse la comparaison telle quelle. */
export async function readAnalysis(read: () => PromiseLike<{ data: unknown; error: unknown }>, projectId: string): Promise<{ analysis: AnalysisState; commission: Commission | null }> {
  const off = { analysis: { state: 'off' } as AnalysisState, commission: null };
  try {
    const { data, error } = await read(), analysis = data as AnalysisState | null;
    if (error || !analysis || !['open', 'locked'].includes(analysis.state)) return off;
    return { analysis, commission: analysis.state === 'locked' ? await projectApi<Commission>(`${COMMISSION_API}?project_id=${encodeURIComponent(projectId)}`) : null };
  } catch { return off; }
}
