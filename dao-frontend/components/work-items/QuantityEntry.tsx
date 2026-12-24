'use client';
// E3 (#619) : quantité saisie directement, sans métré détaillé. Même moteur de métrés (btp_takeoffs),
// provenance « saisie », aucun prix créé. La base revérifie droits, unité, gel après attribution.
import { timedFetch } from '../../lib/timed-fetch';
import { useState } from 'react';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { fieldClass, primaryAction } from '../../app/app/projects/_components/ProjectUi';
import { UNIT_SYMBOLS } from '../../../dao-backend/src/btp-takeoff-ui/presentation';
import { workItemKey, type WorkItem } from './workItemsApi';

export default function QuantityEntry({ projectId, item, onSaved }: { projectId: string; item: WorkItem; onSaved: () => void | Promise<void> }) {
  const [value, setValue] = useState(''); const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [done, setDone] = useState('');
  const unit = item.unitCode ? (UNIT_SYMBOLS as Record<string, string>)[item.unitCode] ?? item.unitCode : '';
  async function save() {
    setBusy(true); setError(''); setDone('');
    try {
      const { data } = await supabaseBrowser().auth.getSession();
      if (!data.session) throw new Error('Session expirée. Reconnectez-vous.');
      const res = await timedFetch('/api/btp/takeoffs', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + data.session.access_token },
        body: JSON.stringify({ action: 'enter_quantity', project_id: projectId, work_item_id: item.id, label: item.label.slice(0, 160), quantity: { value: value.replace(',', '.').trim(), unit: item.unitCode }, reference: reference.trim() || undefined, idempotency_key: workItemKey('quantity') }) });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error ?? 'Quantité refusée.');
      setDone('Quantité enregistrée (saisie). Elle suit le même circuit de validation que les métrés.'); setValue(''); setReference(''); await onSaved();
    } catch (e: any) { setError(e?.message ?? 'Quantité refusée.'); } finally { setBusy(false); }
  }
  return <div className="space-y-2 rounded-lg border border-ink/10 p-3">
    <h3 className="text-sm font-bold text-ink">Saisir une quantité</h3>
    <p className="text-xs text-ink/60">Sans dimensions : vous indiquez directement la quantité. Provenance « saisie », aucun prix n’est créé.</p>
    <div className="flex items-center gap-2"><input className={fieldClass} inputMode="decimal" aria-label="Quantité" placeholder="Quantité" value={value} onChange={e => setValue(e.target.value)} /><span className="text-sm text-ink/70">{unit}</span></div>
    <input className={fieldClass} aria-label="Référence (plan, devis…)" placeholder="Référence (facultatif)" maxLength={500} value={reference} onChange={e => setReference(e.target.value)} />
    <button type="button" className={primaryAction} disabled={busy || !value.trim()} onClick={() => void save()}>Enregistrer la quantité</button>
    {error && <p role="alert" className="text-xs text-red-700">{error}</p>}{done && <p role="status" className="text-xs text-ink/70">{done}</p>}
  </div>;
}
