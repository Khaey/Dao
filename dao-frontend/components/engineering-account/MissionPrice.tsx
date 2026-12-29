'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { StaffButton } from '../backoffice/PageChrome';
import ProjectHero from '../project-tabs/ProjectHero';
import { soft, Title } from '../technical-controls/parts';
import { Card, Input, ToolButton } from '../ui';
import { readAmount, readFees, sendPrice, share, showAmount, usualPayments, type EngineeringFee } from '../../lib/engineering-fees';
import { formatMillimes } from '../../lib/money';
import { preferencesOrNull } from '../../lib/account-preferences';
import { missionLabel } from '../../lib/technical-controls';
import { cn } from '../../lib/utils';

type Part = { key: string; label: string; amount: string };
const part = (label = '', amount = ''): Part => ({ key: crypto.randomUUID(), label, amount });

function PriceForm({ fee, visit }: { fee: EngineeringFee; /** Son prix habituel, écrit dans Paramètres. */ visit: string }) {
  const router = useRouter(), previous = fee.offer;
  const [kind, setKind] = useState(previous?.kind ?? (visit && fee.missions.includes('control') ? 'visit' : 'fixed'));
  const [total, setTotal] = useState(previous ? showAmount(previous.amountMillimes) : fee.missions.includes('control') ? visit : '');
  const [parts, setParts] = useState<Part[]>(() => previous?.installments.length ? previous.installments.map(item => part(item.label, showAmount(item.amountMillimes))) : usualPayments(fee.missions).map(label => part(label)));
  // Parts égales tant que l'architecte n'a pas écrit lui-même un montant.
  const [own, setOwn] = useState(Boolean(previous?.installments.length));
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const amount = readAmount(total);
  const value = (item: Part, index: number) => own ? readAmount(item.amount) : amount ? share(amount, parts.length, index) : null;
  const rest = amount === null ? 0 : amount - parts.reduce((all, item, index) => all + (value(item, index) ?? 0), 0);
  const write = (key: string, text: string) => { setParts(now => now.map((item, index) => item.key === key ? { ...item, amount: text } : own || !amount ? item : { ...item, amount: showAmount(share(amount, now.length, index)) })); setOwn(true); };
  const add = () => setParts(now => [...now, own ? part('', rest > 0 ? showAmount(rest) : '') : part()]);
  async function submit(event: FormEvent) {
    event.preventDefault(); setError('');
    if (!amount) { setError('Écrivez un montant valide.'); return; }
    if (kind === 'fixed' && parts.some((item, index) => !item.label.trim() || !value(item, index))) { setError('Donnez un nom et un montant à chaque paiement.'); return; }
    if (kind === 'fixed' && rest) { setError('Le total des paiements doit être égal à votre prix.'); return; }
    setBusy(true);
    try { await sendPrice(fee.mandateId, kind, amount, parts.map((item, index) => ({ label: item.label, amount: value(item, index)! }))); router.push('/app'); }
    catch (problem) { setError((problem as Error).message); setBusy(false); }
  }
  return <Card className="p-4"><form onSubmit={submit} className="space-y-4"><Title hint="Le Client l’accepte avant le début de votre mission.">Votre prix</Title>
    <div className="grid grid-cols-2 gap-2">{([['fixed', 'Montant fixe'], ['visit', 'Prix par visite']] as const).map(([id, text]) => <label key={id} className={cn('flex min-h-11 cursor-pointer items-center gap-2.5 rounded-field border px-3 text-sm font-semibold focus-within:ring-4 focus-within:ring-teal/15', kind === id ? 'border-vif bg-deck-open/60' : 'border-deck-line hover:bg-sand')}><input type="radio" name="fee-kind" checked={kind === id} onChange={() => { setKind(id); setTotal(now => id === 'visit' ? now || visit : now === visit ? '' : now); }} className="h-4 w-4 accent-vif" />{text}</label>)}</div>
    <label className="block text-sm font-semibold">{kind === 'fixed' ? 'Montant total (TND)' : 'Prix d’une visite (TND)'}<Input inputMode="decimal" className="mt-1.5 bg-white font-bold" value={total} onChange={event => setTotal(event.target.value)} /></label>
    {kind === 'fixed' ? <fieldset className="min-w-0"><legend className="mb-1.5 text-sm font-semibold">Quand être payé</legend>
      <ul className="overflow-hidden rounded-field border border-deck-line">{parts.map((item, index) => <li key={item.key} className={cn('flex items-center gap-1 px-1.5 py-1', index > 0 && 'border-t border-deck-line')}>
        <input aria-label={`Paiement ${index + 1}`} placeholder="Exemple : au début" maxLength={120} value={item.label} onChange={event => setParts(now => now.map(other => other.key === item.key ? { ...other, label: event.target.value } : other))} className="min-h-10 min-w-0 flex-1 rounded-field border border-transparent bg-transparent px-2 text-sm text-ink outline-none hover:border-deck-line focus:border-teal focus:bg-white" />
        <input aria-label={`Montant du paiement ${index + 1}`} inputMode="decimal" value={own ? item.amount : value(item, index) ? showAmount(value(item, index)!) : ''} onChange={event => write(item.key, event.target.value)} className="min-h-10 w-[4.25rem] rounded-field border border-transparent bg-transparent px-1 text-right sm:w-24 sm:px-2 text-sm font-bold tabular-nums text-ink outline-none hover:border-deck-line focus:border-teal focus:bg-white" /><b className="text-sm">TND</b>
        {parts.length > 1 && <button type="button" aria-label={`Retirer le paiement ${index + 1}`} onClick={() => setParts(now => now.filter(other => other.key !== item.key))} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-field text-ink/45 hover:bg-sand hover:text-ink"><X size={16} aria-hidden="true" /></button>}</li>)}</ul>
      {own && amount !== null && rest !== 0 && <p className={cn(soft, 'mt-1.5')}><span>{rest > 0 ? 'Reste à répartir :' : 'En trop :'}</span> <b>{formatMillimes(Math.abs(rest))}</b></p>}
      {parts.length < 12 && <button type="button" onClick={add} className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-teal hover:underline"><Plus size={16} aria-hidden="true" />Ajouter un paiement</button>}</fieldset>
      : <p className={soft}>Le Client note un paiement après chaque visite.</p>}
    {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
    <div className="flex justify-end border-t border-deck-line pt-3"><StaffButton disabled={busy} className="min-h-11 max-sm:w-full">{busy ? 'Envoi…' : 'Envoyer mon prix'}</StaffButton></div>
  </form></Card>;
}

/** L'architecte donne son prix pour une mission proposée. */
export default function MissionPrice() {
  const id = useSearchParams().get('mission');
  const [fees, setFees] = useState<EngineeringFee[] | null>(null); const [visit, setVisit] = useState(''); const [error, setError] = useState('');
  const load = useCallback(async () => { try { const [rows, mine] = await Promise.all([readFees(), preferencesOrNull()]); setVisit(mine?.visitMillimes ? showAmount(mine.visitMillimes) : ''); setFees(rows); setError(''); } catch (problem) { setError((problem as Error).message); } }, []);
  useEffect(() => { void load(); }, [load]);
  const fee = fees?.find(item => item.mandateId === id && ['proposed', 'active'].includes(item.status) && item.offer?.state !== 'accepted');
  return <section className="space-y-3.5" aria-labelledby="price-title"><ProjectHero slim as="h1" titleId="price-title" back={{ href: '/app', label: 'Tableau de bord' }} photo="/simulateur/plans.webp" title="Votre prix"><span translate="no">{fee?.site}</span></ProjectHero>
    {error ? <Card className="flex flex-wrap items-center justify-between gap-3 p-4"><p role="alert" className="text-sm font-semibold text-red-700">{error}</p><ToolButton onClick={() => void load()}>Réessayer</ToolButton></Card>
      : !fees ? <div aria-busy="true"><p role="status" className="sr-only">Chargement de la mission…</p><div className="h-40 animate-pulse rounded-panel bg-black/[0.06]" /></div>
      : !fee ? <Card className="p-4"><p className="text-sm text-ink/75">Cette mission n’attend plus de prix.</p></Card>
      : <div className="grid items-start gap-3.5 lg:grid-cols-[1fr_1.6fr]"><Card className="space-y-2 p-4"><Title>Le Client vous confie</Title>{fee.missions.map(mission => <p key={mission} className="flex items-center gap-3 rounded-field bg-deck-open px-3 py-2.5 text-sm font-semibold"><Check size={18} aria-hidden="true" className="text-teal" /><span>{missionLabel(mission)}</span></p>)}</Card>
        <PriceForm key={fee.mandateId} fee={fee} visit={visit} /></div>}
  </section>;
}
