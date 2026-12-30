'use client';
// L'Admin choisit la commission d'un chantier après en avoir parlé avec le Client.
import { useEffect, useState, type FormEvent } from 'react';
import { tndToMillimes } from '../../lib/bid-sub-lots';
import { addVat, COMMISSION_API, commissionOn, parsePercent, percentText, type Commission, type CommissionMode, type CommissionTerms } from '../../lib/commission';
import { formatMillimes } from '../../lib/money';
import { cn } from '../../lib/utils';
import { field, label, Primary } from '../payments/parts';
import { Card, StatusBadge, ToolButton } from '../ui';
import { workItemKey, workItemsApi } from '../work-items/workItemsApi';

const modes: Array<{ mode: CommissionMode; name: string; help: string }> = [
  { mode: 'percent', name: 'À chaque paiement', help: 'Un pourcentage de chaque somme versée à l’Artisan.' },
  { mode: 'fixed', name: 'À la signature', help: 'Un montant fixe, payé une fois à la signature du contrat.' },
  { mode: 'none', name: 'Sans commission', help: 'Le Client ne paie rien à D.A.O.' },
];
const sample = '10000000';

function current(c: CommissionTerms) {
  if (c.mode === 'percent') return `${percentText(c.rateBps ?? 0)} HT à chaque paiement`;
  if (c.mode === 'fixed') return `${formatMillimes(c.fixedMillimes)} HT à la signature`;
  return 'Sans commission';
}

export default function CommissionSetting({ projectId }: { projectId: string }) {
  const [saved, setSaved] = useState<Commission | null>(null);
  const [editing, setEditing] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const [mode, setMode] = useState<CommissionMode>('none'), [rate, setRate] = useState(''), [amount, setAmount] = useState('');
  useEffect(() => { let live = true; workItemsApi<Commission>(`${COMMISSION_API}?project_id=${encodeURIComponent(projectId)}`).then(c => { if (live) setSaved(c?.mode ? c : null); }, () => undefined); return () => { live = false; }; }, [projectId]);
  if (!saved) return null;
  function edit() { const suggested = !saved!.termsId && saved!.defaults?.percent ? saved!.defaults.percent * 100 : 0; setMode(suggested ? 'percent' : saved!.mode); setRate(suggested ? String(suggested / 100) : saved!.rateBps ? String(saved!.rateBps / 100).replace('.', ',') : ''); setAmount(saved!.fixedMillimes ? String(Number(saved!.fixedMillimes) / 1000).replace('.', ',') : ''); setError(''); setMessage(''); setEditing(true); }
  const rateBps = parsePercent(rate), fixed = tndToMillimes(amount.replace(/\s/g, '')), fixedOk = fixed !== null && fixed > 0;
  const vatBps = saved.defaults?.vatBps ?? saved.vatBps;
  const ready = mode === 'none' || (mode === 'percent' ? rateBps !== null : fixedOk);
  const parts = mode === 'percent' ? commissionOn(sample, { ...saved, mode, rateBps, vatBps }) : mode === 'fixed' && fixedOk ? addVat(BigInt(fixed!), vatBps) : null;
  async function save(event: FormEvent) {
    event.preventDefault(); if (!ready || busy) return;
    setBusy(true); setError('');
    try {
      setSaved(await workItemsApi<Commission>(COMMISSION_API, { action: 'set', idempotencyKey: workItemKey('commission-set'), projectId, mode, ...(mode === 'percent' ? { rateBps } : mode === 'fixed' ? { fixedMillimes: String(fixed) } : {}) }));
      setEditing(false); setMessage(mode === 'none' ? 'Enregistré : aucune commission sur ce chantier.' : 'Enregistré. Le Client doit accepter avant que la commission s’applique.');
    } catch (e: any) { setError(e?.message ?? 'Enregistrement refusé.'); } finally { setBusy(false); }
  }
  return <Card className="space-y-4 p-5 sm:p-6" data-testid="commission-setting">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0"><h2 className="text-lg font-bold">Commission D.A.O.</h2>
        {!editing && <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink"><strong>{current(saved)}</strong>{saved.mode !== 'none' && <StatusBadge vivid tone={saved.accepted ? 'success' : 'waiting'}>{saved.accepted ? 'Acceptée par le Client' : 'En attente du Client'}</StatusBadge>}</p>}</div>
      {!editing && (saved.locked ? <span className="text-sm text-ink/70">Déjà payée</span> : <ToolButton onClick={edit}>Modifier</ToolButton>)}
    </div>
    {message && <p role="status" className="rounded-field border border-deck-line border-l-4 border-l-deck-green px-3.5 py-2.5 text-sm text-ink">{message}</p>}
    {editing && <form onSubmit={save} className="space-y-4 text-sm" aria-label="Commission du chantier">
      <fieldset><legend className="mb-2 text-ink/75">Payée par le Client, selon votre accord avec lui.</legend><div className="grid gap-2 sm:grid-cols-3">{modes.map(m => <label key={m.mode} className={cn('flex cursor-pointer items-start gap-2.5 rounded-field border p-3', mode === m.mode ? 'border-vif bg-deck-open' : 'border-deck-line')}>
        <input type="radio" name="commission-mode" className="mt-0.5 h-4 w-4 flex-none accent-vif" checked={mode === m.mode} onChange={() => setMode(m.mode)} /><span className="min-w-0"><strong className="text-ink">{m.name}</strong><span className="block text-ink/70">{m.help}</span></span></label>)}</div></fieldset>
      {mode === 'percent' && <label className={cn(label, 'max-w-xs')}>Pourcentage HT<input className={cn(field, 'tabular-nums')} inputMode="decimal" value={rate} aria-invalid={rate !== '' && rateBps === null} onChange={e => setRate(e.target.value)} placeholder="2" /></label>}
      {mode === 'fixed' && <label className={cn(label, 'max-w-xs')}>Montant fixe HT (TND)<input className={cn(field, 'tabular-nums')} inputMode="decimal" value={amount} aria-invalid={amount !== '' && !fixedOk} onChange={e => setAmount(e.target.value)} placeholder="1 200" /></label>}
      {parts && <p className="text-ink" data-testid="commission-example">{mode === 'percent' ? <>Exemple : pour {formatMillimes(sample)} versés à l’Artisan, le Client paie en plus <strong>{formatMillimes(String(parts.total))}</strong> à D.A.O., TVA comprise.</> : <>Le Client paie <strong>{formatMillimes(String(parts.total))}</strong> à D.A.O., TVA comprise, une seule fois.</>}</p>}
      <p className="text-xs text-ink/60">{saved.inForce && !saved.accepted ? `En attendant sa réponse, l’ancienne commission s’applique : ${current(saved.inForce)}. ` : ''}Le changement vaut pour la suite. Les paiements déjà faits ne changent pas.</p>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2"><Primary type="submit" disabled={busy || !ready}>{busy ? 'Enregistrement…' : 'Enregistrer'}</Primary><ToolButton disabled={busy} onClick={() => setEditing(false)}>Annuler</ToolButton></div>
    </form>}
  </Card>;
}
