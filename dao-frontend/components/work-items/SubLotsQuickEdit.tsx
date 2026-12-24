'use client';

// #619 E7 — Sous-lots dans l'arbre : créer, renommer et réordonner en place, depuis l'écran « Ouvrages et quantités ».
// Au-dessus de la commande existante `replace_client_request_sub_lots_v1` (conservée, via PUT /api/projects/requests/sub-lots) :
// chaque action envoie la liste complète avec la version attendue du lot ; description et budget existants sont conservés tels quels.
// Retirer un sous-lot et modifier sa description restent dans l'éditeur de lot. Refus serveur après publication ou attribution.
import { timedFetch } from '../../lib/timed-fetch';
import { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { cn } from '../../lib/utils';
import { fieldClass, primaryAction } from '../../app/app/projects/_components/ProjectUi';
import { ToolButton } from '../ui/layout';

export type SubLotItem = { id: string; title: string; scope: string; budgetMillimes: string | null; itemCount?: number };
export type SubLotsSnapshot = { requestVersionId: string; canEdit: boolean; items: SubLotItem[] };

export async function subLotsApi(method: 'GET' | 'PUT', requestId: string, body?: unknown): Promise<SubLotsSnapshot> {
  const { data } = await supabaseBrowser().auth.getSession();
  if (!data.session) throw new Error('Session expirée. Reconnectez-vous.');
  const response = await timedFetch(method === 'GET' ? `/api/projects/requests/sub-lots?request_id=${requestId}` : '/api/projects/requests/sub-lots', {
    method, cache: 'no-store', headers: { Authorization: 'Bearer ' + data.session.access_token, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await response.json().catch(() => ({})) as { data?: SubLotsSnapshot; error?: string };
  if (response.status === 409) throw Object.assign(new Error('Le lot a changé entre-temps : les sous-lots ont été rechargés, recommencez.'), { conflict: true });
  if (!response.ok || !payload.data) throw new Error(payload.error || 'Sous-lots temporairement indisponibles.');
  return payload.data;
}

export default function SubLotsQuickEdit({ requestId, lotTitle, counts, onChanged }: {
  requestId: string; lotTitle: string; counts: Record<string, number>; onChanged: () => Promise<void> | void;
}) {
  const [snap, setSnap] = useState<SubLotsSnapshot | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const [names, setNames] = useState<Record<string, string>>({}); const [fresh, setFresh] = useState('');
  const load = useCallback(async () => { try { const s = await subLotsApi('GET', requestId); setSnap(s); setNames(Object.fromEntries(s.items.map(i => [i.id, i.title]))); setError(''); } catch (e: any) { setError(e.message); } }, [requestId]);
  useEffect(() => { void load(); }, [load]);

  async function save(items: Array<Partial<SubLotItem> & { title: string }>) {
    if (!snap?.canEdit || busy) return;
    setBusy(true); setError('');
    try {
      const next = await subLotsApi('PUT', requestId, { requestId, expectedRequestVersionId: snap.requestVersionId,
        items: items.map(i => ({ id: i.id ?? null, title: i.title.trim(), scope: (i.scope ?? i.title).trim(), budgetMillimes: i.budgetMillimes ?? null })) });
      setSnap(next); setNames(Object.fromEntries(next.items.map(i => [i.id, i.title]))); setFresh('');
      await onChanged();
    } catch (e: any) { setError(e.message); if (e.conflict) await load(); } finally { setBusy(false); }
  }
  const items = snap?.items ?? [];
  const move = (index: number, delta: number) => { const next = items.slice(); const t = index + delta; if (t < 0 || t >= next.length) return; [next[index], next[t]] = [next[t], next[index]]; return save(next); };
  const rename = (item: SubLotItem) => { const title = (names[item.id] ?? '').trim(); if (title.length < 2 || title === item.title) { setNames(n => ({ ...n, [item.id]: item.title })); return; } return save(items.map(i => i.id === item.id ? { ...i, title } : i)); };

  return <section aria-label={`Sous-lots du lot ${lotTitle}`} className="rounded-panel border border-black/10 bg-white p-4" data-testid="sublots-quick-edit">
    <p className="text-sm font-semibold text-ink">Sous-lots de « {lotTitle} » <span className="font-normal text-ink/60">(facultatifs)</span></p>
    {error && <p role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
    {snap && !snap.canEdit && <p className="mt-2 text-xs text-ink/65">Ce lot n’est plus modifiable : ses sous-lots sont figés.</p>}
    <ul className="mt-2 space-y-1.5">{items.map((item, index) => <li key={item.id} className="flex items-center gap-2">
      <input className={cn(fieldClass, 'min-h-10 flex-1')} value={names[item.id] ?? item.title} maxLength={120} disabled={!snap?.canEdit || busy} aria-label={`Nom du sous-lot ${item.title}`}
        onChange={e => setNames(n => ({ ...n, [item.id]: e.target.value }))} onBlur={() => void rename(item)} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
      <span className="w-20 shrink-0 text-xs text-ink/60">{counts[item.id] ?? 0} ouvrage(s)</span>
      <ToolButton disabled={!snap?.canEdit || busy || index === 0} onClick={() => void move(index, -1)} aria-label={`Monter ${item.title}`}><ArrowUp size={14} aria-hidden="true" /></ToolButton>
      <ToolButton disabled={!snap?.canEdit || busy || index === items.length - 1} onClick={() => void move(index, 1)} aria-label={`Descendre ${item.title}`}><ArrowDown size={14} aria-hidden="true" /></ToolButton>
    </li>)}</ul>
    {snap?.canEdit && <form className="mt-3 flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); if (fresh.trim().length >= 2) void save([...items, { title: fresh }]); }}>
      <input className={cn(fieldClass, 'min-h-10 min-w-[12rem] flex-1')} value={fresh} maxLength={120} onChange={e => setFresh(e.target.value)} placeholder="Nouveau sous-lot : Cuisine, Salle de bain…" aria-label="Nouveau sous-lot" />
      <button type="submit" className={primaryAction} disabled={busy || fresh.trim().length < 2}><Plus size={15} aria-hidden="true" />Ajouter</button></form>}
    <p className="mt-2 text-xs text-ink/60">Le renommage et l’ordre s’enregistrent tout de suite ; la description et le budget d’un sous-lot restent dans l’éditeur du lot.</p>
  </section>;
}
