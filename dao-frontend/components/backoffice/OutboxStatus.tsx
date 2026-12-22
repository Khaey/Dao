'use client';
import { useEffect, useState } from 'react';
import { readBackoffice, actionLabels, noticeStatusLabels } from '../../lib/backoffice';
import { Card, DataTable, StatusBadge, ToolButton, type DataColumn, type StatusTone } from '../ui';

// #619 U1 — file des emails de suivi en tableau (gestion) ; la lecture reste celle du back-office (Admin seulement).
const tones: Record<string, StatusTone> = { failed: 'problem', sent: 'success', sending: 'action', pending: 'waiting' };
const formatDate = (value: string) => new Date(value).toLocaleString('fr-TN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const columns: DataColumn<any>[] = [
  { id: 'kind', header: 'Email', sortValue: r => actionLabels[r.kind] || r.kind, cell: r => <><span className="block font-medium">{actionLabels[r.kind] || r.kind}</span>{r.error_code && <span className="block break-all text-xs text-red-700 sm:hidden">{r.error_code}</span>}</> },
  { id: 'status', header: 'État', sortValue: r => noticeStatusLabels[r.status] || r.status, cell: r => <StatusBadge vivid tone={tones[r.status] ?? 'neutral'}>{noticeStatusLabels[r.status] || r.status}</StatusBadge> },
  { id: 'attempts', header: 'Tentatives', align: 'right', hideBelow: 'md', width: '7rem', sortValue: r => Number(r.attempts), cell: r => r.attempts },
  { id: 'created', header: 'Créé le', hideBelow: 'md', sortValue: r => r.created_at, cell: r => <span className="whitespace-nowrap tabular-nums">{formatDate(r.created_at)}</span> },
  { id: 'error', header: 'Erreur', hideBelow: 'sm', sortValue: r => r.error_code || '', cell: r => r.error_code ? <span className="break-all text-red-700">{r.error_code}</span> : <span className="text-black/45">—</span> },
];

export default function OutboxStatus() {
  const [rows, setRows] = useState<any[]>([]), [state, setState] = useState<'loading' | 'ready' | 'denied'>('loading'), [error, setError] = useState(''), [refreshing, setRefreshing] = useState(false);
  async function load() { setRefreshing(true); try { const r = await readBackoffice('outbox'); setState('ready'); setRows(r.rows); setError(''); } catch (e: any) { setState(s => s === 'ready' ? s : 'denied'); setError(e.message); } finally { setRefreshing(false); } }
  useEffect(() => { void load(); }, []);
  if (state === 'loading') return <Card aria-busy="true" className="h-40 animate-pulse bg-sand/40" />;
  if (state === 'denied') return <Card><h2 className="text-xl font-bold">Accès réservé</h2><p className="mt-2 text-sm text-black/60">Le suivi des emails est réservé à l’Admin D.A.O.</p></Card>;
  return <section className="space-y-3" aria-labelledby="outbox-heading">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h2 id="outbox-heading" className="text-xl font-bold">Emails de suivi</h2><p className="mt-1 text-sm text-black/60">Les envois sont traités après la validation métier. Les erreurs sont réessayées au plus cinq fois.</p></div>
      <ToolButton onClick={() => void load()} disabled={refreshing}>Actualiser les emails</ToolButton>
    </div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <DataTable deck className="bg-deck-card" label="Emails de suivi" rows={rows} rowKey={r => r.id} columns={columns} loading={refreshing} initialSort={{ columnId: 'created', direction: 'desc' }} empty="Aucun email en file." />
  </section>;
}
