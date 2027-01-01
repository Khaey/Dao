'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { supabaseBrowser } from '../../../../../lib/supabase-browser';
import { formatMillimes } from '../../../../../lib/money';
import { primaryAction, secondaryAction, Pill } from '../../_components/ProjectUi';

type Intervention = {
  awardItemId: string; requestId: string; active: boolean; agreedMillimes: string;
  summary: { confirmedMillimes: string };
  proposal?: null | { id: string; scope: string; proposedMillimes: string; artisanName: string; createdAt: string; releasedRequestId?: string | null };
  interruption: null | { id: string; reason: string; createdAt: string };
};

type Journal = {
  lots: { award_item_id: string; latest_progress: { id: string; percent: number | null } | null }[];
  events: { id: string; observations: { outcome: string; reason?: string | null }[] }[];
};

function proposedAmount(value: string): number | null {
  const match = /^(\d+)(?:[.,](\d{1,3}))?$/.exec(value.trim());
  if (!match) return null;
  const amount = Number(match[1]) * 1000 + Number((match[2] ?? '').padEnd(3, '0'));
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

function ReplacementDraft({ awardId, active, proposal, onSaved }: {
  awardId: string; active: boolean; proposal: Intervention['proposal']; onSaved: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false), [scope, setScope] = useState('');
  const [price, setPrice] = useState(''), [artisan, setArtisan] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const operation = useRef('');
  async function save(event: FormEvent) {
    event.preventDefault();
    const amount = proposedAmount(price);
    if (!amount || !scope.trim() || !artisan.trim() || busy) { setError('Indiquez le restant, le prix proposé et l’artisan.'); return; }
    setBusy(true); setError(''); operation.current ||= crypto.randomUUID();
    try {
      const { error: failure } = await supabaseBrowser().rpc('prepare_private_replacement_v1', {
        p_award: awardId, p_operation: operation.current, p_scope: scope.trim(), p_millimes: amount, p_artisan: artisan.trim()
      });
      if (failure) { setError('Proposition non enregistrée. Actualisez le dossier.'); return; }
      setOpen(false); operation.current = ''; await onSaved();
    } finally { setBusy(false); }
  }
  async function release() {
    if (!proposal || busy || active) return;
    setBusy(true); setError('');
    try {
      const { error: failure } = await supabaseBrowser().rpc('release_private_replacement_v1', { p_proposal: proposal.id });
      if (failure) { setError('Invitation indisponible. Vérifiez l’attribution d’origine.'); return; }
      await onSaved();
    } finally { setBusy(false); }
  }
  return <div className="space-y-3">
    {proposal && <div className="rounded-field border border-deck-line p-3 text-sm">
      <p className="font-semibold">Proposition de remplacement préparée</p>
      <p>{proposal.artisanName} · {formatMillimes(proposal.proposedMillimes)}</p>
      <p className="whitespace-pre-wrap">{proposal.scope}</p>
      <p className="text-ink/70">Aucun accord ni attribution. Le contrat précédent reste inchangé.</p>
    </div>}
    {proposal && !proposal.releasedRequestId && !open && (active
      ? <p className="text-sm text-ink/70">L’attribution d’origine est active. Réglez son retrait dans le parcours autorisé avant de préparer l’invitation.</p>
      : <button type="button" className={primaryAction} disabled={busy} onClick={() => void release()}>Préparer l’invitation</button>)}
    {proposal?.releasedRequestId && <p className="text-sm text-ink/70">Lot privé préparé. Retrouvez l’invitation dans Équipe.</p>}
    {error && !open && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {!open && !proposal?.releasedRequestId && <button type="button" className={secondaryAction} onClick={() => {
      setScope(proposal?.scope ?? ''); setArtisan(proposal?.artisanName ?? '');
      setPrice(proposal ? String(Number(proposal.proposedMillimes) / 1000) : ''); setError(''); operation.current = ''; setOpen(true);
    }}>{proposal ? 'Préparer une nouvelle version' : 'Préparer le remplacement'}</button>}
    {open && <form onSubmit={save} className="space-y-3">
      <label className="grid gap-1 text-sm font-semibold">Travaux restants et périmètre distinct
        <textarea required maxLength={4000} value={scope} onChange={e => setScope(e.target.value)}
          className="min-h-24 rounded-field border border-deck-line bg-white p-3 text-ink" /></label>
      <label className="grid gap-1 text-sm font-semibold">Prix proposé (TND)
        <input required inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)}
          className="rounded-field border border-deck-line bg-white p-3 text-ink" /></label>
      <label className="grid gap-1 text-sm font-semibold">Nom de l’artisan à inviter
        <input required maxLength={160} value={artisan} onChange={e => setArtisan(e.target.value)}
          className="rounded-field border border-deck-line bg-white p-3 text-ink" /></label>
      <p className="text-sm text-ink/70">Cette préparation ne modifie aucun contrat. Vérifiez le périmètre et les droits avant toute invitation ou attribution.</p>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2"><button type="submit" className={primaryAction} disabled={busy}>Enregistrer la proposition</button>
        <button type="button" className={secondaryAction} disabled={busy} onClick={() => setOpen(false)}>Annuler</button></div>
    </form>}
  </div>;
}

function AwardRemoval({ awardId, onSaved }: { awardId: string; onSaved: () => Promise<void> }) {
  const [open, setOpen] = useState(false), [reason, setReason] = useState(''), [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const key = useRef('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!reason || (reason === 'other' && !comment.trim()) || busy) return;
    setBusy(true); setError(''); key.current ||= crypto.randomUUID();
    try {
      const { error: failure } = await supabaseBrowser().rpc('cancel_award_item_atomic', {
        p_idempotency_key: key.current, p_award_item_id: awardId, p_reason: reason, p_comment: comment.trim() || null
      });
      if (failure) { setError('Retrait refusé. Un contrat accepté ou signé peut nécessiter un traitement préalable.'); return; }
      setOpen(false); key.current = ''; await onSaved();
    } finally { setBusy(false); }
  }
  if (!open) return <button type="button" className={secondaryAction} onClick={() => setOpen(true)}>Retirer l’attribution</button>;
  return <form onSubmit={submit} className="space-y-3 rounded-field border border-deck-line p-3">
    <h4 className="font-semibold">Retirer l’attribution</h4>
    <p className="text-sm">Le retrait suit la procédure d’annulation existante. Les contrats et versements restent inchangés.</p>
    <label className="grid gap-1 text-sm font-semibold">Motif du retrait
      <select required value={reason} onChange={e => setReason(e.target.value)} className="rounded-field border border-deck-line bg-white p-3 text-ink">
        <option value="">Choisir un motif</option><option value="disagreement">Désaccord</option>
        <option value="withdrawal">Retrait</option><option value="financing">Financement</option>
        <option value="unavailable">Indisponibilité</option><option value="award_error">Erreur d’attribution</option>
        <option value="mutual_agreement">Accord mutuel</option><option value="deadline">Délai</option><option value="other">Autre</option>
      </select></label>
    <label className="grid gap-1 text-sm font-semibold">Commentaire
      <textarea required={reason === 'other'} value={comment} maxLength={2000} onChange={e => setComment(e.target.value)}
        className="rounded-field border border-deck-line bg-white p-3 text-ink" /></label>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <div className="flex flex-wrap gap-2"><button type="submit" className={primaryAction} disabled={busy || !reason}>Confirmer le retrait</button>
      <button type="button" className={secondaryAction} disabled={busy} onClick={() => { setOpen(false); setError(''); key.current = ''; }}>Annuler</button></div>
  </form>;
}

/** Owner-only operational history. Contract and payment changes stay in their own flows. */
export default function InterventionHistory({ projectId, titles }: { projectId: string; titles: Record<string, string> }) {
  const [rows, setRows] = useState<Intervention[] | null>(null);
  const [journal, setJournal] = useState<Journal | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const operation = useRef('');
  const load = useCallback(async () => {
    const { data, error: failure } = await supabaseBrowser().rpc('private_interventions_v1', { p_project_id: projectId });
    if (failure || !Array.isArray(data)) { setError('Historique des interventions indisponible.'); setRows(null); return; }
    setRows(data as Intervention[]); setError('');
    const progress = await supabaseBrowser().rpc('site_execution_snapshot_v2', {
      p_project_id: projectId, p_before_created_at: null, p_before_id: null, p_limit: 50
    });
    setJournal(progress.error || !Array.isArray(progress.data?.lots) || !Array.isArray(progress.data?.events)
      ? null : progress.data as Journal);
  }, [projectId]);
  useEffect(() => { void load(); }, [load]);
  async function interrupt(event: FormEvent) {
    event.preventDefault();
    if (!editing || !reason.trim() || busy) return;
    setBusy(true); setError('');
    operation.current ||= crypto.randomUUID();
    try {
      const { error: failure } = await supabaseBrowser().rpc('interrupt_private_intervention_v1', {
        p_award_item_id: editing, p_operation_id: operation.current, p_reason: reason.trim()
      });
      if (failure) { setError('Interruption non enregistrée. Vérifiez la disponibilité du lot.'); return; }
      setEditing(null); setReason(''); operation.current = ''; await load();
    } finally { setBusy(false); }
  }
  return <section className="space-y-4 rounded-panel border border-deck-line bg-deck-card p-4 sm:p-6">
    <h2 className="text-xl font-bold text-ink">Interventions et historique</h2>
    <p className="text-sm text-ink/70">L’interruption concerne l’intervention. Le contrat, l’attribution et les accès suivent leurs règles propres.</p>
    {error && <div role="alert" className="text-sm text-red-700">{error} <button type="button" className={secondaryAction} onClick={() => void load()}>Actualiser</button></div>}
    {!rows && !error && <p role="status">Chargement…</p>}
    {rows?.length === 0 && <p className="text-sm text-ink/65">Aucune attribution enregistrée.</p>}
    {rows?.map(row => {
      const latest = journal?.lots.find(lot => lot.award_item_id === row.awardItemId)?.latest_progress;
      const event = latest ? journal?.events.find(entry => entry.id === latest.id) : undefined;
      const disputed = event?.observations.filter(o => o.outcome === 'disputed') ?? [];
      const validated = event?.observations.some(o => o.outcome === 'technical_validated');
      return <article key={row.awardItemId} className="space-y-3 rounded-xl border border-deck-line p-3">
      <h3 className="font-bold text-ink">{titles[row.requestId] ?? 'Lot attribué'}</h3>
      <Pill tone={row.interruption ? 'clay' : 'neutral'}>{row.interruption ? 'Intervention interrompue' : row.active ? 'Attribution active' : 'Attribution historique'}</Pill>
      <dl className="grid gap-1 text-sm">
        <div className="flex flex-wrap justify-between gap-2"><dt>Montant convenu</dt><dd className="font-semibold">{formatMillimes(row.agreedMillimes)}</dd></div>
        <div className="flex flex-wrap justify-between gap-2"><dt>Versements confirmés</dt><dd className="font-semibold">{formatMillimes(row.summary.confirmedMillimes)}</dd></div>
      </dl>
      <div className="space-y-1 text-sm">
        {latest?.percent != null && <p>Avancement déclaré · {latest.percent} %</p>}
        {validated && latest?.percent != null && <p>Confirmation technique · {latest.percent} %</p>}
        {disputed.map((o, index) => <p key={index} className="text-amber-900">Observation contestée · {latest?.percent} %{o.reason ? ' · ' + o.reason : ''}</p>)}
        {!journal && <p className="text-ink/70">Avancement indisponible.</p>}
        {latest && !event && <p className="text-ink/70">Observations à consulter dans le carnet de chantier.</p>}
      </div>
      {row.interruption && <div className="space-y-1 text-sm">
        <p>Motif · {row.interruption.reason}</p>
        <p>Date · <time dateTime={row.interruption.createdAt}>{new Date(row.interruption.createdAt).toLocaleDateString('fr-TN')}</time></p>
        <p>Les versements restent liés au titulaire initial. Vérifiez les conditions du contrat avant de préparer un périmètre distinct.</p>
      </div>}
      {row.interruption && row.active && <AwardRemoval awardId={row.awardItemId} onSaved={load} />}
      {row.interruption && <ReplacementDraft awardId={row.awardItemId} active={row.active} proposal={row.proposal} onSaved={load} />}
      {editing === row.awardItemId ? <form onSubmit={interrupt} className="space-y-3">
        <label className="grid gap-1 text-sm font-semibold">Motif de l’interruption
          <textarea required maxLength={2000} value={reason} onChange={e => setReason(e.target.value)}
            className="min-h-24 rounded-field border border-deck-line bg-white p-3 text-ink" />
        </label>
        <p className="text-sm">Cette action conserve l’historique et ne modifie aucun contrat ni paiement.</p>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={primaryAction} disabled={busy || !reason.trim()}>Confirmer l’interruption</button>
          <button type="button" className={secondaryAction} disabled={busy} onClick={() => { setEditing(null); setReason(''); operation.current = ''; }}>Annuler</button>
        </div>
      </form> : !editing && row.active && !row.interruption && <button type="button" className={secondaryAction}
        onClick={() => { setEditing(row.awardItemId); setReason(''); setError(''); operation.current = ''; }}>Interrompre l’intervention</button>}
    </article>;
    })}
  </section>;
}
