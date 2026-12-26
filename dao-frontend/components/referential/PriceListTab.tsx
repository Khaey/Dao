'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { cn } from '../../lib/utils';
import { projectApi } from '../../lib/collaboration';
import { formatMillimes } from '../../lib/money';
import { SIMULATOR_PRICE_CODES, referenceRanges } from '../../../dao-backend/src/simulator/dao-estimates';
import { Button as BaseButton, Card, DataTable, Input, type DataColumn } from '../ui';

// #836 — liste unique des prix estimés : un changement ici met à jour l'estimation d'un chantier ET le simulateur.
type Version = { revision: number; amount: number; min: number; max: number; at: string; actor: string | null; reason: string | null };
type Price = { code: string; unitCode: string; label: string; conditions: string; revision: number; amount: number; min: number; max: number; history: Version[] };
type PriceList = { prices: Price[] };

const UNITS: Record<string, string> = { m: 'le mètre', m2: 'le m²', m3: 'le m³', unit: 'l’unité', package: 'le forfait' };
/** Exemples montrés avant d'enregistrer : l'effet du nouveau prix sur le simulateur. */
const EXAMPLES: Array<[key: string, label: string]> = [['construction.house.confort', 'Maison neuve confort, au m²'], ['renovation.apartment.full', 'Appartement à refaire, au m²'], ['renovation.bathroom.all', 'Salle de bain à refaire'],
  ['renovation.kitchen.all', 'Cuisine à refaire'], ['building.housing.confort', 'Immeuble confort, au m²'], ['other.pool.concrete', 'Piscine en béton, au m²'], ['other.hangar.metal', 'Hangar métallique, au m²'],
  ['other.fence_wall.medium', 'Mur de clôture, au mètre'], ['renovation.facade.all', 'Façade, au m²']];
const day = (value: string) => new Date(value).toLocaleDateString('fr-FR');
const range = (min: number, max: number) => `${formatMillimes(min)} à ${formatMillimes(max)}`;
const toText = (millimes: number) => String(millimes / 1000).replace('.', ',');
/** Dinars saisis → millimes entiers ; null si la saisie n'est pas un montant positif au millime près. */
const toMillimes = (text: string) => { const clean = text.replace(/\s/g, '').replace(',', '.'); if (!/^\d{1,9}(\.\d{1,3})?$/.test(clean)) return null; const n = Math.round(Number(clean) * 1000); return n > 0 ? n : null; };
function Button({ className, ...props }: React.ComponentProps<typeof BaseButton>) { return <BaseButton className={cn('rounded-field bg-vif font-bold hover:bg-teal', className)} {...props} />; }

export default function PriceListTab() {
  const [data, setData] = useState<PriceList | null>(null), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { setData(await projectApi<PriceList>('/api/dao/simulator', { action: 'price_list' })); setError(''); }
    catch (e: any) { setError(e.message || 'Prix indisponibles.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const selected = data?.prices.find(p => p.code === open) ?? null;
  const columns: DataColumn<Price>[] = [
    { id: 'label', header: 'Ouvrage', sortValue: p => p.label, cell: p => <><span className="font-bold">{p.label}</span><span className="block text-xs text-black/55">{p.conditions}</span></> },
    { id: 'amount', header: 'Prix moyen HT', stackLabel: 'Prix moyen HT', align: 'right', sortValue: p => p.amount, cell: p => <span className="whitespace-nowrap"><strong>{formatMillimes(p.amount)}</strong> <span className="text-xs text-black/55">{UNITS[p.unitCode] ?? p.unitCode}</span></span> },
    { id: 'range', header: 'Fourchette HT', align: 'right', hideBelow: 'md', cell: p => <span className="whitespace-nowrap">{range(p.min, p.max)}</span> },
    { id: 'use', header: 'Utilisé par', hideBelow: 'lg', cell: p => [p.code.startsWith('btp_work_') ? 'Chantiers' : '', SIMULATOR_PRICE_CODES.has(p.code) ? 'Simulateur' : ''].filter(Boolean).join(' et ') },
    { id: 'changed', header: 'Modifié', hideBelow: 'lg', sortValue: p => p.history[0]?.at, cell: p => p.revision === 1 ? <span className="whitespace-nowrap text-black/50">Prix de départ</span> : <>{day(p.history[0].at)}<span className="block text-xs text-black/55">{p.history[0].actor}</span></> },
    { id: 'action', header: <span className="sr-only">Action</span>, align: 'right', cell: p => <button type="button" aria-label={`Modifier le prix : ${p.label}`} className="min-h-10 rounded-xl px-3 text-sm font-semibold text-teal hover:bg-teal/5" onClick={() => { setNotice(''); setOpen(p.code); }}>Modifier</button> },
  ];
  return <div className="space-y-4">
    <p className="text-sm text-black/65">Une seule liste pour l’estimation d’un chantier et le simulateur. Changez un prix ici : les deux suivent aussitôt. Ce sont des prix estimés, pas des tarifs vérifiés.</p>
    {error ? <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{error}</p> : null}
    <p role="status" aria-live="polite" className={notice ? 'rounded-field bg-teal/10 p-3 text-sm text-teal' : 'sr-only'}>{notice}</p>
    {data && selected ? <PriceForm key={`${selected.code}.${selected.revision}`} price={selected} prices={data.prices} onClose={() => setOpen(null)}
      onSaved={next => { setData(next); setOpen(null); setNotice(`Prix enregistré : ${selected.label}. L’estimation d’un chantier et le simulateur l’utilisent maintenant.`); }} onStale={load} /> : null}
    {data ? <DataTable deck label="Prix estimés" rows={data.prices} rowKey={p => p.code} columns={columns} searchText={p => `${p.label} ${p.conditions}`} empty="Aucun prix." /> : !error ? <p role="status">Chargement des prix…</p> : null}
  </div>;
}

function PriceForm({ price, prices, onClose, onSaved, onStale }: { price: Price; prices: Price[]; onClose: () => void; onSaved: (next: PriceList) => void; onStale: () => Promise<void> }) {
  const [amount, setAmount] = useState(toText(price.amount)), [min, setMin] = useState(toText(price.min)), [max, setMax] = useState(toText(price.max));
  const [reason, setReason] = useState(''), [saving, setSaving] = useState(false), [error, setError] = useState('');
  const next = { amount: toMillimes(amount), min: toMillimes(min), max: toMillimes(max) };
  // La fourchette suit le prix moyen, au dinar près au-dessus de 10 dinars ; elle reste modifiable.
  function changeAmount(text: string) {
    setAmount(text);
    const value = toMillimes(text);
    if (!value) return;
    const step = value >= 10_000 ? 1000 : 1;
    const scale = (bound: number) => Math.round(bound * value / price.amount / step) * step;
    setMin(toText(Math.max(1, Math.min(value, scale(price.min))))); setMax(toText(Math.max(value, scale(price.max))));
  }
  const ordered = next.amount != null && next.min != null && next.max != null && next.min <= next.amount && next.amount <= next.max;
  const changed = next.amount !== price.amount || next.min !== price.min || next.max !== price.max;
  const percent = next.amount ? Math.round((next.amount / price.amount - 1) * 100) : 0;
  const effects = useMemo(() => {
    if (!next.amount || next.amount === price.amount) return [];
    const map = Object.fromEntries(prices.map(p => [p.code, p.amount]));
    const before = referenceRanges(map), after = referenceRanges({ ...map, [price.code]: next.amount });
    return EXAMPLES.filter(([key]) => String(before[key]) !== String(after[key])).slice(0, 4).map(([key, label]) => ({ label, before: range(...before[key]), after: range(...after[key]) }));
  }, [next.amount, price, prices]);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!ordered || !changed) return;
    setSaving(true); setError('');
    try { onSaved(await projectApi<PriceList>('/api/dao/simulator', { action: 'price_set', input: { code: price.code, expectedRevision: price.revision, ...next, ...(reason.trim() ? { reason: reason.trim() } : {}) } })); }
    catch (x: any) { setError(x.message || 'Prix non enregistré.'); await onStale(); }
    finally { setSaving(false); }
  }
  const field = 'text-sm font-semibold';
  return <Card><form onSubmit={save} aria-label={`Modifier le prix : ${price.label}`} className="space-y-4">
    <div><h2 className="text-lg font-bold">{price.label}</h2><p className="text-sm text-black/60">{price.conditions}. Prix hors taxes, pour {UNITS[price.unitCode] ?? price.unitCode}.</p></div>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      <label className={cn(field, 'col-span-2 sm:col-span-1')}>Prix moyen (TND)<Input autoFocus inputMode="decimal" value={amount} onChange={e => changeAmount(e.target.value)} /></label>
      <label className={field}>Minimum (TND)<Input inputMode="decimal" value={min} onChange={e => setMin(e.target.value)} /></label>
      <label className={field}>Maximum (TND)<Input inputMode="decimal" value={max} onChange={e => setMax(e.target.value)} /></label>
    </div>
    <label className={cn(field, 'block')}>Pourquoi ce changement (facultatif)<Input value={reason} maxLength={300} onChange={e => setReason(e.target.value)} /></label>
    {!ordered ? <p role="alert" className="text-sm text-red-700">Le prix moyen doit être entre le minimum et le maximum, en dinars.</p> : null}
    {ordered && Math.abs(percent) >= 50 ? <p role="alert" className="text-sm font-semibold text-red-700">Attention : {percent > 0 ? '+' : ''}{percent} % par rapport au prix actuel ({formatMillimes(price.amount)}).</p> : null}
    {effects.length ? <div className="rounded-field bg-sand p-3 text-sm"><p className="font-semibold">Effet sur le simulateur (prix TTC)</p>
      <ul className="mt-1 space-y-1">{effects.map(e => <li key={e.label}>{e.label} : <span className="text-black/55">{e.before}</span> → <strong>{e.after}</strong></li>)}</ul></div> : null}
    {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
    <div className="flex flex-wrap gap-2"><Button type="submit" disabled={saving || !ordered || !changed}>{saving ? 'Enregistrement…' : 'Enregistrer'}</Button>
      <button type="button" className="min-h-11 px-4 text-sm font-semibold" onClick={onClose}>Fermer</button></div>
    {price.history.length > 1 ? <details className="text-sm"><summary className="cursor-pointer font-semibold">Anciens prix ({price.history.length - 1})</summary>
      <ul className="mt-2 space-y-1">{price.history.map(h => <li key={h.revision}>{day(h.at)} : <strong>{formatMillimes(h.amount)}</strong> ({range(h.min, h.max)}){h.actor ? ` par ${h.actor}` : ''}{h.reason ? `. ${h.reason}` : ''}</li>)}</ul></details> : null}
  </form></Card>;
}
