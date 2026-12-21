'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { engineeringPresentation, isEngineeringFollowup, type EngineeringFollowup,
  type EngineeringTab, type EngineeringRow } from '../../../dao-backend/src/project-journey/engineering-followup';

function sourceHref(projectId: string, row: EngineeringRow) {
  const base = '/app/projects/' + encodeURIComponent(projectId);
  if (row.source === 'decision') return '/app/native-execution/' + encodeURIComponent(projectId) + '?section=planning';
  const prefix = { mandate: 'engineering-mandate-', study: 'engineering-study-', mission: 'engineering-mission-' }[row.source];
  return base + '?tab=equipe#' + prefix + encodeURIComponent(row.sourceId);
}
function formatDay(value?: string | null) {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat('fr-TN', { dateStyle: 'medium' }).format(d);
}

export default function EngineeringFollowupPanel({ projectId, tab, lots }: {
  projectId: string; tab: EngineeringTab; lots: { id: string; title: string }[];
}) {
  const [revision, retry] = useState(0);
  const [state, setState] = useState<{ projectId: string; data: EngineeringFollowup | null; error: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    setState(null);
    supabaseBrowser().rpc('engineering_followup_v1', { p_project_id: projectId, p_limit: 100 })
      .then(({ data, error }) => {
        if (live) setState({ projectId, data: !error && isEngineeringFollowup(data, projectId) ? data : null,
          error: Boolean(error) || !isEngineeringFollowup(data, projectId) });
      }, () => { if (live) setState({ projectId, data: null, error: true }); });
    return () => { live = false; };
  }, [projectId, revision]);
  if (!state || state.projectId !== projectId) return null;
  if (state.error) return <details className="rounded-panel border border-deck-line bg-white p-3 text-sm text-ink">
    <summary className="cursor-pointer">Suivi technique indisponible</summary>
    <button type="button" className="mt-2 font-semibold text-teal" onClick={() => retry(n => n + 1)}>Réessayer</button>
  </details>;
  if (!state.data) return null;
  const view = engineeringPresentation(state.data, tab);
  if (!view.groups.length && !view.note) return null;
  return <section aria-label="Suivi technique" className="rounded-panel border border-deck-line bg-deck-card p-4 sm:p-5">
    <h2 className="text-xl font-bold text-ink">Suivi technique</h2>
    {view.note && <p className="mt-2 text-sm text-ink/70">{view.note}</p>}
    {view.groups.map(group => <div key={group.title} className="mt-4">
      <h3 className="font-semibold text-ink">{group.title}</h3>
      <ul className="mt-1 divide-y divide-deck-line">{group.rows.map(row => {
        const lot = row.requestId ? lots.find(l => l.id === row.requestId)?.title : null;
        return <li key={row.key} className="flex flex-wrap items-start justify-between gap-2 py-2.5">
          <div className="min-w-0"><p className="font-medium text-ink">{row.title}</p>
            <p className="break-words text-sm text-ink/70">{[row.detail, lot, formatDay(row.date)].filter(Boolean).join(' · ')}</p></div>
          <Link className="shrink-0 text-sm font-semibold text-teal hover:underline" href={sourceHref(projectId, row)}>Voir la source →</Link>
        </li>;
      })}</ul>
    </div>)}
    {state.data.truncated && <p className="mt-3 text-xs text-ink/65">Liste limitée. Les dossiers complets restent accessibles dans Équipe.</p>}
  </section>;
}
