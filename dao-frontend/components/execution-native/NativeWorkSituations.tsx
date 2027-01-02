'use client';

import { primaryAction } from '../ui/primary-action';
import { timedFetch } from '../../lib/timed-fetch';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { NativeExecutionPlanDTO } from '../../../dao-backend/src/native-tracking/contract';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { useAuthenticatedUser } from '../../lib/use-authenticated-user';
import { cn } from '../../lib/utils';
import { Card, DataTable, SectionHeading, type DataColumn } from '../ui';
import { lotIcon } from '../ui/lot-icon';
import QuantityEvidencePanel from './QuantityEvidencePanel';
import { attachableInterventions, fromMilli, situationActions, situationEvent, situationStatus, sumMilli, toMilli, type JournalIntervention, type SituationAction, type SituationStatus } from './work-situation-model';

// The plan may carry project-level capabilities (P13 #453); absent fields fall back to the server-scoped workspace.
type Plan = NativeExecutionPlanDTO & Partial<{ canReadWorkSituations: boolean; canComment: boolean }>;
type Lot = NativeExecutionPlanDTO['lots'][number];
type Summary = { id: string; createdAt: string; contractorId: string; periodStart: string; periodEnd: string; status: SituationStatus; revision: number; lineCount: number };
type Line = { lineId: string; awardItemId: string; quoteLineId: string | null; label: string; quantityUnit: string; quantityReportedMilli: string; quantityValidatedMilli: string | null; sourceEventIds?: string[]; evidenceDocumentIds?: string[] };
type Statement = { lineId: string; previouslyValidatedMilli: string; currentValidatedMilli: string | null; cumulativeValidatedMilli: string | null };
type Detail = Summary & { lines: Line[]; technicalStatement: Statement[] };
type HistoryEvent = { id: string; createdAt: string; actorRole: string; revision: number; kind: string; statusAfter: SituationStatus; note: string | null; payload?: { suggestedLines?: Array<{ line_id?: string; lineId?: string; quantity_milli?: string; quantityValidatedMilli?: string }> } };
const milliSort = (value: string | null | undefined) => value == null ? null : Number(value);
type Page<T> = { items: T[]; hasMore: boolean; nextCursor: string | null };
type DraftLine = { lineId: string; awardItemId: string; quoteLineId: string; label: string; unit: string; quantity: string; sources: string[]; documents: string[] };
type EvidenceDocument = { id: string; original_name: string };
// Facultatif : interventions du carnet et justificatifs de l’Artisan, lus avec ses droits (API du carnet, RLS documents).
type Links = { events: JournalIntervention[]; documents: EvidenceDocument[]; truncated: boolean; nextCursor: string | null; journalUnavailable: boolean; documentsUnavailable: boolean };
type Editor = { mode: 'create' | 'save_draft'; situation: Detail | null; periodStart: string; periodEnd: string; lines: DraftLine[]; key: string };
type Pending = { action: SituationAction; key: string; note: string; quantities: Record<string, string> };

const field = 'mt-1 w-full rounded-field border border-deck-line bg-transparent px-3 py-2.5 text-sm text-ink';
const button = 'inline-flex min-h-10 items-center justify-center rounded-field border border-deck-line bg-transparent px-3.5 py-2.5 text-sm font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-50';
const primary = cn(button, 'border-vif font-bold', primaryAction);
const roles: Record<string, string> = { client: 'Client', contractor: 'Artisan', manager: 'Gestionnaire' };
const labels: Record<SituationAction, string> = {
  save_draft: 'Modifier le brouillon', submit: 'Soumettre au Client', start_review: 'Démarrer la revue', request_revision: 'Demander une correction',
  validate_technical: 'Valider techniquement les quantités', contest: 'Contester', manager_suggestion: 'Suggérer des quantités', withdraw: 'Retirer la situation',
};
const noteRequired: SituationAction[] = ['request_revision', 'contest'];
const confirmText: Partial<Record<SituationAction, string>> = {
  submit: 'Le Client pourra examiner ces quantités. Vous ne pourrez plus les modifier sauf demande de correction.',
  withdraw: 'La situation sera retirée. Son historique reste consultable.',
  validate_technical: 'Validation technique des quantités uniquement : ce n’est ni une facture, ni un paiement, ni une réception des travaux.',
};
const pretty = (raw: string) => new Date(raw.length === 10 ? raw + 'T00:00:00Z' : raw).toLocaleDateString('fr-TN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
const newKey = () => 'ws-' + crypto.randomUUID();
const blankLine = (awardItemId: string): DraftLine => ({ lineId: crypto.randomUUID(), awardItemId, quoteLineId: '', label: '', unit: '', quantity: '', sources: [], documents: [] });

/** Lecture seule : interventions récentes du carnet et justificatifs approuvés que l’Artisan peut déjà joindre. Aucun lien n’est créé tant qu’il ne coche rien. */
async function readJournalPage(projectId: string, before: string | null = null): Promise<{ events: JournalIntervention[]; nextCursor: string | null }> {
  const { data } = await supabaseBrowser().auth.getSession();
  if (!data.session) throw new Error('session');
  const query = new URLSearchParams({ project_id: projectId, limit: '50' });
  if (before) query.set('before', before);
  const response = await timedFetch(`/api/projects/execution?${query}`, { cache: 'no-store', headers: { Authorization: 'Bearer ' + data.session.access_token } });
  const payload = await response.json().catch(() => null) as { data?: { events?: JournalIntervention[]; next_cursor?: string | null } } | null;
  if (!response.ok || !payload?.data) throw new Error('journal unavailable');
  return { events: payload.data.events ?? [], nextCursor: payload.data.next_cursor ?? null };
}

/** Lecture seule : interventions récentes du carnet et justificatifs approuvés que l’Artisan peut déjà joindre. Aucun lien n’est créé tant qu’il ne coche rien. */
async function loadLinks(projectId: string): Promise<Links> {
  const supabase = supabaseBrowser();
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error('session');
  const [journalResult, documents] = await Promise.all([
    readJournalPage(projectId).then(value => ({ value, unavailable: false })).catch(() => ({ value: { events: [] as JournalIntervention[], nextCursor: null }, unavailable: true })),
    supabase.from('documents').select('id,original_name').eq('project_id', projectId).eq('owner_id', data.session.user.id)
      .eq('status', 'approved').eq('share_scope', 'project_members').order('created_at', { ascending: false }),
  ]);
  return {
    events: journalResult.value.events.filter(event => event.kind === 'intervention' && event.quantity),
    documents: (documents.data ?? []) as EvidenceDocument[],
    truncated: Boolean(journalResult.value.nextCursor),
    nextCursor: journalResult.value.nextCursor,
    journalUnavailable: journalResult.unavailable,
    documentsUnavailable: Boolean(documents.error),
  };
}

class SituationError extends Error { constructor(public readonly status: number, message: string) { super(message); } }

/** API P12 existante (JWT) : aucun montant, aucune facture, aucun paiement. */
async function situationApi<T>(path: string, body?: Record<string, unknown>): Promise<T> {
  const { data } = await supabaseBrowser().auth.getSession();
  if (!data.session) throw new SituationError(401, 'Session expirée. Reconnectez-vous.');
  const response = await timedFetch('/api/projects/native-execution/work-situations' + path, {
    method: body ? 'POST' : 'GET', cache: 'no-store',
    headers: { Authorization: 'Bearer ' + data.session.access_token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await response.json().catch(() => ({})) as { data?: T };
  if (response.status === 409) throw new SituationError(409, 'La situation a changé entre-temps : elle a été rechargée, vérifiez puis recommencez.');
  if (response.status === 403) throw new SituationError(403, 'Action ou lecture non autorisée pour votre rôle sur ce chantier.');
  if (response.status === 401) throw new SituationError(401, 'Session expirée. Reconnectez-vous.');
  if (response.status === 400) throw new SituationError(400, 'Saisie incomplète ou invalide : vérifiez les lots, unités et quantités.');
  if (!response.ok || payload.data === undefined) throw new SituationError(503, 'Situations de travaux momentanément indisponibles.');
  return payload.data;
}

export default function NativeWorkSituations({ plan }: { plan: Plan }) {
  const workspace = plan.viewer.workspace;
  const awarded = useMemo(() => plan.lots.filter((lot): lot is Lot & { award: NonNullable<Lot['award']> } => Boolean(lot.award)), [plan.lots]);
  // An Artisan only declares on the lots the server lets them declare progress on.
  const ownLots = workspace === 'contractor' ? awarded.filter(lot => lot.permissions.canDeclareProgress) : [];
  // The tracking projection deliberately hides contractorId from contractors.
  // Resolve only the signed-in user's own profile when the server grants a
  // declaration on a lot; the command RPC still checks every award and role.
  const needsProfile = ownLots.length > 0 && !ownLots[0]?.award.contractorId;
  const { userId } = useAuthenticatedUser();
  const [profile, setProfile] = useState<{ userId: string; id: string | null } | null>(null);
  const [profileRevision, setProfileRevision] = useState(0);
  useEffect(() => {
    if (!needsProfile || !userId) return;
    let active = true;
    void (async () => {
      const supabase = supabaseBrowser();
      const result = await supabase.from('contractor_profiles').select('id').eq('user_id', userId).maybeSingle();
      if (active) setProfile({ userId, id: result.error ? null : result.data?.id ?? null });
    })().catch(() => { if (active) setProfile({ userId, id: null }); });
    return () => { active = false; };
  }, [needsProfile, userId, profileRevision]);
  const ownContractorId = ownLots[0]?.award.contractorId ?? (needsProfile && profile?.userId === userId ? profile.id : null);
  const contractorName = (id: string) => awarded.find(lot => lot.award.contractorId === id)?.award.contractorName || 'Artisan attributaire';
  const lotTitle = (awardItemId: string) => awarded.find(lot => lot.award.awardItemId === awardItemId)?.title || 'Lot attribué';
  const canComment = plan.canComment !== false;

  const [list, setList] = useState<Page<Summary> | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [history, setHistory] = useState<Page<HistoryEvent> | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [links, setLinks] = useState<Links | null>(null);
  const [loadingMoreLinks, setLoadingMoreLinks] = useState(false);

  const loadList = useCallback(async () => {
    const page = await situationApi<Page<Summary>>(`?project_id=${encodeURIComponent(plan.projectId)}&limit=30`);
    setList(page); setPhase('ready');
  }, [plan.projectId]);
  const loadDetail = useCallback(async (id: string) => {
    const [next, events] = await Promise.all([
      situationApi<Detail>(`?situation_id=${encodeURIComponent(id)}`),
      situationApi<Page<HistoryEvent>>(`/events?situation_id=${encodeURIComponent(id)}&limit=30`),
    ]);
    setDetail(next); setHistory(events);
  }, []);

  useEffect(() => {
    if (plan.canReadWorkSituations === false) return;
    setPhase('loading');
    loadList().catch(cause => { setPhase('error'); setError(cause instanceof Error ? cause.message : 'Situations indisponibles.'); });
  }, [loadList, plan.canReadWorkSituations]);

  // Loaded once, only when an Artisan opens the editor; failure just hides the optional attachments.
  const editorOpen = Boolean(editor);
  useEffect(() => {
    if (!editorOpen || links || workspace !== 'contractor') return;
    let active = true;
    loadLinks(plan.projectId).then(next => { if (active) setLinks(next); }).catch(() => { if (active) setLinks({ events: [], documents: [], truncated: false, nextCursor: null, journalUnavailable: true, documentsUnavailable: true }); });
    return () => { active = false; };
  }, [editorOpen, links, plan.projectId, workspace]);

  const groups = useMemo(() => {
    const byContractor = new Map<string, Summary[]>();
    for (const item of list?.items ?? []) byContractor.set(item.contractorId, [...(byContractor.get(item.contractorId) ?? []), item]);
    return [...byContractor.entries()].map(([id, items]) => ({ id, items: [...items].sort((a, b) => b.periodStart.localeCompare(a.periodStart)) }));
  }, [list]);

  if (plan.canReadWorkSituations === false || awarded.length === 0) return null;

  async function open(id: string) {
    if (openId === id) { setOpenId(null); setDetail(null); setHistory(null); return; }
    setOpenId(id); setDetail(null); setHistory(null); setPending(null); setEditor(null); setError('');
    try { await loadDetail(id); } catch (cause) { setOpenId(null); setError(cause instanceof Error ? cause.message : 'Situation indisponible.'); }
  }
  async function more() {
    if (!list?.nextCursor || busy) return;
    setBusy(true);
    try {
      const next = await situationApi<Page<Summary>>(`?project_id=${encodeURIComponent(plan.projectId)}&limit=30&before=${encodeURIComponent(list.nextCursor)}`);
      setList({ ...next, items: [...list.items, ...next.items] });
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Chargement impossible.'); }
    finally { setBusy(false); }
  }
  async function moreHistory() {
    if (!openId || !history?.nextCursor || busy) return;
    setBusy(true);
    try {
      const next = await situationApi<Page<HistoryEvent>>(`/events?situation_id=${encodeURIComponent(openId)}&limit=30&before=${encodeURIComponent(history.nextCursor)}`);
      setHistory({ ...next, items: [...history.items, ...next.items] });
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Historique indisponible.'); }
    finally { setBusy(false); }
  }

  // One idempotency key per prepared command, kept across retries; a conflict reloads and drops the stale form.
  async function send(body: Record<string, unknown>, message: string, situationId: string | null) {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await situationApi<{ situationId: string }>('', body);
      setNotice(message); setPending(null); setEditor(null);
      await loadList();
      const target = situationId ?? result.situationId;
      setOpenId(target); await loadDetail(target);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Commande impossible.');
      if (cause instanceof SituationError && cause.status === 409) {
        setPending(null); setEditor(null);
        await loadList().catch(() => undefined);
        if (situationId) await loadDetail(situationId).catch(() => undefined);
      }
    } finally { setBusy(false); }
  }

  function startCreate() {
    const first = ownLots[0];
    setPending(null); setOpenId(null); setDetail(null); setNotice(''); setError('');
    setEditor({ mode: 'create', situation: null, periodStart: '', periodEnd: '', key: newKey(),
      lines: [blankLine(first.award.awardItemId)] });
  }
  function startEdit(situation: Detail) {
    setPending(null); setNotice(''); setError('');
    setEditor({ mode: 'save_draft', situation, periodStart: situation.periodStart, periodEnd: situation.periodEnd, key: newKey(),
      lines: situation.lines.map(line => ({ lineId: line.lineId, awardItemId: line.awardItemId, quoteLineId: line.quoteLineId ?? '', label: line.label, unit: line.quantityUnit, quantity: fromMilli(line.quantityReportedMilli),
        sources: line.sourceEventIds ?? [], documents: line.evidenceDocumentIds ?? [] })) });
  }
  const editorLines = editor?.lines.map(line => ({ line, milli: toMilli(line.quantity) })) ?? [];
  const editorValid = Boolean(editor) && editorLines.length > 0 && editorLines.every(({ line, milli }) => milli && line.label.trim() && line.unit.trim() && line.awardItemId)
    && (editor!.mode === 'save_draft' || (editor!.periodStart && editor!.periodEnd && editor!.periodEnd >= editor!.periodStart));
  function submitEditor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || busy || !editorValid) return;
    const lines = editorLines.map(({ line, milli }) => ({ line_id: line.lineId, award_item_id: line.awardItemId, quote_line_id: line.quoteLineId || null,
      label: line.label.trim(), quantity_unit: line.unit.trim(), quantity_reported_milli: milli, source_event_ids: line.sources, evidence_document_ids: line.documents }));
    if (editor.mode === 'create') void send({ action: 'create', project_id: plan.projectId, contractor_id: ownContractorId, period_start: editor.periodStart, period_end: editor.periodEnd, lines, idempotency_key: editor.key },
      'Brouillon créé. Soumettez-le au Client quand les quantités sont prêtes.', null);
    else void send({ action: 'save_draft', situation_id: editor.situation!.id, lines, expected_revision: editor.situation!.revision, idempotency_key: editor.key },
      'Brouillon enregistré.', editor.situation!.id);
  }
  function updateLine(index: number, patch: Partial<DraftLine>) {
    setEditor(current => current && { ...current, lines: current.lines.map((line, i) => i === index ? { ...line, ...patch } : line) });
  }
  // Ticking interventions makes the declared quantity their exact sum: the server rejects any other value.
  function toggleSource(index: number, event: JournalIntervention, checked: boolean) {
    const line = editor!.lines[index];
    const sources = checked ? [...line.sources, event.id] : line.sources.filter(id => id !== event.id);
    // Delta on the current sum, so sources attached earlier but absent from the recent journal page still count.
    const base = line.sources.length ? BigInt(toMilli(line.quantity, true) ?? '0') : BigInt(0);
    const delta = BigInt(sumMilli([event]));
    updateLine(index, { sources, unit: line.unit.trim() || event.quantity?.unit || '', quantity: sources.length ? fromMilli((checked ? base + delta : base - delta).toString()) : '' });
  }

  function prepare(action: SituationAction, situation: Detail) {
    if (action === 'save_draft') { startEdit(situation); return; }
    const quantities = action === 'validate_technical' ? Object.fromEntries(situation.lines.map(line => [line.lineId, fromMilli(line.quantityReportedMilli)]))
      : action === 'manager_suggestion' ? Object.fromEntries(situation.lines.map(line => [line.lineId, ''])) : {};
    setEditor(null); setNotice(''); setError('');
    setPending({ action, key: newKey(), note: '', quantities });
  }
  const decisions = (situation: Detail) => pending ? situation.lines.filter(line => pending.action === 'validate_technical' || pending.quantities[line.lineId]?.trim())
    .map(line => ({ line_id: line.lineId, quantity_milli: toMilli(pending.quantities[line.lineId] ?? '', true) })) : [];
  function pendingValid(situation: Detail) {
    if (!pending) return false;
    if (noteRequired.includes(pending.action) && !pending.note.trim()) return false;
    if (pending.action === 'validate_technical' || pending.action === 'manager_suggestion') {
      const rows = decisions(situation);
      return rows.length > 0 && rows.every(row => row.quantity_milli !== null);
    }
    return true;
  }
  function submitPending(event: FormEvent<HTMLFormElement>, situation: Detail) {
    event.preventDefault();
    if (!pending || busy || !pendingValid(situation)) return;
    const withLines = pending.action === 'validate_technical' || pending.action === 'manager_suggestion';
    void send({ action: pending.action, situation_id: situation.id, expected_revision: situation.revision, idempotency_key: pending.key,
      note: pending.note.trim() || null, ...(withLines ? { validated_lines: decisions(situation) } : {}) },
      pending.action === 'manager_suggestion' ? 'Suggestion transmise aux parties ; elle ne modifie pas les quantités.' : 'Action enregistrée dans l’historique.', situation.id);
  }


  async function loadMoreJournal() {
    const cursor = links?.nextCursor;
    if (!cursor || loadingMoreLinks) return;
    setLoadingMoreLinks(true);
    try {
      const next = await readJournalPage(plan.projectId, cursor);
      setLinks(current => current ? { ...current, events: [...current.events, ...next.events.filter(event => !current.events.some(existing => existing.id === event.id))], nextCursor: next.nextCursor, truncated: Boolean(next.nextCursor), journalUnavailable: false } : current);
    } catch {
      setLinks(current => current ? { ...current, journalUnavailable: true } : current);
    } finally {
      setLoadingMoreLinks(false);
    }
  }

  const linksBlock = (line: DraftLine, index: number) => {
    if (!editor) return null;
    const taken = new Set(editor.lines.filter((_, i) => i !== index).flatMap(other => other.sources));
    const candidates = links ? attachableInterventions(links.events, line, { start: editor.periodStart, end: editor.periodEnd }, taken) : [];
    // Already-attached items stay listed (and removable) even if they fell out of the recent page.
    const shown = [...candidates, ...line.sources.filter(id => !candidates.some(item => item.id === id)).map(id => links?.events.find(item => item.id === id) ?? null).filter((item): item is JournalIntervention => Boolean(item))];
    const count = line.sources.length + line.documents.length;
    return <details className="rounded-lg bg-sand/60 px-3 py-2 text-xs sm:col-span-2 lg:col-span-6">
      <summary className="cursor-pointer font-semibold">Interventions et justificatifs — facultatif{count ? ` (${count})` : ''}</summary>
      {!links ? <p role="status" className="mt-2 text-black/55">Chargement…</p> : <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <fieldset className="space-y-1"><legend className="font-semibold">Interventions du carnet</legend>
          {links.journalUnavailable ? <div role="status" className="text-amber-900">Lecture du carnet indisponible : la liste peut être incomplète. <button type="button" className="font-semibold underline" onClick={() => setLinks(null)}>Réessayer</button></div>
            : shown.length === 0 ? <p className="text-black/55">Aucune intervention avec quantité sur ce lot{line.unit.trim() ? ` en ${line.unit.trim()}` : ''} dans la période chargée.</p>
            : shown.map(item => <label key={item.id} className="flex min-h-9 items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-teal" checked={line.sources.includes(item.id)} disabled={busy || (!line.sources.includes(item.id) && line.sources.length >= 20)}
              onChange={e => toggleSource(index, item, e.target.checked)} /><span>{pretty(item.work_date || item.created_at)} · {fromMilli(String(item.quantity?.executed_quantity_milli))} {item.quantity?.unit}{item.quantity?.designation ? ` — ${item.quantity.designation}` : ''}</span></label>)}
          {line.sources.length > 0 && <p className="text-black/60">La quantité déclarée est la somme exacte des interventions cochées.</p>}
          {links.truncated && <button type="button" className="mt-1 font-semibold text-teal underline disabled:opacity-50" disabled={loadingMoreLinks} onClick={() => void loadMoreJournal()}>{loadingMoreLinks ? 'Chargement…' : 'Charger les interventions précédentes'}</button>}
        </fieldset>
        <fieldset className="space-y-1"><legend className="font-semibold">Justificatifs</legend>
          {links.documentsUnavailable ? <p role="status" className="text-amber-900">Lecture des justificatifs indisponible. <button type="button" className="font-semibold underline" onClick={() => setLinks(null)}>Réessayer</button></p>
            : links.documents.length === 0 ? <p className="text-black/55">Aucun justificatif approuvé et partagé avec le chantier.</p>
            : links.documents.map(document => <label key={document.id} className="flex min-h-9 items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-teal" checked={line.documents.includes(document.id)} disabled={busy || (!line.documents.includes(document.id) && line.documents.length >= 10)}
              onChange={e => updateLine(index, { documents: e.target.checked ? [...line.documents, document.id] : line.documents.filter(id => id !== document.id) })} /><span className="break-all">{document.original_name}</span></label>)}
        </fieldset>
        <p className="text-black/55 sm:col-span-2">Rattacher ne crée ni ne modifie aucune intervention ni aucun document.</p>
      </div>}
    </details>;
  };

  const editorForm = editor && <form onSubmit={submitEditor} className="space-y-3 rounded-xl border border-teal/20 bg-teal/[0.03] p-3" aria-label={editor.mode === 'create' ? 'Nouvelle situation de travaux' : 'Modifier le brouillon'}>
    {editor.mode === 'create' ? <div className="grid gap-2 sm:grid-cols-2">
      <label className="block text-xs font-semibold">Début de période<input type="date" className={field} required value={editor.periodStart} disabled={busy} onChange={e => setEditor({ ...editor, periodStart: e.target.value })} /></label>
      <label className="block text-xs font-semibold">Fin de période<input type="date" className={field} required min={editor.periodStart || undefined} value={editor.periodEnd} disabled={busy} onChange={e => setEditor({ ...editor, periodEnd: e.target.value })} /></label>
    </div> : <p className="text-xs text-black/60">Période du {pretty(editor.periodStart)} au {pretty(editor.periodEnd)} (non modifiable).</p>}
    <ul className="space-y-2">{editor.lines.map((line, index) => {
      const lot = ownLots.find(item => item.award.awardItemId === line.awardItemId);
      const quoteLines = (lot?.quantities ?? []).filter(item => item.quoteLineId);
      return <li key={line.lineId} className="grid gap-2 rounded-lg border border-black/10 bg-white p-2.5 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1.3fr)_minmax(0,1.6fr)_6rem_8rem_auto] lg:items-end">
        <label className="block text-xs font-semibold">Lot<select className={field} value={line.awardItemId} disabled={busy} onChange={e => updateLine(index, { awardItemId: e.target.value, quoteLineId: '', sources: [] })}>
          {ownLots.map(item => <option key={item.award.awardItemId} value={item.award.awardItemId}>{item.title || 'Lot attribué'}</option>)}</select></label>
        <label className="block text-xs font-semibold">Poste du devis — facultatif<select className={field} value={line.quoteLineId} disabled={busy || quoteLines.length === 0}
          onChange={e => { const picked = quoteLines.find(item => item.quoteLineId === e.target.value); updateLine(index, { quoteLineId: e.target.value, unit: picked?.unit ?? line.unit, sources: [] }); }}>
          <option value="">{quoteLines.length ? 'Aucun' : 'Aucun poste quantifié'}</option>
          {quoteLines.map(item => <option key={item.quoteLineId!} value={item.quoteLineId!}>{item.unit} · réalisé déclaré {fromMilli(item.executedMilli)}{item.referenceMilli ? ` / prévu ${fromMilli(item.referenceMilli)}` : ''}</option>)}</select></label>
        <label className="block text-xs font-semibold">Intitulé<input className={field} required maxLength={240} value={line.label} disabled={busy} onChange={e => updateLine(index, { label: e.target.value })} placeholder={line.quoteLineId ? 'Remplacé par l’intitulé du devis' : 'Ex. Pose de carrelage'} /></label>
        <label className="block text-xs font-semibold">Unité<input className={field} required maxLength={40} value={line.unit} disabled={busy || Boolean(line.quoteLineId)} onChange={e => updateLine(index, { unit: e.target.value, sources: [] })} placeholder="m², u…" /></label>
        <label className="block text-xs font-semibold">Quantité déclarée<input className={field} required inputMode="decimal" value={line.quantity} disabled={busy} readOnly={line.sources.length > 0} aria-invalid={line.quantity !== '' && !toMilli(line.quantity)} onChange={e => updateLine(index, { quantity: e.target.value })} placeholder="12,5" /></label>
        <button type="button" className={button} disabled={busy || editor.lines.length === 1} onClick={() => setEditor({ ...editor, lines: editor.lines.filter((_, i) => i !== index) })} aria-label={`Retirer la ligne ${index + 1}`}>Retirer</button>
        {linksBlock(line, index)}
      </li>;
    })}</ul>
    <p className="text-xs text-black/55">Quantités physiques avec 3 décimales au plus, sans prix ni montant. Une même situation peut couvrir plusieurs de vos lots.</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button} disabled={busy || editor.lines.length >= 100} onClick={() => setEditor({ ...editor, lines: [...editor.lines, blankLine(editor.lines.at(-1)?.awardItemId ?? ownLots[0].award.awardItemId)] })}>Ajouter une ligne</button>
      <button type="submit" className={primary} disabled={busy || !editorValid}>{busy ? 'Enregistrement…' : 'Enregistrer le brouillon'}</button>
      <button type="button" className={button} disabled={busy} onClick={() => setEditor(null)}>Annuler</button>
    </div>
  </form>;

  const detailBlock = (situation: Detail) => {
    const statement = new Map(situation.technicalStatement.map(row => [row.lineId, row]));
    const actions = situationActions(workspace, situation.status, { ownContractor: situation.contractorId === ownContractorId, canComment });
    const withQuantities = pending && (pending.action === 'validate_technical' || pending.action === 'manager_suggestion');
    const columns: DataColumn<Line>[] = [
      { id: 'label', header: 'Intitulé', sortValue: line => line.label, cell: line => <span className="break-words">{line.label}{(line.sourceEventIds?.length || line.evidenceDocumentIds?.length) ? <span className="block text-xs text-black/50">{[
        line.sourceEventIds?.length ? `${line.sourceEventIds.length} intervention${line.sourceEventIds.length > 1 ? 's' : ''} du carnet` : '',
        line.evidenceDocumentIds?.length ? `${line.evidenceDocumentIds.length} justificatif${line.evidenceDocumentIds.length > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ')}</span> : null}</span> },
      { id: 'reported', header: 'Déclaré', stackLabel: 'Déclaré', align: 'right', sortValue: line => milliSort(line.quantityReportedMilli), cell: line => fromMilli(line.quantityReportedMilli) },
      // Champ placé juste après le déclaré pour rester visible sur mobile. Les flèches, Début et Fin restent au champ de saisie, pas à la navigation du tableau.
      ...(withQuantities ? [{ id: 'quantity', header: pending!.action === 'manager_suggestion' ? 'Suggestion' : 'Quantité validée', stackLabel: pending!.action === 'manager_suggestion' ? 'Suggestion' : 'À valider', align: 'right', cell: line => <input aria-label={`Quantité pour ${line.label}`} inputMode="decimal"
        className="w-20 rounded-field border border-deck-line bg-transparent px-2 py-1.5 text-right" value={pending!.quantities[line.lineId] ?? ''} disabled={busy} onKeyDown={e => e.stopPropagation()}
        aria-invalid={Boolean(pending!.quantities[line.lineId]) && toMilli(pending!.quantities[line.lineId], true) === null}
        onChange={e => setPending({ ...pending!, quantities: { ...pending!.quantities, [line.lineId]: e.target.value } })} placeholder={pending!.action === 'manager_suggestion' ? '—' : '0'} /> } satisfies DataColumn<Line>] : []),
      { id: 'unit', header: 'Unité', stackLabel: 'Unité', sortValue: line => line.quantityUnit, cell: line => line.quantityUnit },
      { id: 'validated', header: 'Validé', stackLabel: 'Validé', align: 'right', sortValue: line => milliSort(line.quantityValidatedMilli), cell: line => fromMilli(line.quantityValidatedMilli) },
      { id: 'previous', header: 'Validé avant', stackLabel: 'Validé avant', align: 'right', sortValue: line => milliSort(statement.get(line.lineId)?.previouslyValidatedMilli), cell: line => fromMilli(statement.get(line.lineId)?.previouslyValidatedMilli) },
      { id: 'cumulative', header: 'Cumul validé', stackLabel: 'Cumul', align: 'right', sortValue: line => milliSort(statement.get(line.lineId)?.cumulativeValidatedMilli), cell: line => fromMilli(statement.get(line.lineId)?.cumulativeValidatedMilli) },
    ];
    return <div className="space-y-3 border-t border-black/5 pt-3">
      <DataTable label="Lignes de la situation" rows={situation.lines} rowKey={line => line.lineId} columns={columns} deck
        groupBy={line => { const title = lotTitle(line.awardItemId); const [LotIcon, color] = lotIcon(title); return { key: line.awardItemId, label: <><LotIcon size={18} aria-hidden="true" className="flex-none" style={{ color }} />{title}</> }; }} />
      {/* #634: explicit read-only evidence for Client; Manager may attest via
          the existing secure RPC. Contractor never receives this private UI.
          Revision-key remount avoids showing stale evidence after a decision. */}
      {(workspace === 'client' || workspace === 'dao_manager') && (
        <QuantityEvidencePanel key={`${situation.id}:${situation.revision}`}
          projectId={plan.projectId} situationId={situation.id} />
      )}
      {actions.length > 0 && !pending && !editor && <div className="flex flex-wrap gap-2">{actions.map(action => <button key={action} type="button" className={action === 'submit' || action === 'validate_technical' ? primary : button} disabled={busy} onClick={() => prepare(action, situation)}>{labels[action]}</button>)}</div>}
      {editor?.situation?.id === situation.id && editorForm}
      {pending && <form onSubmit={event => submitPending(event, situation)} className="space-y-2 rounded-field border border-deck-line border-l-4 border-l-vif bg-deck-card p-3 text-sm" aria-label={labels[pending.action]}>
        <p className="font-semibold">{labels[pending.action]}</p>
        {confirmText[pending.action] && <p>{confirmText[pending.action]}</p>}
        {pending.action === 'manager_suggestion' && <p>Renseignez seulement les lignes à suggérer. Votre suggestion est tracée et ne remplace pas la décision du Client.</p>}
        {pending.action === 'validate_technical' && <p>Chaque ligne doit avoir une quantité ; 0 est admis.</p>}
        <label className="block font-semibold">{noteRequired.includes(pending.action) ? 'Note (obligatoire)' : 'Note — facultative'}
          <textarea className={field + ' min-h-16'} maxLength={2000} required={noteRequired.includes(pending.action)} value={pending.note} disabled={busy} onChange={e => setPending({ ...pending, note: e.target.value })} /></label>
        <div className="flex flex-wrap gap-2"><button type="submit" className={primary} disabled={busy || !pendingValid(situation)}>{busy ? 'Envoi…' : 'Confirmer'}</button>
          <button type="button" className={button} disabled={busy} onClick={() => setPending(null)}>Annuler</button></div>
      </form>}
      <section aria-label="Historique de la situation" className="space-y-1">
        <h5 className="text-xs font-bold uppercase tracking-wide text-black/50">Historique</h5>
        {history == null ? <p role="status" className="text-xs text-black/55">Chargement…</p>
          : history.items.length === 0 ? <p className="text-xs text-black/55">Aucun événement.</p>
            : <ol className="space-y-1 border-l-2 border-black/10 pl-3 text-xs text-black/70">{history.items.map(item => {
              const suggested = item.kind === 'manager_suggestion' ? item.payload?.suggestedLines ?? [] : [];
              return <li key={item.id}><span className="font-semibold">{pretty(item.createdAt)}</span> · {roles[item.actorRole] ?? 'Participant'} · {situationEvent[item.kind] ?? item.kind} · révision {item.revision}
                {item.note && <span className="block whitespace-pre-wrap break-words">{item.note}</span>}
                {suggested.length > 0 && <span className="block">Suggéré : {suggested.map(row => {
                  const id = row.lineId ?? row.line_id; const qty = row.quantityValidatedMilli ?? row.quantity_milli;
                  const line = situation.lines.find(l => l.lineId === id);
                  return `${line?.label ?? 'ligne'} ${fromMilli(qty)} ${line?.quantityUnit ?? ''}`.trim();
                }).join(' · ')}</span>}
              </li>;
            })}</ol>}
        {history?.hasMore && <button type="button" className={button} disabled={busy} onClick={() => void moreHistory()}>Afficher plus</button>}
      </section>
    </div>;
  };

  return <Card><section className="space-y-4" aria-label="Situations de travaux">
    <SectionHeading title="Situations de travaux" description="Quantités réalisées par période, déclarées par l’Artisan attributaire et validées techniquement par le Client. Ce n’est ni un devis, ni une facture, ni un paiement." />
    {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="rounded-xl border border-teal/20 bg-teal/[0.04] p-3 text-sm text-teal">{notice}</p>}
    {phase === 'loading' && <div aria-busy="true" className="h-20 animate-pulse rounded-xl bg-black/5" />}
    {phase === 'error' && !list && <button type="button" className={button} onClick={() => { setError(''); setPhase('loading'); loadList().catch(cause => { setPhase('error'); setError(cause instanceof Error ? cause.message : 'Situations indisponibles.'); }); }}>Réessayer</button>}
    {phase === 'ready' && list && <>
      {list.items.length === 0 && <p className="rounded-xl bg-sand p-4 text-sm">Aucune situation de travaux sur ce chantier pour l’instant. Une intervention du carnet ne crée pas de situation : {workspace === 'contractor' && ownContractorId
        ? 'préparez un décompte technique de la période quand vous le souhaitez, en y rattachant au besoin vos interventions.' : 'l’Artisan attributaire peut préparer un décompte technique de la période.'}</p>}
      {groups.map(group => <div key={group.id} className="space-y-2">
        <h4 className="text-sm font-bold text-ink">{contractorName(group.id)}</h4>
        <ul className="space-y-2">{group.items.map(item => <li key={item.id} className="rounded-field border border-deck-line bg-transparent p-3 text-sm">
          <button type="button" className="flex w-full flex-wrap items-center justify-between gap-2 text-left" aria-expanded={openId === item.id} onClick={() => void open(item.id)}>
            <span className="font-semibold">Du {pretty(item.periodStart)} au {pretty(item.periodEnd)}</span>
            <span className="flex flex-wrap items-center gap-2 text-xs text-black/60"><span>{item.lineCount} ligne{item.lineCount > 1 ? 's' : ''}</span>
              <span className={'rounded-pill px-[9px] py-[2px] font-bold ' + (item.status === 'validated_technical' ? 'bg-[#1f7a4d] text-white' : item.status === 'contested' || item.status === 'revision_requested' ? 'bg-[#FDDCC4] text-[#8a3b07]' : item.status === 'submitted' || item.status === 'under_review' ? 'bg-[#FFF0C9] text-[#7a5a00]' : 'bg-[#E9E3DA] text-[#555]')}>{situationStatus[item.status] ?? item.status}</span></span>
          </button>
          {openId === item.id && (detail?.id === item.id ? detailBlock(detail) : <p role="status" className="mt-2 text-xs text-black/55">Chargement…</p>)}
        </li>)}</ul>
      </div>)}
      {list.hasMore && <button type="button" className={button} disabled={busy} onClick={() => void more()}>Afficher plus</button>}
      {needsProfile && profile?.userId === userId && !profile.id && <p role="status" className="text-sm text-ink/70">Votre profil Artisan n’a pas pu être vérifié. <button type="button" className="font-semibold text-teal underline" onClick={() => { setProfile(null); setProfileRevision(value => value + 1); }}>Réessayer</button></p>}
      {workspace === 'contractor' && ownContractorId && !editor && <button type="button" className={button} disabled={busy} onClick={startCreate}>Nouvelle situation de travaux</button>}
      {editor?.mode === 'create' && editorForm}
    </>}
  </section></Card>;
}
