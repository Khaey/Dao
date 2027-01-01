'use client';

import { tunisDay } from '../lib/tunis-day';
import { timedFetch } from '../lib/timed-fetch';
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CalendarDays, Check, ChevronDown, ClipboardCheck, FileText, Hammer, History, Milestone, RefreshCw } from 'lucide-react';
import { supabaseBrowser } from '../lib/supabase-browser';
import ProofLevelBadge from './ProofLevelBadge';
import { Badge, Card, Input, SectionHeading } from './ui';
import { cn } from '../lib/utils';
import { fieldClass, primaryAction, secondaryAction } from '../app/app/projects/_components/ProjectUi';

type Quantity = { quote_line_id?: string | null; unit?: string | null; executed_quantity_milli: number; reference_quantity_milli?: number | null; ratio_percent?: number | null };
type SubLot = { id: string; node_key?: string; position?: number; title: string; scope?: string | null; latest_progress?: { status: string; percent: number; created_at?: string } | null; quantities?: Quantity[] };
type SiteLot = { award_item_id: string; request_id: string; title: string; trade_id?: string | null; can_write: boolean; latest_progress?: { status: string; percent: number; official_percent?: number; agreement_status?: string } | null; sub_lots?: SubLot[] };
type Evidence = { document_id: string; name: string; mime_type: string; created_at: string };
type Observation = { id: string; created_at: string; outcome: 'acknowledged' | 'disputed' | 'technical_validated' | 'question' | 'progress_confirmed' | 'evidence_requested'; reason?: string | null };
type SiteEvent = { id: string; created_at: string; award_item_id: string; actor_id: string; kind: 'progress' | 'intervention' | 'milestone'; milestone_key?: string | null; status?: string | null; percent?: number | null; official_percent?: number | null; agreement_status?: string; is_current_progress?: boolean; work_date?: string | null; title?: string | null; target_date?: string | null; note?: string | null; evidence: Evidence[]; observations: Observation[]; bid_sub_lot_id?: string | null; sub_lot?: { id: string; title: string } | null; quantity?: { executed_quantity_milli: number; unit?: string | null; designation?: string | null; reference_quantity_milli?: number | null } | null };
type Snapshot = { project_id: string; can_observe: boolean; lots: SiteLot[]; events: SiteEvent[]; next_cursor: string | null };
type ProjectDocument = { id: string; owner_id: string; original_name: string; status: string; share_scope: string };

function progressSelection(lots: SiteLot[], lot: string, subLot = '') {
  const item = lots.find(row => row.award_item_id === lot);
  const latest = subLot
    ? item?.sub_lots?.find(row => row.id === subLot)?.latest_progress
    : item?.latest_progress;
  return { lot, subLot, status: latest?.status ?? 'in_progress', percent: String(latest?.percent ?? 0) };
}

const progressLabels: Record<string, string> = { not_started: 'Non commencé', in_progress: 'En cours', completed: 'Terminé' };
const milestoneLabels: Record<string, string> = { planned: 'Planifié', in_progress: 'En cours', completed: 'Terminé', cancelled: 'Annulé' };
const observationLabels: Record<Observation['outcome'], string> = { acknowledged: 'Prise de connaissance Client', disputed: 'Avancement contesté par le Client', technical_validated: 'Étape confirmée techniquement par le Client', question: 'Question du Client', progress_confirmed: 'Avancement confirmé par le Client', evidence_requested: 'Justificatifs demandés par le Client' };
const agreementLabels: Record<string, string> = { not_started: 'aucune déclaration', pending: 'en attente du Client', confirmed: 'confirmé par le Client', contested: 'contesté par le Client', evidence_requested: 'justificatifs demandés' };
// Quantities travel in milli-units (DEV 2 #345 A2): display with up to 3 decimals, never summed across units.
const formatQuantity = (milli: number, unit?: string | null) => `${new Intl.NumberFormat('fr-TN', { maximumFractionDigits: 3 }).format(milli / 1000)}${unit ? ` ${unit}` : ''}`;
const quantityText = (row: Quantity) => row.reference_quantity_milli ? `${formatQuantity(row.executed_quantity_milli, row.unit)} sur ${formatQuantity(row.reference_quantity_milli, row.unit)}${row.ratio_percent != null ? ` · ${new Intl.NumberFormat('fr-TN', { maximumFractionDigits: 1 }).format(row.ratio_percent)} %` : ''}` : `${formatQuantity(row.executed_quantity_milli, row.unit)} déclarés`;
function weekStart(value: string) {
  const day = value.length === 10 ? value : tunisDay(new Date(value));
  const monday = new Date(day + 'T00:00:00Z');
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  return monday;
}
const formatDate = (value?: string | null) => value ? new Intl.DateTimeFormat('fr-TN', { dateStyle: 'medium' }).format(new Date(value)) : 'À préciser';

async function siteApi<T>(path: string, method = 'GET', body?: Record<string, unknown>): Promise<T> {
  const { data } = await supabaseBrowser().auth.getSession();
  if (!data.session) throw new Error('Session expirée. Reconnectez-vous.');
  const response = await timedFetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session.access_token}` },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new SiteApiError(response.status, siteErrorMessage(response.status, payload.error));
  return payload.data;
}

class SiteApiError extends Error { constructor(readonly status: number, message: string) { super(message); } }

// Les messages techniques du serveur (en anglais) ne sont jamais montrés tels quels.
const knownSiteErrors: [RegExp, string][] = [
  [/idempotency key reused/i, 'Cet enregistrement a déjà été envoyé avec un autre contenu. Rechargez le carnet puis recommencez.'],
  [/invalid client observation/i, 'Le motif de la contestation doit contenir entre 3 et 1 000 caractères.'],
  [/execution cursor/i, 'La suite de l’historique n’a pas pu être chargée. Rechargez le carnet.'],
  [/active account required/i, 'Votre compte n’est pas actif. Contactez l’équipe D.A.O.'],
  [/evidence|document/i, 'Un justificatif choisi ne peut pas être joint : il doit être approuvé et partagé avec les membres du chantier.'],
];
function siteErrorMessage(status: number, raw?: unknown) {
  const text = typeof raw === 'string' ? raw : '';
  const known = knownSiteErrors.find(([pattern]) => pattern.test(text));
  if (known) return known[1];
  if (status === 401) return 'Session expirée. Reconnectez-vous.';
  if (status === 403) return 'Cette action est réservée au Client du chantier ou à l’Artisan titulaire du lot.';
  if (status === 404) return 'Cet élément du carnet est introuvable. Rechargez le carnet.';
  if (status === 400 || status === 409 || status === 422) return 'L’enregistrement n’a pas été accepté. Vérifiez les champs puis réessayez.';
  return 'Le carnet de chantier est momentanément indisponible. Réessayez dans un instant.';
}

function EvidencePicker({ documents, selected, onChange }: { documents: ProjectDocument[]; selected: string[]; onChange: (ids: string[]) => void }) {
  if (!documents.length) return <p className="rounded-xl bg-sand px-3.5 py-3 text-sm text-ink/65">Aucun justificatif approuvé et partagé ne peut être joint. Ajoutez-le d’abord dans l’onglet Documents.</p>;
  return <fieldset className="rounded-xl border border-black/[0.08] p-3"><legend className="px-1 text-sm font-semibold text-ink">Justificatifs privés — facultatif</legend><div className="mt-2 space-y-2">{documents.map(document => <label key={document.id} className="flex min-h-11 items-center gap-3 rounded-lg px-2 text-sm hover:bg-sand"><input type="checkbox" checked={selected.includes(document.id)} onChange={event => onChange(event.target.checked ? [...selected, document.id] : selected.filter(id => id !== document.id))} className="h-4 w-4 accent-teal" /><span className="min-w-0 break-all">{document.original_name}</span></label>)}</div></fieldset>;
}

export type JournalSnapshot = Snapshot;
export default function SiteExecutionJournal({ projectId, userId, documents, requestId, eventId, onLoaded }: { projectId: string; userId: string; documents: ProjectDocument[]; requestId?: string | null; eventId?: string | null; onLoaded?: (snapshot: Snapshot | null) => void }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true); const [loadingMore, setLoadingMore] = useState(false);
  const [saving, setSaving] = useState(false); const observationKeys = useRef<Record<string, string>>({}); const [error, setError] = useState(''); const [success, setSuccess] = useState('');
  const [progress, setProgress] = useState({ lot: '', subLot: '', status: 'in_progress', percent: '0', reason: '', documents: [] as string[] });
  const [view, setView] = useState<'timeline' | 'weekly'>('timeline');
  const [intervention, setIntervention] = useState({ lot: '', subLot: '', workDate: tunisDay(), percent: '', quantity: '', unit: '', note: '', documents: [] as string[] });
  const [milestone, setMilestone] = useState({ lot: '', title: '', targetDate: '', status: 'planned', note: '' });
  const [milestoneEdit, setMilestoneEdit] = useState<Record<string, { status: string; targetDate: string; note: string }>>({});
  const [observation, setObservation] = useState<Record<string, { outcome: string; reason: string }>>({});
  // Aucun accès au carnet (ex. Gestionnaire non affecté) : le bloc se masque au lieu d'afficher une erreur.
  const [noAccess, setNoAccess] = useState(false);

  const load = useCallback(async (cursor?: string | null, append = false) => {
    append ? setLoadingMore(true) : setLoading(true); setError('');
    try {
      const query = new URLSearchParams({ project_id: projectId, limit: '30' });
      if (cursor) query.set('before', cursor);
      const next = await siteApi<Snapshot>(`/api/projects/execution?${query}`);
      setSnapshot(previous => append && previous ? { ...next, events: [...previous.events, ...next.events] } : next);
      setNoAccess(false);
    } catch (exception: any) {
      if (!append && exception instanceof SiteApiError && exception.status === 403) setNoAccess(true);
      else setError(exception.message);
    }
    finally { append ? setLoadingMore(false) : setLoading(false); }
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { onLoaded?.(snapshot); }, [snapshot, onLoaded]);
  // Links from Works and notifications may point to a readable lot or an older
  // readable event. Continue through the existing access-scoped pages only.
  useEffect(() => {
    if (!requestId || !snapshot) return;
    const lot = snapshot.lots.find(item => item.request_id === requestId);
    if (!lot) return;
    setProgress(value => ({ ...value, ...progressSelection(snapshot.lots, lot.award_item_id) }));
  }, [requestId, snapshot]);
  useEffect(() => {
    if (!eventId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(eventId) || !snapshot || loadingMore) return;
    const requestedLot = requestId ? snapshot.lots.find(item => item.request_id === requestId) : null;
    if (requestId && !requestedLot) return;
    const event = snapshot.events.find(row => row.id === eventId);
    if (event) {
      if (event.kind === 'intervention' && (!requestedLot || event.award_item_id === requestedLot.award_item_id)) {
        document.getElementById(`journal-event-${eventId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    } else if (snapshot.next_cursor) {
      void load(snapshot.next_cursor, true);
    }
  }, [eventId, requestId, snapshot, loadingMore, load]);
  useEffect(() => {
    const lots = snapshot?.lots ?? [];
    const writable = lots.find(lot => lot.can_write)?.award_item_id ?? '';
    if (writable) {
      setProgress(value => value.lot ? value : { ...value, ...progressSelection(lots, writable) });
      setIntervention(value => value.lot ? value : { ...value, lot: writable });
      setMilestone(value => value.lot ? value : { ...value, lot: writable });
    }
  }, [snapshot?.lots]);

  const writableLots = snapshot?.lots.filter(lot => lot.can_write) ?? [];
  const evidenceDocuments = documents.filter(document => document.owner_id === userId && document.status === 'approved' && document.share_scope === 'project_members');
  const subLotsOf = (lot: string) => snapshot?.lots.find(item => item.award_item_id === lot)?.sub_lots ?? [];
  const weeks = useMemo(() => {
    const groups = new Map<string, { start: Date; rows: SiteEvent[] }>();
    for (const row of snapshot?.events ?? []) { const start = weekStart(row.work_date || row.created_at); const key = start.toISOString(); if (!groups.has(key)) groups.set(key, { start, rows: [] }); groups.get(key)!.rows.push(row); }
    return [...groups.values()].sort((a, b) => b.start.getTime() - a.start.getTime());
  }, [snapshot?.events]);
  const lotNames = useMemo(() => new Map((snapshot?.lots ?? []).map(lot => [lot.award_item_id, lot.title])), [snapshot?.lots]);
  async function mutate(method: string, body: Record<string, unknown>, message: string) {
    setSaving(true); setError(''); setSuccess('');
    try { await siteApi('/api/projects/execution', method, { ...body, idempotency_key: crypto.randomUUID() }); setSuccess(message); await load(); }
    catch (exception: any) { setError(exception.message); }
    finally { setSaving(false); }
  }
  async function saveProgress(event: FormEvent) { event.preventDefault(); await mutate('POST', { kind: 'progress', award_item_id: progress.lot, ...(progress.subLot ? { bid_sub_lot_id: progress.subLot } : {}), status: progress.status, percent: Number(progress.percent), reason: progress.reason, document_ids: progress.documents }, 'Avancement du lot ajouté à l’historique.'); }
  async function saveIntervention(event: FormEvent) {
    event.preventDefault();
    const quantity = intervention.quantity.trim() === '' ? null : Math.round(Number(intervention.quantity.replace(',', '.')) * 1000);
    if (quantity != null && (!Number.isSafeInteger(quantity) || quantity < 1)) { setError('La quantité exécutée doit être un nombre positif (3 décimales au plus).'); return; }
    if (quantity != null && !intervention.unit.trim()) { setError('Précisez l’unité de la quantité exécutée (m², ml, u…).'); return; }
    await mutate('POST', { kind: 'intervention', award_item_id: intervention.lot, ...(intervention.subLot ? { bid_sub_lot_id: intervention.subLot } : {}), work_date: intervention.workDate, note: intervention.note, percent: intervention.percent === '' ? null : Number(intervention.percent), ...(quantity != null ? { executed_quantity_milli: quantity, quantity_unit: intervention.unit.trim() } : {}), document_ids: intervention.documents }, 'Intervention ajoutée au journal.');
  }
  async function saveMilestone(event: FormEvent) { event.preventDefault(); await mutate('POST', { kind: 'milestone', award_item_id: milestone.lot, title: milestone.title, target_date: milestone.targetDate || null, status: milestone.status, note: milestone.note || null }, 'Jalon technique ajouté.'); }
  async function updateMilestone(event: FormEvent, row: SiteEvent) { event.preventDefault(); const value = milestoneEdit[row.milestone_key!] ?? { status: row.status ?? 'planned', targetDate: row.target_date ?? '', note: '' }; await mutate('PATCH', { milestone_key: row.milestone_key, target_date: value.targetDate || null, status: value.status, note: value.note || null }, 'Nouvel état du jalon ajouté à l’historique.'); }
  async function saveObservation(event: FormEvent, row: SiteEvent) {
    event.preventDefault(); const value = observation[row.id] ?? { outcome: 'acknowledged', reason: '' };
    setSaving(true); setError(''); setSuccess('');
    const commandKey = `${row.id}:${value.outcome}:${value.reason}`;
    try { await siteApi('/api/projects/execution/observations', 'POST', { event_id: row.id, outcome: value.outcome, reason: value.reason || null, idempotency_key: observationKeys.current[commandKey] ??= crypto.randomUUID() }); setSuccess(value.outcome === 'progress_confirmed' ? 'Avancement confirmé. Le pourcentage officiel est mis à jour.' : value.outcome === 'evidence_requested' ? 'Justificatifs demandés à l’Artisan.' : value.outcome === 'disputed' ? 'Contestation enregistrée avec son motif.' : value.outcome === 'technical_validated' ? 'Confirmation technique enregistrée. Elle ne vaut ni réception, ni paiement.' : 'Prise de connaissance enregistrée.'); await load(); }
    catch (exception: any) { setError(exception.message); } finally { setSaving(false); }
  }

  const renderEvent = (row: SiteEvent) => <li id={`journal-event-${row.id}`} key={row.id} className="rounded-xl border border-black/[0.07] p-4 sm:p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-teal">{row.kind === 'progress' ? 'Avancement' : row.kind === 'intervention' ? 'Intervention' : 'Jalon technique'}{row.sub_lot ? ` · ${row.sub_lot.title}` : ''}</p><h3 className="mt-1 break-words font-bold">{row.title || lotNames.get(row.award_item_id) || 'Lot attribué'}</h3></div><div className="flex flex-col items-end gap-1.5"><time className="text-xs text-ink/60" dateTime={row.created_at}>{formatDate(row.created_at)}</time><ProofLevelBadge evidenceCount={row.evidence.length} observations={row.observations.map(item => item.outcome)} /></div></div><div className="mt-3 space-y-2 text-sm text-ink/75">{row.status && <p><strong>État :</strong> {row.kind === 'milestone' ? milestoneLabels[row.status] : progressLabels[row.status]}</p>}{row.percent != null && <><p><strong>Avancement officiel :</strong> {row.official_percent ?? 0} %</p><p><strong>Progression déclarée :</strong> {row.percent} % · {agreementLabels[row.agreement_status ?? 'pending']}</p></>}{row.kind === 'intervention' && <p><strong>Date des travaux :</strong> {formatDate(row.work_date)}</p>}{row.quantity && <p><strong>Quantité exécutée :</strong> {formatQuantity(row.quantity.executed_quantity_milli, row.quantity.unit)}{row.quantity.designation ? ` — ${row.quantity.designation}` : ''}</p>}{row.kind === 'milestone' && <p className="flex items-center gap-1.5"><CalendarDays size={14} /><strong>Date cible :</strong> {formatDate(row.target_date)}</p>}{row.note && <p className="whitespace-pre-wrap break-words">{row.note}</p>}</div>{row.evidence.length > 0 && <ul className="mt-4 flex flex-wrap gap-2" aria-label="Justificatifs privés">{row.evidence.map(file => <li key={file.document_id}><Badge><FileText size={12} className="mr-1" />{file.name}</Badge></li>)}</ul>}{row.observations.length > 0 && <ul className="mt-4 space-y-2">{row.observations.map(item => <li key={item.id} className={cn('rounded-lg px-3 py-2 text-sm', item.outcome === 'disputed' ? 'bg-amber-50 text-amber-900' : 'bg-teal/[0.07] text-teal')}><strong>{observationLabels[item.outcome] ?? 'Observation Client'}</strong>{item.outcome === 'technical_validated' && <span className="block text-xs font-normal text-ink/60">Confirmation technique : ni réception, ni acceptation juridique, ni paiement.</span>}{item.reason && <span> — {item.reason}</span>}</li>)}</ul>}
          {row.kind === 'milestone' && row.milestone_key && !['completed', 'cancelled'].includes(row.status ?? '') && writableLots.some(lot => lot.award_item_id === row.award_item_id) && <details className="mt-4 rounded-lg bg-sand p-3"><summary className="cursor-pointer font-semibold">Mettre à jour ce jalon</summary><form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={event => void updateMilestone(event, row)}><label className="text-sm font-semibold">Nouvel état<select className={cn(fieldClass, 'mt-1')} value={(milestoneEdit[row.milestone_key]?.status ?? row.status) || 'planned'} onChange={event => setMilestoneEdit(values => ({ ...values, [row.milestone_key!]: { status: event.target.value, targetDate: values[row.milestone_key!]?.targetDate ?? row.target_date ?? '', note: values[row.milestone_key!]?.note ?? '' } }))}>{Object.entries(milestoneLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="text-sm font-semibold">Date cible<Input className="mt-1" type="date" value={milestoneEdit[row.milestone_key]?.targetDate ?? row.target_date ?? ''} onChange={event => setMilestoneEdit(values => ({ ...values, [row.milestone_key!]: { status: values[row.milestone_key!]?.status ?? row.status ?? 'planned', targetDate: event.target.value, note: values[row.milestone_key!]?.note ?? '' } }))} /></label><label className="text-sm font-semibold sm:col-span-2">Note<textarea className={cn(fieldClass, 'mt-1 min-h-20')} value={milestoneEdit[row.milestone_key]?.note ?? ''} onChange={event => setMilestoneEdit(values => ({ ...values, [row.milestone_key!]: { status: values[row.milestone_key!]?.status ?? row.status ?? 'planned', targetDate: values[row.milestone_key!]?.targetDate ?? row.target_date ?? '', note: event.target.value } }))} /></label><button className={cn(secondaryAction, 'sm:w-fit')} disabled={saving}>Ajouter le nouvel état</button></form></details>}
          {snapshot?.can_observe && (row.kind !== 'progress' || row.is_current_progress) && <details className="mt-4 rounded-lg bg-sand p-3"><summary className="cursor-pointer font-semibold">{row.kind === 'progress' ? 'Décision du Client sur cet avancement' : 'Ajouter une observation Client'}</summary><form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={event => void saveObservation(event, row)}><label className="text-sm font-semibold">Retour<select className={cn(fieldClass, 'mt-1')} value={observation[row.id]?.outcome ?? 'acknowledged'} onChange={event => setObservation(values => ({ ...values, [row.id]: { outcome: event.target.value, reason: values[row.id]?.reason ?? '' } }))}><option value="acknowledged">J’ai consulté</option><option value="disputed">Je conteste</option>{row.kind === 'progress' && <><option value="evidence_requested">Demander des justificatifs</option><option value="progress_confirmed">Confirmer cet avancement</option></>}{row.kind !== 'progress' && <option value="technical_validated">Je confirme cette étape techniquement</option>}</select></label>{observation[row.id]?.outcome === 'progress_confirmed' && <p className="text-xs text-ink/65 sm:col-span-2">Cette décision confirme uniquement ce pourcentage déclaré. Elle ne vaut ni réception, ni paiement, ni clôture.</p>}{observation[row.id]?.outcome === 'evidence_requested' && <p className="text-xs text-ink/65 sm:col-span-2">L’Artisan pourra corriger sa déclaration et joindre les justificatifs demandés.</p>}{observation[row.id]?.outcome === 'technical_validated' && <p className="text-xs text-ink/65 sm:col-span-2">Cette confirmation porte sur l’étape déclarée. Elle ne vaut ni réception des travaux, ni acceptation juridique, ni autorisation de paiement. Vous pouvez ajouter une réserve.</p>}<label className="text-sm font-semibold sm:col-span-2">{observation[row.id]?.outcome === 'technical_validated' ? 'Réserve — facultative' : `Motif ${['disputed','evidence_requested'].includes(observation[row.id]?.outcome ?? '') ? '— obligatoire' : '— facultatif'}`}<textarea className={cn(fieldClass, 'mt-1 min-h-20')} minLength={['disputed','evidence_requested'].includes(observation[row.id]?.outcome ?? '') ? 3 : undefined} maxLength={1000} required={['disputed','evidence_requested'].includes(observation[row.id]?.outcome ?? '')} value={observation[row.id]?.reason ?? ''} onChange={event => setObservation(values => ({ ...values, [row.id]: { outcome: values[row.id]?.outcome ?? 'acknowledged', reason: event.target.value } }))} /></label><button className={cn(secondaryAction, 'sm:w-fit')} disabled={saving}>Enregistrer le retour</button></form></details>}
        </li>;

  if (loading) return <Card className="p-5 sm:p-6" aria-busy="true"><span className="sr-only">Chargement du carnet de chantier…</span><div className="h-6 w-52 animate-pulse rounded bg-ink/[0.08]" /><div className="mt-3 h-4 w-4/5 animate-pulse rounded bg-ink/[0.05]" /><div className="mt-6 grid gap-3 md:grid-cols-2">{[0, 1].map(item => <div key={item} className="h-28 animate-pulse rounded-xl bg-sand" />)}</div></Card>;
  if (!snapshot && noAccess) return null;
  if (!snapshot) return <Card className="p-5 sm:p-6"><div className="rounded-xl border border-red-200 bg-red-50 p-4"><p className="flex items-start gap-2 font-semibold text-red-800"><AlertCircle size={18} className="mt-0.5 shrink-0" />Carnet de chantier indisponible</p><p className="mt-1 text-sm text-red-700">{error || 'Votre accès au carnet n’a pas pu être confirmé.'}</p><button type="button" className={cn(secondaryAction, 'mt-4')} onClick={() => void load()}><RefreshCw size={15} />Réessayer</button></div></Card>;

  return <div className="space-y-4">
    <Card className="p-5 sm:p-6"><SectionHeading eyebrow="Après attribution" title="Carnet de chantier" description="Suivi déclaratif par lot attribué. Une progression à 100 % ne vaut ni réception, ni acceptation des travaux, ni paiement." />
      {snapshot.lots.length === 0 ? <div className="mt-6 rounded-xl border border-dashed border-black/15 px-5 py-9 text-center"><Hammer className="mx-auto text-ink/45" aria-hidden="true" /><p className="mt-3 font-semibold">Aucun lot attribué accessible</p><p className="mx-auto mt-1 max-w-lg text-sm text-ink/65">Le carnet s’ouvre dès qu’un lot est activement attribué : le Client et l’Artisan titulaire y suivent l’exécution.</p></div>
        : <div className="mt-6"><div className="hidden grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_3.5rem_minmax(0,1.1fr)] gap-x-4 border-b border-deck-line pb-2 text-[13px] font-medium text-ink/55 md:grid"><span>Lot</span><span>Avancement</span><span className="text-right">%</span><span>État</span></div>
          <ul>{snapshot.lots.map(lot => { const percent = Math.min(100, lot.latest_progress?.official_percent ?? 0); const declared = lot.latest_progress?.percent; return <li key={lot.award_item_id} className="border-b border-deck-line px-1"><div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 py-3 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_3.5rem_minmax(0,1.1fr)] md:gap-x-4"><div className="min-w-0"><p className="break-words font-bold text-ink">{lot.title}</p><p className="text-xs text-ink/60">Lot effectivement attribué{lot.can_write && <> · <span className="font-semibold text-teal">Votre lot</span></>}</p>{declared != null && <p className="text-xs text-ink/65">Dernière déclaration : {declared} % · {agreementLabels[lot.latest_progress?.agreement_status ?? 'pending']}</p>}</div><p className="text-right text-base font-bold tabular-nums text-ink md:order-3">{percent} %</p><div className="col-span-2 md:order-2 md:col-span-1"><div className="h-2 w-full overflow-hidden rounded-full bg-[#e6ded3]" role="progressbar" aria-label={`Avancement ${lot.title}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><span className="block h-full rounded-full bg-vif" style={{ width: `${percent}%` }} /></div></div><div className="col-span-2 md:order-4 md:col-span-1"><span className="inline-block whitespace-nowrap rounded-pill border border-deck-line px-2.5 py-0.5 text-xs font-semibold text-ink/75">{progressLabels[lot.latest_progress?.status ?? 'not_started']}</span></div></div>{(lot.sub_lots ?? []).length > 0 && <div className="pb-3"><SubLotList subLots={lot.sub_lots!} /></div>}</li>; })}</ul></div>}
    </Card>

    {writableLots.length === 0 && !snapshot.can_observe && snapshot.lots.length > 0 && <p className="rounded-xl bg-sand px-4 py-3 text-sm text-ink/65">Lecture seule : l’Artisan titulaire déclare l’avancement et le Client donne ses retours. Les justificatifs privés restent réservés aux membres du chantier.</p>}

    {writableLots.length > 0 && <Card className="p-5 sm:p-6"><SectionHeading title="Ajouter au carnet" description="Chaque enregistrement est daté par le serveur et reste dans l’historique." />
      <div className="mt-5 space-y-3">
        <details className="rounded-xl border border-black/[0.08] p-4"><summary className="flex min-h-8 cursor-pointer list-none items-center justify-between gap-3 font-semibold"><span className="flex items-center gap-2"><ClipboardCheck size={17} className="text-teal" />Déclarer un avancement</span><ChevronDown size={16} /></summary><form onSubmit={saveProgress} className="mt-5 grid gap-4 sm:grid-cols-2"><LotSelect lots={writableLots} value={progress.lot} onChange={lot => setProgress(value => ({ ...value, ...progressSelection(writableLots, lot) }))} />{subLotsOf(progress.lot).length > 0 && <SubLotSelect subLots={subLotsOf(progress.lot)} value={progress.subLot} onChange={subLot => setProgress(value => ({ ...value, ...progressSelection(writableLots, value.lot, subLot) }))} />}<label className="text-sm font-semibold">État<select className={cn(fieldClass, 'mt-2')} value={progress.status} onChange={event => setProgress(value => ({ ...value, status: event.target.value }))}>{Object.entries(progressLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="text-sm font-semibold">Progression déclarée (%)<Input className="mt-2" type="number" min="0" max="100" value={progress.percent} onChange={event => setProgress(value => ({ ...value, percent: event.target.value }))} required /></label><label className="text-sm font-semibold sm:col-span-2">Justification<textarea className={cn(fieldClass, 'mt-2 min-h-24 resize-y')} minLength={3} maxLength={1000} value={progress.reason} onChange={event => setProgress(value => ({ ...value, reason: event.target.value }))} required /></label><div className="sm:col-span-2"><EvidencePicker documents={evidenceDocuments} selected={progress.documents} onChange={documents => setProgress(value => ({ ...value, documents }))} /></div><button className={cn(primaryAction, 'sm:col-span-2 sm:w-fit')} disabled={saving}>{saving ? 'Enregistrement…' : 'Ajouter l’avancement'}</button></form></details>
        <details className="rounded-xl border border-black/[0.08] p-4"><summary className="flex min-h-8 cursor-pointer list-none items-center justify-between gap-3 font-semibold"><span className="flex items-center gap-2"><Hammer size={17} className="text-teal" />Consigner une intervention</span><ChevronDown size={16} /></summary><form onSubmit={saveIntervention} className="mt-5 grid gap-4 sm:grid-cols-2"><LotSelect lots={writableLots} value={intervention.lot} onChange={lot => setIntervention(value => ({ ...value, lot, subLot: '' }))} />{subLotsOf(intervention.lot).length > 0 && <SubLotSelect subLots={subLotsOf(intervention.lot)} value={intervention.subLot} onChange={subLot => setIntervention(value => ({ ...value, subLot }))} />}<label className="text-sm font-semibold">Date des travaux<Input className="mt-2" type="date" value={intervention.workDate} onChange={event => setIntervention(value => ({ ...value, workDate: event.target.value }))} required /></label><label className="text-sm font-semibold">Progression après intervention — facultatif<Input className="mt-2" type="number" min="0" max="100" value={intervention.percent} onChange={event => setIntervention(value => ({ ...value, percent: event.target.value }))} /></label><fieldset className="grid gap-3 rounded-xl border border-black/[0.08] p-3 sm:col-span-2 sm:grid-cols-2"><legend className="px-1 text-sm font-semibold text-ink">Quantité exécutée — facultative</legend><label className="text-sm font-semibold">Quantité<Input className="mt-2" inputMode="decimal" placeholder="Ex. 12,5" value={intervention.quantity} onChange={event => setIntervention(value => ({ ...value, quantity: event.target.value }))} /></label><label className="text-sm font-semibold">Unité<Input className="mt-2" maxLength={20} placeholder="m², ml, u…" value={intervention.unit} onChange={event => setIntervention(value => ({ ...value, unit: event.target.value }))} /></label><p className="text-xs text-ink/60 sm:col-span-2">Déclarez seulement ce qui a été réalisé depuis la dernière intervention. Aucun cumul n’est fait entre unités différentes.</p></fieldset><label className="text-sm font-semibold sm:col-span-2">Rapport court<textarea className={cn(fieldClass, 'mt-2 min-h-28 resize-y')} minLength={3} maxLength={2000} value={intervention.note} onChange={event => setIntervention(value => ({ ...value, note: event.target.value }))} required /></label><div className="sm:col-span-2"><EvidencePicker documents={evidenceDocuments} selected={intervention.documents} onChange={documents => setIntervention(value => ({ ...value, documents }))} /></div><button className={cn(primaryAction, 'sm:col-span-2 sm:w-fit')} disabled={saving}>{saving ? 'Enregistrement…' : 'Ajouter l’intervention'}</button></form></details>
        <details className="rounded-xl border border-black/[0.08] p-4"><summary className="flex min-h-8 cursor-pointer list-none items-center justify-between gap-3 font-semibold"><span className="flex items-center gap-2"><Milestone size={17} className="text-teal" />Ajouter un jalon technique</span><ChevronDown size={16} /></summary><form onSubmit={saveMilestone} className="mt-5 grid gap-4 sm:grid-cols-2"><LotSelect lots={writableLots} value={milestone.lot} onChange={lot => setMilestone(value => ({ ...value, lot }))} /><label className="text-sm font-semibold">Titre<Input className="mt-2" maxLength={160} value={milestone.title} onChange={event => setMilestone(value => ({ ...value, title: event.target.value }))} required /></label><label className="text-sm font-semibold">Date cible — facultative<Input className="mt-2" type="date" value={milestone.targetDate} onChange={event => setMilestone(value => ({ ...value, targetDate: event.target.value }))} /></label><label className="text-sm font-semibold">État<select className={cn(fieldClass, 'mt-2')} value={milestone.status} onChange={event => setMilestone(value => ({ ...value, status: event.target.value }))}>{Object.entries(milestoneLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="text-sm font-semibold sm:col-span-2">Note — facultative<textarea className={cn(fieldClass, 'mt-2 min-h-20 resize-y')} maxLength={1000} value={milestone.note} onChange={event => setMilestone(value => ({ ...value, note: event.target.value }))} /></label><button className={cn(primaryAction, 'sm:col-span-2 sm:w-fit')} disabled={saving}>{saving ? 'Enregistrement…' : 'Ajouter le jalon'}</button></form></details>
      </div>
    </Card>}

    <Card className="p-5 sm:p-6"><SectionHeading title="Historique d’exécution" description="Déclarations, rapports, jalons et observations sont conservés sans écrasement." action={<Badge>{snapshot.events.length} événement{snapshot.events.length > 1 ? 's' : ''}</Badge>} />
      {error && <p role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"><AlertCircle size={16} className="mt-0.5 shrink-0" />{error}<button type="button" className="ml-auto font-semibold underline" onClick={() => void load()}>Réessayer</button></p>}
      {success && <p role="status" className="mt-4 flex items-start gap-2 rounded-xl border border-teal/20 bg-teal/[0.07] px-4 py-3 text-sm text-teal"><Check size={16} className="mt-0.5 shrink-0" />{success}</p>}
      {snapshot.events.length === 0 ? <div className="mt-6 rounded-xl bg-sand px-5 py-8 text-center"><History className="mx-auto text-ink/40" /><p className="mt-3 font-semibold">Aucune déclaration pour le moment.</p><p className="mt-1 text-sm text-ink/65">Le suivi global ci-dessus reste disponible et distinct du carnet par lot.</p></div>
        : <>
          <div role="radiogroup" aria-label="Présentation de l’historique" className="mt-5 inline-flex rounded-xl bg-sand p-1 text-sm font-semibold">{([['timeline', 'Chronologie'], ['weekly', 'Par semaine']] as const).map(([value, label]) => <button key={value} type="button" role="radio" aria-checked={view === value} onClick={() => setView(value)} className={cn('min-h-10 rounded-lg px-3', view === value ? 'bg-white text-teal shadow-sm' : 'text-ink/60')}>{label}</button>)}</div>
          {view === 'timeline' ? <ol className="mt-4 space-y-4">{snapshot.events.map(row => renderEvent(row))}</ol>
            : <div className="mt-4 space-y-6">{weeks.map(week => <section key={week.start.toISOString()} aria-label={`Semaine du ${week.start.toLocaleDateString('fr-TN', { dateStyle: 'medium', timeZone: 'Africa/Tunis' })}`}><h3 className="flex flex-wrap items-baseline justify-between gap-2 border-b border-black/5 pb-2 text-sm font-bold text-ink"><span>Semaine du {week.start.toLocaleDateString('fr-TN', { dateStyle: 'medium', timeZone: 'Africa/Tunis' })}</span><span className="text-xs font-medium text-ink/55">{week.rows.length} événement{week.rows.length > 1 ? 's' : ''}{week.rows.filter(row => row.quantity).length ? ` · ${week.rows.filter(row => row.quantity).length} quantité(s) déclarée(s)` : ''}</span></h3><ol className="mt-3 space-y-3">{week.rows.map(row => renderEvent(row))}</ol></section>)}</div>}
        </>}
      {snapshot.next_cursor && <button type="button" className={cn(secondaryAction, 'mt-5 w-full sm:w-auto')} disabled={loadingMore} onClick={() => void load(snapshot.next_cursor, true)}>{loadingMore ? 'Chargement…' : 'Afficher l’historique précédent'}</button>}
      <p className="mt-5 rounded-xl bg-sand px-4 py-3 text-xs leading-relaxed text-ink/65">Ce carnet n’est pas un procès-verbal de réception. Il ne modifie ni contrat, ni attribution, ni situation de paiement.</p>
    </Card>
  </div>;
}

function LotSelect({ lots, value, onChange }: { lots: SiteLot[]; value: string; onChange: (value: string) => void }) {
  return <label className="text-sm font-semibold">Lot attribué<select className={cn(fieldClass, 'mt-2')} value={value} onChange={event => onChange(event.target.value)} required>{lots.map(lot => <option key={lot.award_item_id} value={lot.award_item_id}>{lot.title}</option>)}</select></label>;
}

function SubLotSelect({ subLots, value, onChange }: { subLots: SubLot[]; value: string; onChange: (value: string) => void }) {
  return <label className="text-sm font-semibold">Sous-lot — facultatif<select className={cn(fieldClass, 'mt-2')} value={value} onChange={event => onChange(event.target.value)}><option value="">Lot entier</option>{subLots.map(sub => <option key={sub.id} value={sub.id}>{sub.title}</option>)}</select></label>;
}

/** Sub-lots of the awarded offer with their latest declared progress and per-unit quantities (never cross-unit sums). */
function SubLotList({ subLots }: { subLots: SubLot[] }) {
  return <ul className="mt-4 space-y-2 border-t border-black/5 pt-3" aria-label="Sous-lots de l’offre attribuée">{subLots.map(sub => <li key={sub.id} className="text-sm">
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5"><span className="min-w-0 break-words font-semibold text-ink">{sub.title}</span><span className="text-xs text-ink/65">{sub.latest_progress ? `${progressLabels[sub.latest_progress.status] ?? sub.latest_progress.status} · ${sub.latest_progress.percent} %` : 'Aucune déclaration'}</span></div>
    {(sub.quantities ?? []).map((row, index) => <p key={`${row.quote_line_id ?? 'free'}-${row.unit ?? ''}-${index}`} className="mt-0.5 text-xs tabular-nums text-ink/60">{quantityText(row)}</p>)}
  </li>)}</ul>;
}
