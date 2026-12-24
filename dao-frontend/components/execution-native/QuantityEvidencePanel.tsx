'use client';

import { timedFetch } from '../../lib/timed-fetch';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { fromMilli } from './work-situation-model';

/**
 * #634: optional detail card for the EXISTING NativeWorkSituations panel.
 * CLAUDE 2 (#619) owns mounting into the new screens; BIS 3 owns this
 * isolated business-consumer component. Never infer a work from a title,
 * infer acceptance, or perform a financial calculation.
 */
type Status = 'linked' | 'unlinked' | 'ambiguous' | 'mismatched';
type Comparison = 'equal' | 'different' | 'not_comparable';
type AuditLine = {
  lineId: string; label: string; quantityUnit: string; reportedMilli: string;
  validatedMilli: string | null; status: Status; interventionStatus: Status;
  takeoffStatus: Status; quantityComparison: Comparison; validatedComparison: Comparison;
  eventIds: string[]; takeoffIds: string[]; workItemIds: string[]; reasons: string[];
};
type Candidate = {
  lineId: string; eventId: string; takeoffId: string; takeoffRevision: number;
  workItemId: string; workLabel: string; scopeKey: string; value: string; unit: string;
};
type Association = {
  lineId: string; eventId: string; takeoffId: string;
  takeoffRevision: number; workItemId: string;
};
type EvidenceDTO = {
  projectId: string; situationId: string; situationRevision: number;
  status: string; lines: AuditLine[]; canAttest: boolean; candidates: Candidate[];
  linkedAssociations: Association[]; candidatesTruncated: boolean;
};
type Draft = Record<string, string>;
const titles: Record<Status, string> = {
  linked: 'Preuve rattachée', unlinked: 'Non rapproché',
  ambiguous: 'Association à vérifier', mismatched: 'Incohérence détectée',
};
const reasons: Record<string, string> = {
  missing_event: 'Intervention introuvable', ambiguous_event_id: 'Intervention ambiguë',
  event_reused_across_lines: 'Intervention citée sur plusieurs lignes',
  event_reused_across_periods: 'Intervention utilisée dans plusieurs situations',
  event_outside_period: 'Intervention hors période',
  intervention_sum_differs: 'Somme déclarée différente des interventions',
  event_scope_or_unit_mismatch: 'Lot, poste ou unité des interventions incohérents',
  project_work_item_removed: 'Ouvrage retiré du chantier : preuve historique non active',
  takeoff_scope_revision_or_unit_mismatch: 'Métré/révision/unité incompatibles',
  measurement_differs_from_reported: 'Quantité mesurée différente de la déclaration',
  measurement_differs_from_validated: 'Quantité mesurée différente de la quantité validée',
  incomplete_or_duplicate_measurement_link: 'Association absente ou répétée',
  measurement_reused_across_lines_or_periods: 'Même métré validé réutilisé dans plusieurs lignes ou situations',
  missing_takeoff: 'Métré non retrouvé',
};
const card = 'rounded-xl border border-black/10 bg-white p-3 sm:p-4';
const field = 'w-full rounded-lg border border-black/20 bg-white px-3 py-2 text-sm text-ink';
const btn = 'rounded-lg border border-teal/40 bg-white px-3 py-2 text-sm font-medium text-teal disabled:opacity-40';
const keyFor = (v: Candidate) => [v.eventId, v.takeoffId, v.takeoffRevision, v.workItemId].join('|');
const abbrev = (v: string) => v.slice(0, 8);
const exactQuantity = (v: string | null) => v === null ? '—' : fromMilli(v);

async function call<T>(url: string, method: 'GET' | 'POST', payload?: Record<string, unknown>) {
  const { data } = await supabaseBrowser().auth.getSession();
  if (!data.session) throw new Error('Session expirée : reconnectez-vous.');
  const response = await timedFetch(url, {
    method, cache: 'no-store',
    headers: {
      Authorization: 'Bearer ' + data.session.access_token,
      ...(payload ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const reply = (await response.json().catch(() => ({}))) as { data?: T };
  if (response.status === 401) throw new Error('Session expirée : reconnectez-vous.');
  if (response.status === 403) throw new Error('Rapprochement réservé au Client propriétaire ou Gestionnaire habilité.');
  if (response.status === 409) throw new Error('Situation ou justification modifiée. Actualisez avant de recommencer.');
  if (!response.ok || !reply.data) throw new Error('Rapprochement indisponible : aucune preuve ne sera présumée valide.');
  return reply.data;
}

export default function QuantityEvidencePanel({ projectId, situationId }: { projectId: string; situationId: string }) {
  const [snapshot, setSnapshot] = useState<EvidenceDTO | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [choices, setChoices] = useState<Draft>({});
  const [motifs, setMotifs] = useState<Draft>({});
  const [unlinkMotifs, setUnlinkMotifs] = useState<Draft>({});

  const refresh = useCallback(async () => {
    const data = await call<EvidenceDTO>(
      '/api/projects/native-execution/quantity-evidence?project_id=' + encodeURIComponent(projectId)
      + '&situation_id=' + encodeURIComponent(situationId), 'GET');
    if (data.projectId !== projectId || data.situationId !== situationId) {
      throw new Error('Le serveur a répondu pour une autre situation.');
    }
    setSnapshot(data);
    setError('');
  }, [projectId, situationId]);

  useEffect(() => {
    let active = true;
    setLoading(true); setSnapshot(null); setError(''); setNotice('');
    void refresh().catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : 'Preuves indisponibles.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refresh]);

  const candidates = useMemo(() => snapshot?.candidates ?? [], [snapshot]);
  const associations = useMemo(() => snapshot?.linkedAssociations ?? [], [snapshot]);
  const command = async (
    action: 'link' | 'unlink',
    item: Candidate | Association,
    reason: string,
  ) => {
    if (!snapshot?.canAttest || busy || reason.trim().length < 8) return;
    setBusy(true);setError('');setNotice('');
    try {
      await call('/api/projects/native-execution/quantity-evidence','POST',{
        action, project_id: projectId, situation_id: situationId,
        situation_revision: snapshot.situationRevision,
        line_id: item.lineId, event_id: item.eventId,
        takeoff_id: item.takeoffId, takeoff_revision: item.takeoffRevision,
        work_item_id: item.workItemId, reason: reason.trim(),
        idempotency_key: 'quantity-evidence-' + crypto.randomUUID(),
      });
      setNotice(action === 'link' ? 'Association attestée et historisée.' : 'Association retirée logiquement : historique conservé.');
      setChoices({});setMotifs({});setUnlinkMotifs({});
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Commande non appliquée.');
      // No speculative success or local balance update when server rejects.
      await refresh().catch(() => undefined);
    } finally { setBusy(false); }
  };

  if (loading) return <p className="text-sm text-ink/60" role="status">Vérification des preuves d’exécution…</p>;
  if (!snapshot) return <div className={card} role="status">
    <p className="text-sm text-ink/70">{error || 'Aucun rapprochement disponible.'}</p>
    <button className={btn} type="button" onClick={() => { setLoading(true);void refresh().catch(cause => setError(String(cause))).finally(() => setLoading(false)); }}>Réessayer</button>
  </div>;

  return <section aria-label="Rapprochement des quantités d'exécution" className="space-y-3">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="text-base font-semibold text-ink">Rapprochement des quantités</h3>
      <span className="text-xs text-ink/60">Preuve métier, ni paiement ni validation technique</span>
    </div>
    {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="rounded-lg border border-teal/20 bg-teal/5 p-3 text-sm text-ink">{notice}</p>}
    {snapshot.lines.map(line => {
      const current = candidates.filter(c => c.lineId === line.lineId && !associations.some(a =>
        a.lineId === c.lineId && a.eventId === c.eventId && a.takeoffId === c.takeoffId));
      const select = choices[line.lineId] ?? '';
      const chosen = current.find(c => keyFor(c) === select);
      const note = motifs[line.lineId] ?? '';
      const divergent = line.quantityComparison === 'different' || line.validatedComparison === 'different';
      return <div className={card} key={line.lineId}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="font-medium text-ink">{line.label}</p>
            <p className="text-sm text-ink/70">
              Déclarée : <strong>{exactQuantity(line.reportedMilli)} {line.quantityUnit}</strong>
              {' · '}Validée techniquement : <strong>{exactQuantity(line.validatedMilli)} {line.quantityUnit}</strong>
            </p>
          </div>
          <span className={'rounded-full px-2.5 py-1 text-xs font-semibold ' +
            (line.status === 'linked' && !divergent ? 'bg-green-50 text-green-800' :
              line.status === 'unlinked' ? 'bg-slate-100 text-slate-700' : 'bg-amber-50 text-amber-800')}>
            {line.validatedComparison === 'different' ? 'Écart mesuré / validé' :
              line.quantityComparison === 'different' ? 'Écart mesuré / déclaré' : titles[line.status]}
          </span>
        </div>
        <div className="mt-2 text-xs text-ink/65">
          <span>Interventions : {titles[line.interventionStatus]}</span>
          {' · '}<span>Métrés : {titles[line.takeoffStatus]}</span>
          {line.quantityComparison !== 'not_comparable' &&
            <span>{' · '}Métré vs déclarée : {line.quantityComparison === 'equal' ? 'égal' : 'différent'}</span>}
          {line.validatedComparison !== 'not_comparable' &&
            <span>{' · '}Métré vs validée : {line.validatedComparison === 'equal' ? 'égal' : 'différent'}</span>}
        </div>
        {line.reasons.length > 0 && <ul className="mt-2 list-inside list-disc text-xs text-amber-800">
          {line.reasons.map((r,idx) => <li key={r+'-'+idx}>{reasons[r] ?? 'Vérification requise : ' + r}</li>)}
        </ul>}
        {line.status === 'unlinked' && line.eventIds.length === 0 &&
          <p className="mt-2 text-xs text-ink/60">Aucune intervention référencée. L’absence de lien reste explicite.</p>}
        {snapshot.canAttest && current.length > 0 && <div className="mt-3 space-y-2 border-t border-black/10 pt-3">
          <p className="text-xs font-medium text-ink">Gestionnaire — associer manuellement une preuve d’exécution</p>
          <label className="block text-xs text-ink/70" htmlFor={'qe-candidate-'+line.lineId}>Intervention et métré d’exécution validé</label>
          <select id={'qe-candidate-'+line.lineId} className={field} disabled={busy} value={select}
            onChange={event => setChoices(previous => ({ ...previous,[line.lineId]:event.target.value }))}>
            <option value="">Sélectionner une association précise…</option>
            {current.map(c => <option key={keyFor(c)} value={keyFor(c)}>
              {c.workLabel} ({c.scopeKey}) · {c.value} {c.unit} · événement {abbrev(c.eventId)}
            </option>)}
          </select>
          <label className="block text-xs text-ink/70" htmlFor={'qe-reason-'+line.lineId}>Motif de l’attestation (8 caractères minimum)</label>
          <input id={'qe-reason-'+line.lineId} className={field} disabled={busy} value={note}
            onChange={event => setMotifs(previous => ({ ...previous,[line.lineId]:event.target.value }))}
            maxLength={500} placeholder="Vérification des plans et du relevé de chantier" />
          <button type="button" className={btn} disabled={busy || !chosen || note.trim().length < 8}
            onClick={() => { if (chosen) void command('link',chosen,note); }}>Attester cette association</button>
        </div>}
      </div>;
    })}
    {snapshot.canAttest && associations.length>0 && <div className={card}>
      <h4 className="text-sm font-semibold text-ink">Associations actives (historique préservé)</h4>
      <div className="mt-2 space-y-3">
        {associations.map(item => {
          const key=item.lineId+'|'+item.eventId+'|'+item.takeoffId;
          const note=unlinkMotifs[key] ?? '';
          return <div className="flex flex-col gap-2 border-t border-black/5 pt-2" key={key}>
            <p className="text-xs text-ink/65">Intervention {abbrev(item.eventId)} · métré {abbrev(item.takeoffId)} (révision {item.takeoffRevision})</p>
            <label className="text-xs text-ink/65" htmlFor={'qe-unlink-'+key}>Motif d’annulation logique</label>
            <input id={'qe-unlink-'+key} className={field} value={note} maxLength={500} disabled={busy}
              onChange={event => setUnlinkMotifs(previous => ({ ...previous,[key]:event.target.value }))}
              placeholder="Justificatif remplacé ou association erronée"/>
            <button type="button" className={btn} disabled={busy || note.trim().length < 8}
              onClick={() => void command('unlink',item,note)}>Retirer l’association</button>
          </div>;
        })}
      </div>
    </div>}
    {snapshot.canAttest && snapshot.candidatesTruncated &&
      <p role="status" className="text-xs text-amber-800">Liste limitée à 100 propositions : aucune association supplémentaire ne sera choisie automatiquement.</p>}
    <button className={btn} disabled={busy} type="button" onClick={() => { setLoading(true);void refresh().catch(cause => setError(String(cause))).finally(() => setLoading(false)); }}>
      Actualiser les preuves
    </button>
  </section>;
}
