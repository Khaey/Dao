'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { cn } from '../../lib/utils';
import { projectApi } from '../../lib/collaboration';
import { formatMillimes } from '../../lib/money';
import { SIMULATOR_PRICE_CODES, referenceRanges } from '../../../dao-backend/src/simulator/dao-estimates';
import { Button as BaseButton, Input } from '../ui';

// #836 — prix estimés, affichés et modifiés à côté de chaque ouvrage : un changement ici met à jour l'estimation d'un chantier ET le simulateur.
type Version = { revision: number; amount: number; min: number; max: number; at: string; actor: string | null; reason: string | null };
export type Price = { code: string; unitCode: string; label: string; conditions: string; revision: number; amount: number; min: number; max: number; history: Version[] };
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

/** Prix lus une fois pour l'onglet Ouvrages ; `null` tant qu'ils ne sont pas chargés. */
export function usePrices() {
  const [prices, setPrices] = useState<Price[] | null>(null), [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setPrices((await projectApi<PriceList>('/api/dao/simulator', { action: 'price_list' })).prices); setError(''); }
    catch (e: any) { setError(e.message || 'Prix indisponibles.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  return { prices, error, load, setPrices };
}
export type Prices = ReturnType<typeof usePrices>;

/** Prix moyen affiché à droite de l'ouvrage dans la liste. */
export function PriceTag({ prices, code }: { prices: Price[] | null; code: string }) {
  if (!prices) return null;
  const price = prices.find(p => p.code === code);
  return <span className="shrink-0 whitespace-nowrap text-right">{price ? <><strong className="block tabular-nums">{formatMillimes(price.amount)}</strong><span className="block text-xs text-black/50">{UNITS[price.unitCode] ?? price.unitCode}</span></> : <span className="text-xs text-black/50">Sans prix</span>}</span>;
}

/** Bloc prix de la fiche : montant, fourchette et modification sur place. */
export function PriceBlock({ store, code }: { store: Prices; code: string }) {
  const { prices } = store, [editing, setEditing] = useState(false), [notice, setNotice] = useState('');
  if (!prices) return store.error ? null : <p role="status" className="text-sm text-black/55">Chargement du prix…</p>;
  const price = prices.find(p => p.code === code);
  if (!price) return <p className="rounded-field bg-sand p-3 text-sm">Pas de prix estimé pour cet ouvrage : il varie trop d’un chantier à l’autre.</p>;
  const use = [code.startsWith('btp_work_') ? 'l’estimation des chantiers' : '', SIMULATOR_PRICE_CODES.has(code) ? 'le simulateur' : ''].filter(Boolean).join(' et ');
  return <section aria-label="Prix estimé" className="rounded-field border border-deck-line p-3">
    {editing ? <PriceForm key={price.revision} price={price} prices={prices} onClose={() => setEditing(false)} onStale={store.load}
      onSaved={next => { store.setPrices(next.prices); setEditing(false); setNotice('Prix enregistré.'); }} />
      : <><div className="flex flex-wrap items-center justify-between gap-3">
        <p><span className="block text-xs font-semibold text-black/55">Prix estimé, hors taxes</span><strong className="text-xl tabular-nums">{formatMillimes(price.amount)}</strong> <span className="text-sm text-black/55">{UNITS[price.unitCode] ?? price.unitCode}</span></p>
        <Button type="button" onClick={() => { setNotice(''); setEditing(true); }}>Modifier le prix</Button></div>
        <p className="mt-1 text-sm text-black/65">De {range(price.min, price.max)}. {price.conditions}.</p>
        <p className="text-xs text-black/55">Utilisé par {use}.{price.revision > 1 ? ` Modifié le ${day(price.history[0].at)}${price.history[0].actor ? ` par ${price.history[0].actor}` : ''}.` : ''}</p></>}
    <p role="status" aria-live="polite" className={notice ? 'mt-2 text-sm font-semibold text-teal' : 'sr-only'}>{notice}</p>
  </section>;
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
  return <form onSubmit={save} aria-label={`Modifier le prix : ${price.label}`} className="space-y-4">
    <p className="text-sm text-black/65">{price.conditions}. Prix hors taxes, pour {UNITS[price.unitCode] ?? price.unitCode}.</p>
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
  </form>;
}
