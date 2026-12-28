'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import ProjectHero from '../../../components/project-tabs/ProjectHero';
import { CopyLine } from '../../../components/payments/CopyLine';
import { day, field, label, Primary } from '../../../components/payments/parts';
import { showRib } from '../../../components/payments/model';
import { Card, DataTable, StatusBadge, ToolButton, useConfirm, type DataColumn } from '../../../components/ui';
import { workItemsApi } from '../../../components/work-items/workItemsApi';
import { formatMillimes } from '../../../lib/money';
import { longDay, MINE_API, months, monthsLabel, planFeatures, planName, profileName, stateLabel, subscriptionCommand, totalMillimes, type MyProfile, type MySubscriptions, type Plan, type SubscriptionPayment } from '../../../lib/subscriptions';
import { cn } from '../../../lib/utils';

type Send = (body: Record<string, unknown>, done: string) => Promise<boolean>;
const paymentLabel = { pending: { label: 'En vérification', tone: 'waiting' }, confirmed: { label: 'Reçu', tone: 'success' }, rejected: { label: 'Non reçu', tone: 'problem' } } as const;

export default function SubscriptionPage() {
  const [data, setData] = useState<MySubscriptions | null>(null);
  const [selected, setSelected] = useState(0);
  const [error, setError] = useState(''), [status, setStatus] = useState(''), [busy, setBusy] = useState(false);
  const load = useCallback(async () => { try { setData(await workItemsApi<MySubscriptions>(MINE_API)); setError(''); } catch (e: any) { setError(e.message); } }, []);
  useEffect(() => { void load(); }, [load]);
  const send: Send = async (body, done) => {
    setBusy(true); setError(''); setStatus('');
    try { setData(await subscriptionCommand<MySubscriptions>(MINE_API, body)); setStatus(done); return true; }
    catch (e: any) { if (e.code === 'CHANGED' || e.code === 'TRIAL_USED' || e.code === 'CLOSED') await load(); setError(e.message); return false; } finally { setBusy(false); }
  };
  // Seuls les profils concernés : un profil gratuit n'a rien à choisir.
  const profiles = (data?.profiles ?? []).filter(p => p.charged || p.current || p.payments.length > 0);
  const mine = profiles[Math.min(selected, profiles.length - 1)];
  return <section className="space-y-3 lg:space-y-4">
    <ProjectHero slim photo="/simulateur/renover.webp" title="Mon abonnement" titleId="subscription-title" as="h1">{mine ? profileName[mine.profile].full : 'Votre formule D.A.O.'}</ProjectHero>
    {error && <Card className="space-y-3 p-4"><p role="alert" className="text-sm text-red-700">{error}</p>{!data && <ToolButton onClick={() => void load()}>Réessayer</ToolButton>}</Card>}
    <p role="status" className={status ? 'rounded-panel bg-emerald-50 p-3.5 text-sm font-semibold text-emerald-800' : 'sr-only'}>{status}</p>
    {!data && !error && <p className="text-sm text-ink/60">Chargement…</p>}
    {data && !mine && <Card className="flex flex-wrap items-center gap-3 p-4"><StatusBadge vivid tone="success">Gratuit</StatusBadge><p className="text-sm text-ink">D.A.O. est gratuit pour vous. Vous n’avez rien à faire.</p></Card>}
    {profiles.length > 1 && <div role="group" aria-label="Choisir un profil" className="flex flex-wrap gap-2">{profiles.map((p, i) => <ToolButton key={p.profile} aria-pressed={p === mine} onClick={() => { setSelected(i); setStatus(''); }} className={p === mine ? 'border-vif bg-vif text-white hover:bg-vif' : ''}>{profileName[p.profile].short}</ToolButton>)}</div>}
    {mine && data && <ProfilePlans key={mine.profile} mine={mine} trialDays={data.trialDays} busy={busy} send={send} />}
  </section>;
}

function ProfilePlans({ mine, trialDays, busy, send }: { mine: MyProfile; trialDays: number; busy: boolean; send: Send }) {
  const [chosen, setChosen] = useState<Plan | null>(null);
  const [ask, dialog] = useConfirm();
  const panel = useRef<HTMLDivElement>(null);
  const { profile, current } = mine, pending = mine.payments.find(p => p.state === 'pending');
  const active = current?.plan ?? 'free', free = mine.plans.find(p => p.plan === 'free');
  useEffect(() => { if (chosen) { panel.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); panel.current?.focus({ preventScroll: true }); } }, [chosen]);
  const columns: DataColumn<SubscriptionPayment>[] = [
    { id: 'plan', header: 'Formule', cell: p => <span className="font-semibold">{planName(profile, p.plan)}</span> },
    { id: 'months', header: 'Durée', stackLabel: 'Durée', cell: p => monthsLabel[p.months] },
    { id: 'amount', header: 'Montant', stackLabel: 'Montant', align: 'right', cell: p => <span className="tabular-nums">{formatMillimes(p.amountMillimes)}</span> },
    { id: 'date', header: 'Signalé le', stackLabel: 'Signalé le', cell: p => day(p.declaredAt) },
    { id: 'reference', header: 'Référence', stackLabel: 'Référence', cell: p => p.reference },
    { id: 'state', header: 'État', cell: p => <span><StatusBadge vivid tone={paymentLabel[p.state].tone}>{paymentLabel[p.state].label}</StatusBadge>{p.reason && <span className="mt-1 block text-xs text-ink/70">{p.reason}</span>}</span> },
  ];
  return <>{dialog}
    {(current || pending) && <Card className="space-y-2 p-4 text-sm text-ink">
      {current && <p className="flex flex-wrap items-center gap-x-3 gap-y-1.5"><StatusBadge vivid tone={stateLabel[current.state].tone}>{stateLabel[current.state].label}</StatusBadge><strong>{planName(profile, current.plan)}</strong>
        <span className="text-ink/70">{current.state === 'grace' || current.state === 'late' ? `Terminé le ${longDay(current.endsOn)}. Votre formule reste ouverte en attendant votre virement.` : `Jusqu’au ${longDay(current.endsOn)}`}</span></p>}
      {pending && <div className="flex flex-wrap items-center gap-x-3 gap-y-2"><StatusBadge vivid tone="waiting">Virement en vérification</StatusBadge><span className="min-w-0 flex-1 basis-56">{formatMillimes(pending.amountMillimes)} pour {planName(profile, pending.plan)}. D.A.O. confirme dès réception.</span>
        <ToolButton disabled={busy} onClick={async () => { if (await ask({ title: 'Annuler ce virement ?', text: 'À utiliser seulement si vous n’avez pas envoyé l’argent.', confirm: 'Annuler le virement', back: 'Garder', danger: true })) await send({ action: 'cancel_payment', profile }, 'Virement annulé.'); }}>Je n’ai pas viré</ToolButton></div>}
    </Card>}
    {chosen && mine.account && !pending && <div ref={panel} tabIndex={-1} className="scroll-mt-20 outline-none"><PayPanel key={chosen.plan} mine={mine} plan={chosen} trialDays={trialDays} busy={busy} onCancel={() => setChosen(null)}
      onSend={async (body, done) => { const ok = await send(body, done); if (ok) setChosen(null); return ok; }} /></div>}
    <div className={cn('grid gap-3', mine.plans.length > 2 ? 'lg:grid-cols-3' : 'lg:grid-cols-2')}>{mine.plans.map(plan => {
      const on = plan.plan === active, paid = plan.plan !== 'free';
      return <section key={plan.plan} aria-label={planName(profile, plan.plan)} className={cn('flex flex-col rounded-panel border bg-deck-card p-4', on ? 'border-2 border-vif' : 'border-deck-line')}>
        <div className="flex items-center justify-between gap-2"><h2 className="text-lg font-bold text-ink">{planName(profile, plan.plan)}</h2>{on && <span className="rounded-pill bg-[#FFE3CF] px-2.5 py-0.5 text-xs font-semibold text-teal">Votre formule</span>}</div>
        <p className="mt-1 text-[28px] font-extrabold tabular-nums text-ink">{paid ? <>{formatMillimes(plan.priceMillimes)} <span className="text-sm font-normal text-ink/70">par mois</span></> : '0 TND'}</p>
        <ul className="mt-2 flex-1 space-y-2 text-sm text-ink">{planFeatures(profile, plan).map(item => <li key={item} className="flex gap-2"><Check size={17} aria-hidden="true" className="mt-0.5 shrink-0 text-deck-green" />{item}</li>)}</ul>
        {!paid && on && mine.charged && free?.limit != null && <p className="mt-3 text-sm text-ink/70">Utilisé : {mine.used} sur {free.limit}</p>}
        {paid && mine.charged && !pending && chosen?.plan !== plan.plan && <Primary type="button" disabled={busy} onClick={() => setChosen(plan)} className="mt-4 w-full">{on ? 'Prolonger' : `Choisir ${planName(profile, plan.plan)}`}</Primary>}
      </section>; })}</div>
    <Card className="p-4 text-sm text-ink"><strong>Toujours gratuit, même en cas de retard :</strong> vos chantiers en cours, vos documents, vos messages et vos contrats restent accessibles.</Card>
    {mine.payments.length > 0 && <DataTable deck className="bg-deck-card" label="Vos virements" rows={mine.payments} rowKey={p => p.id} columns={columns} />}
  </>;
}

function PayPanel({ mine, plan, trialDays, busy, onSend, onCancel }: { mine: MyProfile; plan: Plan; trialDays: number; busy: boolean; onSend: Send; onCancel: () => void }) {
  const [duration, setDuration] = useState<number>(3);
  const account = mine.account!, amount = totalMillimes(plan, duration), name = planName(mine.profile, plan.plan);
  return <Card className="space-y-4 p-4" data-testid="subscription-pay">
    <h2 className="text-lg font-bold text-ink">{mine.current ? `Prolonger ${name}` : `Passer à ${name}`}</h2>
    <div className="grid gap-4 md:grid-cols-2">
      <div><label className={label}>Durée<select className={field} value={duration} onChange={e => setDuration(Number(e.target.value))}>{months.map(m => <option key={m} value={m}>{monthsLabel[m]}</option>)}</select></label>
        <p className="mt-3 text-[28px] font-extrabold tabular-nums text-ink">{formatMillimes(amount)}</p>
        <p className="text-sm text-ink/70">Aucun prélèvement : rien n’est renouvelé sans votre accord.</p></div>
      <dl className="divide-y divide-deck-line border-y border-deck-line text-sm">
        <CopyLine name="Titulaire du compte" value={account.holder} copy={account.holder} />
        <CopyLine name="RIB" value={showRib(account.rib)} copy={account.rib} />
        <CopyLine name="Référence à écrire dans le virement" value={account.reference} copy={account.reference} />
      </dl>
    </div>
    <div className="flex flex-wrap gap-2">
      <Primary type="button" disabled={busy} onClick={() => void onSend({ action: 'declare_payment', profile: mine.profile, plan: plan.plan, months: duration, amountMillimes: amount }, 'Merci. D.A.O. confirme votre abonnement dès réception du virement.')}>J’ai fait le virement</Primary>
      {mine.canTry && <ToolButton className="min-h-11" disabled={busy} onClick={() => void onSend({ action: 'start_trial', profile: mine.profile, plan: plan.plan }, 'Votre essai a commencé.')}>Essayer {trialDays} jours sans payer</ToolButton>}
      <ToolButton className="min-h-11" disabled={busy} onClick={onCancel}>Annuler</ToolButton>
    </div>
  </Card>;
}
