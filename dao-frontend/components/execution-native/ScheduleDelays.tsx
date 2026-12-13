'use client';

// #619 C5 — Retards du chantier : chaque report de date (jalon ou activité) avec sa cause, choisie dans une liste fermée.
// Informatif : aucune pénalité, aucun effet contractuel ou financier. Composant autonome : le branchement dans les
// écrans Planning et Aujourd'hui est fait par le fil Navigation. Les droits sont vérifiés par la base.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DataTable, type DataColumn } from '../ui/data-table';
import { StatCard, StatusBadge } from '../ui/layout';
import { Card, SectionHeading } from '../ui';
import { cn } from '../../lib/utils';
import { fieldClass, primaryAction, secondaryAction } from '../../app/app/projects/_components/ProjectUi';
import { WorkItemsError, workItemKey, workItemsApi } from '../work-items/workItemsApi';

export const DELAY_CAUSE_LABELS: Record<string, string> = {
  weather: 'Intempéries', client_decision: 'Décision du Client', client_payment_or_access: 'Accès ou disponibilité du site',
  materials_supply: 'Approvisionnement matériaux', labour_availability: 'Main-d’œuvre disponible', permit_authority: 'Autorisation ou administration',
  design_change: 'Changement de conception', scope_change: 'Modification de périmètre', previous_trade: 'Corps d’état précédent',
  technical_hazard: 'Aléa technique', force_majeure: 'Force majeure', other: 'Autre',
};
export type DelayItem = {
  subjectKind: 'milestone_event' | 'activity_revision'; subjectId: string; awardItemId: string; title: string | null;
  previousDate: string; newDate: string; daysLate: number; at: string; cause: string | null; comment: string | null; causeRole: 'client' | 'contractor' | null;
  causeAt: string | null; history: Array<{ at: string; cause: string; comment: string | null; role: string }>; canRecord: boolean;
};
export type DelaysSnapshot = { projectId: string; items: DelayItem[]; summary: Array<{ cause: string; count: number; days: number }> };
const date = (value: string) => new Date(value).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });

export default function ScheduleDelays({ projectId }: { projectId: string }) {
  const [snapshot, setSnapshot] = useState<DelaysSnapshot | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'forbidden' | 'error'>('loading');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<DelayItem | null>(null);
  const [cause, setCause] = useState('weather');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const path = `/api/projects/schedule-delays?project_id=${encodeURIComponent(projectId)}`;
  const reload = useCallback(async () => {
    try { setSnapshot(await workItemsApi<DelaysSnapshot>(path)); setState('ready'); }
    catch (e: any) { if (e instanceof WorkItemsError && (e.status === 403 || e.status === 401)) setState('forbidden'); else { setState('error'); setError(e?.message ?? 'Indisponible.'); } }
  }, [path]);
  useEffect(() => { void reload(); }, [reload]);

  const items = snapshot?.items ?? [];
  const totalDays = items.reduce((n, i) => n + i.daysLate, 0);
  const without = items.filter(i => !i.cause).length;
  const columns = useMemo<DataColumn<DelayItem>[]>(() => [
    { id: 'title', header: 'Élément', cell: i => <span className="font-semibold text-ink">{i.title ?? (i.subjectKind === 'milestone_event' ? 'Jalon' : 'Activité')}</span>, sortValue: i => i.title ?? '' },
    { id: 'kind', header: 'Type', hideBelow: 'md', cell: i => i.subjectKind === 'milestone_event' ? 'Jalon' : 'Activité' },
    { id: 'dates', header: 'Report', cell: i => <span>{date(i.previousDate)} → {date(i.newDate)}</span>, sortValue: i => i.newDate },
    { id: 'days', header: 'Retard', align: 'right', cell: i => `+${i.daysLate} j`, sortValue: i => i.daysLate },
    { id: 'cause', header: 'Cause', cell: i => i.cause ? <span>{DELAY_CAUSE_LABELS[i.cause] ?? i.cause}{i.comment ? <span className="text-ink/60"> · {i.comment}</span> : null}</span> : <StatusBadge tone="waiting">Cause à renseigner</StatusBadge>, sortValue: i => i.cause ?? '' },
    { id: 'action', header: <span className="sr-only">Action</span>, align: 'right', cell: i => i.canRecord ? <button type="button" className={secondaryAction} onClick={() => { setEditing(i); setCause(i.cause ?? 'weather'); setComment(''); setError(''); }}>{i.cause ? 'Corriger' : 'Renseigner'}</button> : null },
  ], []);

  async function save() {
    if (!editing) return;
    setBusy(true); setError('');
    try {
      setSnapshot(await workItemsApi<DelaysSnapshot>('/api/projects/schedule-delays', { idempotencyKey: workItemKey('dc'), subjectKind: editing.subjectKind, subjectId: editing.subjectId, cause, ...(comment.trim() ? { comment: comment.trim() } : {}) }));
      setEditing(null);
    } catch (e: any) { setError(e?.message ?? 'Opération refusée.'); } finally { setBusy(false); }
  }
  const commentOk = (cause !== 'other' || comment.trim().length >= 3) && (comment.trim() === '' || comment.trim().length >= 3);

  return <Card className="space-y-4 p-5 sm:p-6" data-testid="schedule-delays">
    <SectionHeading title="Retards et leurs causes" description="Chaque report de date est expliqué par une cause de la liste. Information partagée entre le Client et l’Artisan : aucune pénalité, aucun effet sur le contrat ni sur l’échéancier." />
    {state === 'loading' && <p role="status" className="text-sm text-ink/60">Chargement…</p>}
    {state === 'forbidden' && <p className="text-sm text-ink/60">Aucun lot attribué dont vous êtes partie sur ce chantier.</p>}
    {state === 'error' && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {state === 'ready' && snapshot && <>
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Reports de date" value={items.length} />
        <StatCard label="Jours cumulés" value={`${totalDays} j`} tone={totalDays > 0 ? 'waiting' : 'neutral'} />
        <StatCard label="Sans cause" value={without} tone={without > 0 ? 'action' : 'success'} hint={snapshot.summary[0]?.cause && snapshot.summary[0].cause !== 'unknown' ? `Première cause : ${DELAY_CAUSE_LABELS[snapshot.summary[0].cause] ?? snapshot.summary[0].cause}` : undefined} />
      </div>
      <DataTable label="Retards du chantier" rows={items} columns={columns} rowKey={i => i.subjectId} searchText={i => `${i.title ?? ''} ${DELAY_CAUSE_LABELS[i.cause ?? ''] ?? ''}`} initialSort={{ columnId: 'days', direction: 'desc' }} empty="Aucun report de date : tout est conforme au calendrier annoncé." />
    </>}
    {editing && <div className="rounded-xl bg-sand p-4" role="group" aria-label="Renseigner la cause du retard" data-testid="delay-cause-form">
      <p className="text-sm font-semibold text-ink">{editing.title ?? 'Report'} · +{editing.daysLate} j</p>
      <label className="mt-2 block text-xs font-semibold text-ink/70">Cause<select className={cn(fieldClass, 'mt-1')} value={cause} onChange={e => setCause(e.target.value)}>{Object.entries(DELAY_CAUSE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label className="mt-2 block text-xs font-semibold text-ink/70">{cause === 'other' ? 'Précision (obligatoire)' : 'Précision (facultative)'}<textarea className={cn(fieldClass, 'mt-1 min-h-16')} maxLength={1000} value={comment} onChange={e => setComment(e.target.value)} /></label>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      <div className="mt-3 flex flex-col gap-2 sm:flex-row"><button type="button" className={primaryAction} disabled={busy || !commentOk} onClick={() => void save()}>Enregistrer la cause</button>
        <button type="button" className={secondaryAction} onClick={() => setEditing(null)}>Annuler</button></div>
    </div>}
  </Card>;
}
