'use client';
// L'Admin confirme les commissions virées par les Clients. Rien ne s'affiche tant qu'il n'y en a aucune.
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { COMMISSION_API, type CommissionAdmin, type CommissionTransfer } from '../../lib/commission';
import { formatMillimes } from '../../lib/money';
import { day, ReasonForm } from '../payments/parts';
import { Card, SidePanel, ToolButton, useConfirm } from '../ui';
import { workItemKey, workItemsApi } from '../work-items/workItemsApi';

export default function CommissionTransfers() {
  const [data, setData] = useState<CommissionAdmin | null>(null);
  const [error, setError] = useState(''), [status, setStatus] = useState(''), [busy, setBusy] = useState(false);
  const [refusing, setRefusing] = useState<CommissionTransfer | null>(null);
  const [ask, dialog] = useConfirm();
  const load = useCallback(async () => { try { setData(await workItemsApi<CommissionAdmin>(COMMISSION_API)); } catch (e: any) { setError(e.message); } }, []);
  useEffect(() => { void load(); }, [load]);
  async function send(body: Record<string, unknown>, done: string) {
    setBusy(true); setError(''); setStatus('');
    try { setData(await workItemsApi<CommissionAdmin>(COMMISSION_API, { ...body, idempotencyKey: workItemKey('commission') })); setStatus(done); return true; }
    catch (e: any) { await load(); setError(e.message); return false; } finally { setBusy(false); }
  }
  const rows = data?.rows ?? [], received = data?.receivedMillimes ?? '0';
  if (!error && !status && !rows.length && received === '0') return null;
  return <Card className="space-y-3 p-4" data-testid="commission-transfers">{dialog}
    <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-lg font-bold text-ink">Commissions à vérifier</h2><p className="text-sm tabular-nums text-ink/70">Reçu cette année : {formatMillimes(received)}</p></div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {status && <p role="status" className="text-sm font-semibold text-emerald-800">{status}</p>}
    {rows.length === 0 ? !error && <p className="text-sm text-ink/70">Aucun virement à vérifier.</p> : <ul className="divide-y divide-deck-line border-y border-deck-line">{rows.map(row => <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm text-ink">
      <span className="min-w-0"><Link href={`/app/dao/projects/${row.projectId}`} className="font-semibold text-teal hover:underline">{row.project}</Link><span className="block text-ink/70">{row.client} · {row.reference} · signalé le {day(row.declaredAt)}</span></span>
      <strong className="tabular-nums sm:ml-auto">{formatMillimes(row.amountMillimes)}</strong>
      <span className="flex flex-wrap gap-2"><ToolButton disabled={busy} onClick={async () => { if (await ask({ title: 'Virement bien reçu ?', text: `${row.client} : ${formatMillimes(row.amountMillimes)}, référence ${row.reference}, pour ${row.project}.`, confirm: 'Oui, reçu', danger: false })) await send({ action: 'confirm', transferId: row.id }, `Commission reçue pour ${row.project}.`); }}>Virement reçu</ToolButton>
        <ToolButton disabled={busy} onClick={() => setRefusing(row)}>Non reçu</ToolButton></span></li>)}</ul>}
    <SidePanel open={!!refusing} label="Virement non reçu" onClose={() => setRefusing(null)} title={<h2 className="text-lg font-bold">Virement non reçu : {refusing?.project}</h2>}>
      {refusing && <><p className="text-sm text-ink/75">Le Client voit votre motif et peut signaler un nouveau virement.</p>
        <ReasonForm title="Motif" submit="Confirmer" busy={busy} onCancel={() => setRefusing(null)} onSubmit={async reason => { if (await send({ action: 'reject', transferId: refusing.id, reason }, `Virement refusé pour ${refusing.project}.`)) setRefusing(null); }} /></>}
    </SidePanel>
  </Card>;
}
