'use client';

import { useCallback, useEffect, useState } from 'react';
import { StaffHeader } from '../../../../components/backoffice/PageChrome';
import SummaryTile, { summaryGrid } from '../../../../components/project-tabs/SummaryTile';
import { day, field, label, Primary, ReasonForm } from '../../../../components/payments/parts';
import { showRib, validRib } from '../../../../components/payments/model';
import { Switch } from '../../../../components/settings/AdminSettings';
import { Card, DataTable, SidePanel, StatusBadge, ToolButton, useConfirm, type DataColumn } from '../../../../components/ui';
import { workItemsApi } from '../../../../components/work-items/workItemsApi';
import { tndToMillimes } from '../../../../lib/bid-sub-lots';
import { formatMillimes } from '../../../../lib/money';
import CommissionTransfers from '../../../../components/commission/CommissionTransfers';
import { ADMIN_API, limitName, longDay, monthsLabel, planName, profileName, stateLabel, subscriptionCommand, type AdminSubscriptions, type Plan, type SubscriberRow, type SubscriptionProfile, type SubscriptionRules } from '../../../../lib/subscriptions';
import { cn } from '../../../../lib/utils';

type Send = (body: Record<string, unknown>, done: string) => Promise<boolean>;
type Filter = 'all' | 'pending' | 'late' | 'active' | 'trial';
const filters: Record<Filter, string> = { all: 'Tous', pending: 'Virement à vérifier', late: 'Date dépassée ou en retard', active: 'Actifs', trial: 'Essais' };
const overdue = (r: SubscriberRow) => r.current?.state === 'grace' || r.current?.state === 'late';
const matches: Record<Filter, (r: SubscriberRow) => boolean> = {
  all: () => true, pending: r => !!r.pending, late: overdue, trial: r => r.current?.kind === 'trial' && !overdue(r), active: r => r.current?.kind === 'paid' && !overdue(r),
};

export default function AdminSubscriptionsPage() {
  const [data, setData] = useState<AdminSubscriptions | null>(null);
  const [tab, setTab] = useState<'follow' | 'rules'>('follow');
  const [error, setError] = useState(''), [status, setStatus] = useState(''), [busy, setBusy] = useState(false);
  const load = useCallback(async () => { try { setData(await workItemsApi<AdminSubscriptions>(ADMIN_API)); setError(''); } catch (e: any) { setError(e.message); } }, []);
  useEffect(() => { void load(); }, [load]);
  const send: Send = async (body, done) => {
    setBusy(true); setError(''); setStatus('');
    try { setData(await subscriptionCommand<AdminSubscriptions>(ADMIN_API, body)); setStatus(done); return true; }
    catch (e: any) { if (e.code === 'CHANGED') await load(); setError(e.message); return false; } finally { setBusy(false); }
  };
  const tabs = { follow: 'Suivi', rules: 'Formules et réglages' } as const;
  return <section className="space-y-3 lg:space-y-4">
    <StaffHeader slim group="Gouvernance" title="Abonnements" description="Formules, virements et échéances, commissions des Clients. Rien n’est coupé sans votre décision." />
    <div role="group" aria-label="Sections des abonnements" className="flex flex-wrap items-center gap-2">{(Object.keys(tabs) as Array<keyof typeof tabs>).map(key => <ToolButton key={key} aria-pressed={tab === key} onClick={() => setTab(key)} className={tab === key ? 'border-vif bg-vif text-white hover:bg-vif' : ''}>{tabs[key]}</ToolButton>)}
      {data && <StatusBadge vivid tone={data.rules.enabled ? 'success' : 'neutral'}>{data.rules.enabled ? 'Abonnements activés' : 'Abonnements désactivés'}</StatusBadge>}</div>
    {error && <Card className="space-y-3 p-4"><p role="alert" className="text-sm text-red-700">{error}</p>{!data && <ToolButton onClick={() => void load()}>Réessayer</ToolButton>}</Card>}
    <p role="status" className={status ? 'rounded-panel bg-emerald-50 p-3.5 text-sm font-semibold text-emerald-800' : 'sr-only'}>{status}</p>
    {!data && !error && <p className="text-sm text-ink/60">Chargement…</p>}
    {tab === 'follow' && <CommissionTransfers />}
    {data && (tab === 'follow' ? <Follow data={data} busy={busy} send={send} /> : <Rules data={data} busy={busy} send={send} />)}
  </section>;
}

function Follow({ data, busy, send }: { data: AdminSubscriptions; busy: boolean; send: Send }) {
  const [filter, setFilter] = useState<Filter>('all');
  const [refusing, setRefusing] = useState<{ row: SubscriberRow; action: 'reject' | 'end' } | null>(null);
  const [ask, dialog] = useConfirm();
  const count = (f: Filter) => String(data.rows.filter(matches[f]).length), grace = data.rules.graceDays || 15;
  const columns: DataColumn<SubscriberRow>[] = [
    { id: 'name', header: 'Compte', sortValue: r => r.name, cell: r => <span className="font-semibold">{r.name}{r.pending && <span className="block text-xs font-normal text-ink/70">{r.pending.reference} · {monthsLabel[r.pending.months]} · signalé le {day(r.pending.declaredAt)}</span>}</span> },
    { id: 'profile', header: 'Profil', stackLabel: 'Profil', sortValue: r => r.profile, cell: r => profileName[r.profile].short },
    { id: 'plan', header: 'Formule', stackLabel: 'Formule', cell: r => <span className="whitespace-nowrap">{planName(r.profile, (r.pending ?? r.current!).plan)}</span> },
    { id: 'amount', header: 'Montant', stackLabel: 'Montant', align: 'right', sortValue: r => Number((r.pending ?? r.last)?.amountMillimes ?? 0), cell: r => { const p = r.pending ?? r.last; return <span className="tabular-nums">{p ? formatMillimes(p.amountMillimes) : '0 TND'}</span>; } },
    { id: 'ends', header: 'Échéance', stackLabel: 'Échéance', sortValue: r => r.current?.endsOn ?? '', cell: r => <span className="whitespace-nowrap">{r.current ? longDay(r.current.endsOn) : '—'}</span> },
    { id: 'state', header: 'État', sortValue: r => r.pending ? 'a' : r.current?.state ?? '', cell: r => { const s = stateLabel[r.pending ? 'pending' : r.current?.state ?? 'free']; return <StatusBadge vivid tone={s.tone}>{s.label}</StatusBadge>; } },
    { id: 'actions', header: <span className="sr-only">Actions</span>, cell: r => <span className="flex flex-wrap gap-2 xl:flex-nowrap">
      {r.pending && <><ToolButton disabled={busy} onClick={async () => { if (await ask({ title: 'Virement bien reçu ?', text: `${r.name} : ${formatMillimes(r.pending!.amountMillimes)}, référence ${r.pending!.reference}. La formule s’ouvre pour ${monthsLabel[r.pending!.months]}.`, confirm: 'Oui, reçu', danger: false })) await send({ action: 'confirm', paymentId: r.pending!.id }, `Virement confirmé pour ${r.name}.`); }}>Virement reçu</ToolButton>
        <ToolButton disabled={busy} onClick={() => setRefusing({ row: r, action: 'reject' })}>Non reçu</ToolButton></>}
      {!r.pending && overdue(r) && <><ToolButton disabled={busy} onClick={() => void send({ action: 'extend', userId: r.userId, profile: r.profile, days: grace }, `${r.name} : prolongé de ${grace} jours.`)}>+ {grace} jours</ToolButton>
        <ToolButton disabled={busy} onClick={() => setRefusing({ row: r, action: 'end' })}>Repasser en gratuit</ToolButton></>}</span> },
  ];
  return <>{dialog}
    <div className={summaryGrid}>
      <SummaryTile value={count('active')} label="Actifs" /><SummaryTile value={count('pending')} label="À vérifier" />
      <SummaryTile value={count('late')} label="En retard" alert={data.rows.some(overdue)} /><SummaryTile value={formatMillimes(data.receivedMillimes)} label="Encaissé cette année" mobileLabel="Encaissé" />
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-bold text-ink">Abonnés</h2>
      <label className="flex items-center gap-2 text-sm text-ink/70">État<select className={cn(field, 'mt-0 w-auto')} value={filter} onChange={e => setFilter(e.target.value as Filter)}>{(Object.keys(filters) as Filter[]).map(f => <option key={f} value={f}>{filters[f]}</option>)}</select></label></div>
    <DataTable deck className="bg-deck-card" label="Abonnés" rows={data.rows.filter(matches[filter])} rowKey={r => `${r.userId}:${r.profile}`} columns={columns} initialSort={{ columnId: 'state', direction: 'asc' }}
      empty={filter === 'all' ? 'Aucun abonné pour le moment.' : 'Aucun abonné dans cet état.'} />
    <SidePanel open={!!refusing} label={refusing?.action === 'end' ? 'Repasser en gratuit' : 'Virement non reçu'} onClose={() => setRefusing(null)} title={<h2 className="text-lg font-bold">{refusing?.action === 'end' ? 'Repasser en gratuit' : 'Virement non reçu'} : {refusing?.row.name}</h2>}>
      {refusing && <><p className="text-sm text-ink/75">{refusing.action === 'end' ? 'Ses chantiers, ses documents et ses messages restent accessibles. Seules les nouvelles actions suivent la formule gratuite.' : 'La personne voit votre motif et peut signaler un nouveau virement.'}</p>
        <ReasonForm title="Motif" submit={refusing.action === 'end' ? 'Repasser en gratuit' : 'Confirmer'} busy={busy} onCancel={() => setRefusing(null)} onSubmit={async reason => {
          const { row, action } = refusing;
          if (await send(action === 'end' ? { action, userId: row.userId, profile: row.profile, reason } : { action, paymentId: row.pending!.id, reason }, action === 'end' ? `${row.name} est repassé en gratuit.` : `Virement refusé pour ${row.name}.`)) setRefusing(null);
        }} /></>}
    </SidePanel>
  </>;
}

const wholeDays = (value: string, max: number) => /^\d{1,3}$/.test(value) && Number(value) <= max;
function Rules({ data, busy, send }: { data: AdminSubscriptions; busy: boolean; send: Send }) {
  const saved = data.rules;
  const [form, setForm] = useState({ trialDays: String(saved.trialDays), reminderDays: String(saved.reminderDays), graceDays: String(saved.graceDays), accountHolder: saved.accountHolder ?? '', rib: saved.rib ? showRib(saved.rib) : '' });
  const [ask, dialog] = useConfirm();
  const ribOk = !form.rib.trim() || validRib(form.rib), account = !!saved.rib && !!saved.accountHolder;
  const valid = wholeDays(form.trialDays, 90) && wholeDays(form.reminderDays, 60) && wholeDays(form.graceDays, 90) && ribOk && (!form.accountHolder.trim() || form.accountHolder.trim().length >= 2);
  const rules = (next: Partial<SubscriptionRules>) => ({ action: 'set_rules', ...saved, ...next });
  const charged = data.profiles.filter(p => p.charged).map(p => profileName[p.profile].short).join(', ');
  const daysInput = (key: 'trialDays' | 'reminderDays' | 'graceDays', text: string) => <label className="flex items-center justify-between gap-3 py-2.5 text-sm text-ink">{text}<input className={cn(field, 'mt-0 w-20 text-right tabular-nums')} inputMode="numeric" value={form[key]} onChange={e => setForm({ ...form, [key]: e.target.value.trim() })} /></label>;
  return <>{dialog}
    <div className="grid gap-3 lg:grid-cols-2">
      <Card className="space-y-3 p-4"><h2 className="text-lg font-bold text-ink">Règles</h2>
        <div className="flex items-center justify-between gap-3"><div className="text-sm text-ink"><strong>Abonnements</strong><p className="text-ink/70">{saved.enabled ? 'Activés pour les profils payants.' : account ? 'Désactivés, tout reste gratuit pour tout le monde.' : 'Enregistrez d’abord le titulaire et le RIB.'}</p></div>
          <Switch checked={saved.enabled} label="Abonnements" disabled={busy || (!account && !saved.enabled)} onChange={async () => {
            const on = !saved.enabled;
            if (await ask(on ? { title: 'Activer les abonnements ?', text: charged ? `Les nouvelles limites s’appliquent tout de suite à : ${charged}. L’existant reste ouvert.` : 'Aucun profil n’est payant pour le moment : rien ne change encore.', confirm: 'Activer', danger: false }
              : { title: 'Désactiver les abonnements ?', text: 'Toutes les limites disparaissent. Les abonnements déjà payés sont conservés.', confirm: 'Désactiver' })) await send(rules({ enabled: on }), on ? 'Abonnements activés.' : 'Abonnements désactivés.');
          }} /></div>
        <form onSubmit={e => { e.preventDefault(); if (valid) void send(rules({ trialDays: Number(form.trialDays), reminderDays: Number(form.reminderDays), graceDays: Number(form.graceDays), accountHolder: form.accountHolder.trim() || null, rib: form.rib.replace(/\s/g, '') || null }), 'Règles enregistrées.'); }}>
          <div className="divide-y divide-deck-line border-y border-deck-line">{daysInput('trialDays', 'Essai gratuit (jours, 0 = aucun)')}{daysInput('reminderDays', 'Rappel avant l’échéance (jours)')}{daysInput('graceDays', 'Délai toléré en cas de retard (jours)')}</div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2"><label className={label}>Titulaire du compte<input className={field} maxLength={120} value={form.accountHolder} onChange={e => setForm({ ...form, accountHolder: e.target.value })} /></label>
            <label className={label}>RIB (20 chiffres)<input className={cn(field, 'tabular-nums')} inputMode="numeric" value={form.rib} onChange={e => setForm({ ...form, rib: e.target.value })} /></label></div>
          {!ribOk && form.rib.replace(/\s/g, '').length >= 20 && <p className="mt-2 text-xs text-red-700">RIB invalide : vérifiez les 20 chiffres sur votre relevé.</p>}
          <p className="my-3 text-sm text-ink/70">Après ce délai, D.A.O. vous signale le retard. Vous choisissez : prolonger ou repasser en gratuit.</p>
          <Primary type="submit" disabled={busy || !valid}>Enregistrer les règles</Primary></form></Card>
      <Card className="p-4"><h2 className="text-lg font-bold text-ink">Profils payants</h2>
        <ul className="mt-2 divide-y divide-deck-line border-y border-deck-line">{data.profiles.map(p => <li key={p.profile} className="flex items-center justify-between gap-3 py-3 text-sm text-ink"><span><strong>{profileName[p.profile].full}</strong>{!p.ready && <span className="block text-ink/70">Espace à construire d’abord</span>}</span>
          <Switch checked={p.charged} label={profileName[p.profile].full} disabled={busy || !p.ready} onChange={async () => {
            if (!saved.enabled || p.charged || await ask({ title: `Rendre payant : ${profileName[p.profile].short} ?`, text: 'Les limites de la formule gratuite s’appliquent tout de suite aux nouvelles actions. L’existant reste ouvert.', confirm: 'Rendre payant', danger: false }))
              await send({ action: 'set_profile', profile: p.profile, charged: !p.charged }, 'Profil enregistré.');
          }} /></li>)}</ul>
        <p className="mt-3 text-sm text-ink/70">Sous-traitant et représentant local : toujours gratuits, car invités sur un chantier.</p></Card>
    </div>
    <Card className="p-4"><h2 className="text-lg font-bold text-ink">Prix et limites</h2><p className="mt-1 text-sm text-ink/70">Un changement de prix ne touche pas un abonnement déjà payé.</p>
      <ul className="mt-2 divide-y divide-deck-line">{data.profiles.flatMap(p => p.plans.map(plan => <PlanRow key={`${p.profile}:${plan.plan}:${plan.priceMillimes}:${plan.limit}`} profile={p.profile} plan={plan} busy={busy} send={send} />))}</ul></Card>
  </>;
}

function PlanRow({ profile, plan, busy, send }: { profile: SubscriptionProfile; plan: Plan; busy: boolean; send: Send }) {
  const free = plan.plan === 'free', first = free ? String(plan.limit ?? '') : String(Number(plan.priceMillimes) / 1000).replace('.', ',');
  const [value, setValue] = useState(first);
  if (free && !limitName[profile]) return null;
  const millimes = free ? 0 : tndToMillimes(value), whole = value.trim() === '' || wholeDays(value.trim(), 999);
  const ok = free ? whole : millimes !== null && Number(millimes) > 0 && Number(millimes) <= 10_000_000;
  const title = `${profileName[profile].short}, ${planName(profile, plan.plan)}`, unit = free ? `${limitName[profile]} (vide = illimité)` : 'Prix par mois (TND)';
  return <li><form className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5 text-sm text-ink" onSubmit={e => { e.preventDefault(); if (ok) void send({ action: 'set_plan', profile, plan: plan.plan, priceMillimes: String(millimes), limit: free && value.trim() ? Number(value) : null }, `${title} : enregistré.`); }}>
    <span className="min-w-0 flex-[1_1_12rem] font-semibold">{title}{!plan.ready && <span className="ml-2 rounded-pill bg-[#E9E3DA] px-2 py-0.5 text-xs font-semibold text-[#555]">À construire</span>}</span>
    <label className="flex flex-[1_1_16rem] items-center justify-between gap-3 text-ink/70 sm:justify-end">{unit}<input className={cn(field, 'mt-0 w-24 text-right tabular-nums')} inputMode="decimal" value={value} onChange={e => setValue(e.target.value)} aria-label={`${title} : ${unit}`} /></label>
    <ToolButton type="submit" disabled={busy || !ok} className={cn('ml-auto', value.trim() === first && 'hidden sm:invisible sm:inline-flex')}>Enregistrer</ToolButton></form></li>;
}
