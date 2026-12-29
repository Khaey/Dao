'use client';
import { StaffButton as Button, StaffHeader } from '../backoffice/PageChrome';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Lock, Search } from 'lucide-react';
import { Badge, Card, DataTable, Input, type DataColumn } from '../ui';
import { useTargets } from './useTargets';
import AdminDelegations from './AdminDelegations';
import AdminIntegrations from './AdminIntegrations';
import {
  SETTINGS_CATALOG, adminSettingCommand, paymentHolder, fetchAdminHistory, fetchAdminOverview, fetchAdminPreview, formatSettingValue,
  engineLabels, modeLabels, scopeLabels, settingLabel, sourceLabels, unitLabels, workspaceLabels, type AdminOverview, type PaymentHolder, type EffectiveSettings, type SettingEvent, type SettingOverride,
} from '../../lib/settings';
import { cleanRib, showRib, validRib } from '../payments/model';

type Tab = 'features' | 'payment' | 'values' | 'exceptions' | 'delegations' | 'integrations' | 'preview' | 'history' | 'fixed';
const tabs: Array<[Tab, string]> = [['features', 'Fonctions'], ['payment', 'Paiement'], ['values', 'Règles & délais'], ['exceptions', 'Exceptions'], ['delegations', 'Délégations'], ['integrations', 'Intégrations & API'],
  ['preview', 'Simulation'], ['history', 'Historique'], ['fixed', 'Règles fixes']];
const fixedRules = ['Attribution commerciale par lot uniquement, jamais par sous-lot.', 'Accès aux données : JWT et RLS font foi ; un paramètre ne donne jamais un accès.',
  'Suspension de compte : gérée dans Utilisateurs & rôles, pas ici.', 'Signature électronique, effets juridiques de la réception et garanties : décision séparée.',
  'Devise TND / millimes ; fiscalité hors paramètres.', 'Le logiciel ne déplace aucun argent : il garde la trace de ce que chacun a confirmé.', 'Notifications critiques (attribution, revue, contrat) non désactivables.',
  'Secrets et exploitation (Supabase, e-mail, VPS, OCE) hors de l’interface produit.', 'Choix des titulaires (opt-in Artisan, coordonnées publiques, contrat par chantier) : modifiables seulement par eux.'];
type Pending = { action: 'set' | 'clear'; input: Record<string, unknown>; summary: string } | null;
type Def = (typeof SETTINGS_CATALOG)[number];
const sections: Array<{ title: string; items: Tab[] }> = [
  { title: 'Réglages', items: ['features', 'payment', 'values'] },
  { title: 'Cas particuliers', items: ['exceptions', 'delegations'] },
  { title: 'Prestataires', items: ['integrations'] },
  { title: 'Contrôle', items: ['preview', 'history', 'fixed'] },
];
const tabLabel = Object.fromEntries(tabs) as Record<Tab, string>;
// Capabilities grouped by business area so the Admin scans a short list instead of one long wall of cards.
const areaOf = (key: string) => key.startsWith('suppliers.') ? 'Fournisseurs et loueurs' : key.startsWith('takeoffs.') ? 'Métrés et estimation' : key.startsWith('moderation.') ? 'Modération des profils' : key.startsWith('bids.') ? 'Offres et devis' : key.startsWith('contract.') ? 'Conditions et contrats' : key.startsWith('client.offer') ? 'Offres et devis' : 'Publication et invitations';
const areas = ['Publication et invitations', 'Offres et devis', 'Conditions et contrats', 'Métrés et estimation', 'Fournisseurs et loueurs', 'Modération des profils'];
/** Les réglages de paiement ont leur propre rubrique. */
const isPayment = (def: { key: string }) => def.key.startsWith('payments.');
const normalize = (text: string) => text.toLocaleLowerCase('fr').normalize('NFD').replace(/[̀-ͯ]/g, '');

export function Switch({ checked, label, disabled, onChange }: { checked: boolean; label: string; disabled?: boolean; onChange: () => void }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={onChange}
    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition focus:outline-none focus-visible:ring-4 focus-visible:ring-teal/25 disabled:opacity-50 ${checked ? 'bg-teal' : 'bg-black/20'}`}>
    <span aria-hidden="true" className={`inline-block h-5 w-5 rounded-full bg-white shadow transition ${checked ? 'translate-x-6' : 'translate-x-1'}`} />
  </button>;
}

export default function AdminSettings({ tabs }: { tabs?: React.ReactNode }) {
  const [tab, setTab] = useState<Tab>('features'), [data, setData] = useState<AdminOverview | null>(null), [error, setError] = useState(''), [status, setStatus] = useState('');
  const [pending, setPending] = useState<Pending>(null), [reason, setReason] = useState(''), [saving, setSaving] = useState(false), [query, setQuery] = useState('');
  const load = useCallback(async () => { setError(''); try { setData(await fetchAdminOverview()); } catch (e: any) { setError(e.message || 'Chargement impossible.'); } }, []);
  useEffect(() => { void load(); }, [load]);
  const active = useCallback((key: string, scope: string, ws: string | null = null, user: string | null = null, project: string | null = null) =>
    data?.overrides.find(o => o.key === key && o.scope === scope && o.workspace === ws && o.user_id === user && o.project_id === project), [data]);
  function ask(action: 'set' | 'clear', input: Record<string, unknown>, summary: string) {
    const current = active(String(input.key), String(input.scope), (input.workspace as string) ?? null, (input.user_id as string) ?? null, (input.project_id as string) ?? null);
    setPending({ action, input: { ...input, expected_override_id: current?.id ?? null }, summary }); setReason(''); setStatus('');
  }
  async function confirm() {
    if (!pending) return; setSaving(true); setError('');
    try { await adminSettingCommand(pending.action, { ...pending.input, reason }); setStatus('Modification enregistrée et historisée.'); setPending(null); await load(); }
    catch (e: any) { setError(e.message || 'Modification refusée.'); } finally { setSaving(false); }
  }
  const definitions = useMemo(() => new Map((data?.definitions ?? []).map(d => [d.key, d])), [data]);
  const matches = (def: Def) => !query.trim() || normalize(def.label).includes(normalize(query.trim()));
  const capabilities = SETTINGS_CATALOG.filter(d => d.family === 'capability' && !isPayment(d) && matches(d)), values = SETTINGS_CATALOG.filter(d => d.family === 'value' && d.type.kind === 'int' && !isPayment(d) && matches(d));
  const choices = SETTINGS_CATALOG.filter(d => d.family === 'value' && d.type.kind === 'enum' && matches(d));
  const searchable = tab === 'features' || tab === 'values';
  return <section className="space-y-6" aria-labelledby="staff-page-title">
    <StaffHeader group="Gouvernance" title="Paramètres D.A.O" crumb="Paramètres" description="Chaque changement s’applique aux nouvelles actions uniquement : offres, accords, contrats et dossiers existants ne sont jamais réécrits. Motif obligatoire, historique complet." />
    {tabs}
    {data && <p className="text-xs text-black/55">Catalogue v{data.catalog_version} · version {data.version}</p>}
    <div className="grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)]">
      <nav aria-label="Rubriques des paramètres" className="flex gap-1 overflow-x-auto pb-1 lg:sticky lg:top-6 lg:flex-col lg:self-start lg:overflow-visible">
        {sections.map(section => <div key={section.title} className="contents lg:block lg:space-y-1 lg:pb-3">
          <p aria-hidden="true" className="hidden px-3 pb-1 text-[11px] font-bold uppercase tracking-[0.14em] text-black/35 lg:block">{section.title}</p>
          {section.items.map(id => <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}
            className={`min-h-10 shrink-0 rounded-xl px-3 text-left text-sm font-semibold transition lg:w-full ${tab === id ? 'bg-vif text-white' : 'text-black/60 hover:bg-white hover:text-ink'}`}>{tabLabel[id]}</button>)}
        </div>)}
      </nav>
      <div className="min-w-0 space-y-4">
        {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{error}</p>}
        <p role="status" aria-live="polite" className={status ? 'rounded-xl bg-teal/10 p-3 text-sm text-teal' : 'sr-only'}>{status}</p>
        {searchable && <label className="relative block"><span className="sr-only">Rechercher un réglage</span><Search aria-hidden="true" size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-black/35" />
          <Input className="pl-10" placeholder="Rechercher un réglage…" value={query} onChange={e => setQuery(e.target.value)} /></label>}
        {!data ? !error && <div aria-busy="true" className="space-y-2"><p role="status" className="sr-only">Chargement…</p>{[0, 1, 2].map(k => <div key={k} className="h-16 animate-pulse rounded-2xl bg-black/5" />)}</div> : <>
          {tab === 'payment' && <PaymentSettings active={active} ask={ask} currentOf={def => Number(definitions.get(def.key)?.global_value ?? def.default)} />}
          {tab === 'features' && (capabilities.length === 0 ? <Card className="border-dashed text-sm text-black/60">Aucun réglage ne correspond à « {query} ».</Card>
            : areas.map(area => {
              const rows = capabilities.filter(def => areaOf(def.key) === area);
              if (!rows.length) return null;
              return <Card key={area} className="p-0"><h2 className="border-b border-black/5 px-5 py-3 text-sm font-bold text-ink">{area}</h2>
                <ul className="divide-y divide-black/5">{rows.map(def => <CapabilityRow key={def.key} def={def} overview={data} active={active} ask={ask} />)}</ul></Card>;
            }))}
          {tab === 'values' && (values.length + choices.length === 0 ? <Card className="border-dashed text-sm text-black/60">Aucun réglage ne correspond à « {query} ».</Card>
            : <>{values.length > 0 && <Card className="p-0"><h2 className="border-b border-black/5 px-5 py-3 text-sm font-bold text-ink">Délais et limites</h2><ul className="divide-y divide-black/5">{values.map(def => <ValueRow key={def.key} def={def} current={definitions.get(def.key)?.global_value ?? (def.default as number)} overridden={!!active(def.key, 'global')}
              onSave={value => ask('set', { key: def.key, scope: 'global', value }, `${def.label} : ${value} ${unitLabels[(def.type as any).unit]}`)} onReset={() => ask('clear', { key: def.key, scope: 'global' }, `${def.label} : revenir à ${def.default}`)} />)}</ul></Card>}
              {choices.length > 0 && <Card className="p-0"><h2 className="border-b border-black/5 px-5 py-3 text-sm font-bold text-ink">Assistant BTP</h2><ul className="divide-y divide-black/5">{choices.map(def => {
                const global = active(def.key, 'global'), current = String(global ? global.value : def.default);
                return <ChoiceRow key={def.key} def={def} current={current} overridden={!!global}
                  onSave={value => ask('set', { key: def.key, scope: 'global', value }, `${def.label} : ${engineLabels[value] ?? value}`)}
                  onReset={() => ask('clear', { key: def.key, scope: 'global' }, `${def.label} : revenir à ${engineLabels[String(def.default)] ?? def.default}`)} />;
              })}</ul></Card>}</>)}
          {tab === 'exceptions' && <Exceptions overview={data} ask={ask} />}
          {tab === 'delegations' && <AdminDelegations onStatus={setStatus} />}
          {tab === 'integrations' && <AdminIntegrations onStatus={setStatus} />}
          {tab === 'preview' && <Preview />}
          {tab === 'history' && <History />}
          {tab === 'fixed' && <Card><h2 className="font-bold">Règles fixes (non configurables)</h2><ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-black/70">{fixedRules.map(r => <li key={r}>{r}</li>)}</ul></Card>}
        </>}
      </div>
    </div>
    {pending && <div className="fixed inset-0 z-[60] flex items-end justify-center bg-ink/40 p-4 sm:items-center">
      <Card role="dialog" aria-modal="true" aria-labelledby="pending-title" className="w-full max-w-lg space-y-3"><h2 id="pending-title" className="font-bold">Confirmer : {pending.summary}</h2>
        <p className="text-sm text-black/60">Effet sur les nouvelles actions uniquement. Les éléments déjà créés restent visibles et terminables.</p>
        <label className="block text-sm font-semibold">Motif (obligatoire)<textarea autoFocus value={reason} onChange={e => setReason(e.target.value)} maxLength={500} rows={2} className="mt-1 w-full rounded-xl border border-black/10 p-3 text-sm" /></label>
        <div className="flex flex-wrap gap-2"><Button type="button" disabled={saving || reason.trim().length < 5} onClick={() => void confirm()}>{saving ? 'Enregistrement…' : 'Confirmer'}</Button>
          <button type="button" className="min-h-10 rounded-xl px-4 text-sm font-semibold ring-1 ring-black/10 hover:bg-sand" onClick={() => setPending(null)}>Annuler</button></div></Card></div>}
  </section>;
}

const paymentGroups: Array<[string, string[]]> = [
  ['Quand payer', ['advance', 'milestone', 'monthly', 'sub_lot', 'free']], ['Comment payer', ['checked', 'card', 'held']],
  ['Limites et rappels', ['advance_max_percent', 'max_installments', 'reminder_days', 'check_days']]];
/** Paiement : le virement direct ne se coupe pas ; le reste s'active et se désactive. */
function PaymentSettings({ active, currentOf, ask }: { active: (key: string, scope: string) => SettingOverride | undefined; currentOf: (def: Def) => number; ask: (a: 'set' | 'clear', i: Record<string, unknown>, s: string) => void }) {
  const always = (name: string, help: string) => <li key={name} className="flex items-center gap-3 px-5 py-3"><div className="min-w-0 flex-1"><p className="font-semibold text-ink">{name}</p><p className="mt-0.5 text-xs text-black/60">{help}</p></div><Badge><Lock size={12} className="mr-1" aria-hidden="true" />Toujours actif</Badge></li>;
  return <>{paymentGroups.map(([title, keys], index) => <Card key={title} className="p-0" data-testid="payment-settings"><h2 className="border-b border-black/5 px-5 py-3 text-sm font-bold text-ink">{title}</h2>
    <ul className="divide-y divide-black/5">
      {index === 0 && always('Par lot', 'En une fois, quand le lot est terminé.')}
      {index === 1 && always('Virement direct', 'Le Client paie l’Artisan depuis sa banque.')}
      {keys.map(key => { const def = SETTINGS_CATALOG.find(d => d.key === `payments.${key}`)!; return def.family === 'value'
        ? <PaymentLimit key={key} def={def} current={currentOf(def)} onSave={value => ask('set', { key: def.key, scope: 'global', value }, `${def.label} : ${value} ${unitLabels[(def.type as any).unit]}`)} />
        : key === 'held' ? <HeldSettings key={key} def={def} on={(active(def.key, 'global')?.value ?? def.default) === true} ask={ask} />
        : <PaymentSwitch key={key} def={def} on={(active(def.key, 'global')?.value ?? def.default) === true} ask={ask} />; })}</ul></Card>)}</>;
}
const holders = [['dao', 'D.A.O.', 'L’équipe D.A.O. reçoit l’argent. Demande un agrément : voyez votre juriste avant d’activer.'], ['bank', 'Une banque', 'La banque garde l’argent sur un compte dédié.'], ['provider', 'Un prestataire', 'DHMAD ou un autre service d’escrow.']] as const;
/** Qui garde l'argent, quand un lot choisit ce mode. Tout est confirmé à la main tant qu'aucune liaison automatique n'existe. */
function HeldSettings({ def, on, ask }: { def: Def; on: boolean; ask: (a: 'set' | 'clear', i: Record<string, unknown>, s: string) => void }) {
  const [saved, setSaved] = useState<PaymentHolder | null>(null), [form, setForm] = useState<PaymentHolder | null>(null), [message, setMessage] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const show = (h: PaymentHolder | null) => { setSaved(h); setForm(h ? { ...h, rib: showRib(h.rib) } : { kind: 'provider', name: '', accountHolder: '', rib: '' }); };
  useEffect(() => { let live = true; paymentHolder().then(h => { if (live) show(h); }, e => { if (live) setError(e?.message || 'Intermédiaire indisponible.'); }); return () => { live = false; }; }, []);
  const change = (patch: Partial<PaymentHolder>) => { setMessage(''); setForm(f => f && { ...f, ...patch }); };
  const same = Boolean(saved && form && saved.kind === form.kind && saved.name === form.name.trim() && saved.accountHolder === form.accountHolder.trim() && saved.rib === cleanRib(form.rib));
  const ok = Boolean(form && form.name.trim().length >= 2 && form.accountHolder.trim().length >= 2 && validRib(form.rib));
  async function save() {
    if (!form || !ok) return; setBusy(true); setError('');
    try { show(await paymentHolder({ kind: form.kind, name: form.name.trim(), accountHolder: form.accountHolder.trim(), rib: cleanRib(form.rib) })); setMessage('Intermédiaire enregistré. Il vaut pour les nouveaux accords.'); }
    catch (e: any) { setError(e?.message || 'Intermédiaire non enregistré.'); } finally { setBusy(false); }
  }
  return <li data-testid="held-settings"><PaymentSwitch bare def={def} on={on} ask={ask} disabled={!on && !saved} />
    {form && <form className="space-y-4 px-5 pb-4 text-sm" onSubmit={e => { e.preventDefault(); void save(); }}><fieldset><legend className="mb-2 font-semibold text-ink">Qui garde l’argent ?</legend><div className="grid gap-2 lg:grid-cols-3">{holders.map(([value, title, help]) => <label key={value} className={`flex cursor-pointer items-start gap-2.5 rounded-field border p-3 ${form.kind === value ? 'border-vif bg-deck-open' : 'border-deck-line'}`}>
        <input type="radio" name="held-kind" className="mt-0.5 h-4 w-4 flex-none accent-vif" checked={form.kind === value} onChange={() => change(saved?.kind === value ? { ...saved, rib: showRib(saved.rib) } : { kind: value, name: value === 'dao' ? 'D.A.O.' : '', accountHolder: '', rib: '' })} /><span className="min-w-0"><strong className="text-ink">{title}</strong><span className="block text-xs text-black/60">{help}</span></span></label>)}</div></fieldset>
      <div className="grid gap-3 lg:grid-cols-3">{([['Nom affiché', 'name', 'DHMAD'], ['Titulaire du compte', 'accountHolder', ''], ['RIB (20 chiffres)', 'rib', '']] as const).map(([text, key, hint]) => <label key={key} className="block text-xs font-semibold text-ink/75">{text}<Input className="mt-1" value={form[key]} placeholder={form.kind === 'provider' ? hint : ''} disabled={busy} maxLength={key === 'name' ? 80 : 120} onChange={e => change({ [key]: e.target.value })} /></label>)}</div>
      {cleanRib(form.rib).length >= 20 && !validRib(form.rib) && <p className="text-xs text-red-700">RIB invalide : vérifiez les 20 chiffres sur le relevé.</p>}
      {!saved && <p className="text-xs text-black/60">Enregistrez d’abord l’intermédiaire, puis activez ce mode.</p>}
      {message && <p role="status" className="text-teal">{message}</p>}
      {!same && <Button type="submit" disabled={busy || !ok}>Enregistrer</Button>}</form>}
    {error && <p role="alert" className="px-5 pb-4 text-sm text-red-700">{error}</p>}</li>;
}
function PaymentSwitch({ def, on, ask, bare, disabled }: { def: Def; on: boolean; bare?: boolean; disabled?: boolean; ask: (a: 'set' | 'clear', i: Record<string, unknown>, s: string) => void }) {
  const Row = bare ? 'div' : 'li';
  return <Row className="flex items-center gap-3 px-5 py-3"><div className="min-w-0 flex-1"><p className="font-semibold text-ink">{def.label}</p><p className="mt-0.5 text-xs text-black/60">{def.help}</p></div>
    <div className="flex shrink-0 items-center gap-2.5 text-sm"><span className={on ? 'font-semibold text-teal' : 'text-black/50'}>{on ? 'Actif' : 'Inactif'}</span>
      <Switch checked={on} disabled={disabled} label={def.label} onChange={() => ask('set', { key: def.key, scope: 'global', value: !on, locked: false }, `${def.label} : ${on ? 'désactiver' : 'activer'}`)} /></div></Row>;
}
function PaymentLimit({ def, current, onSave }: { def: Def; current: number; onSave: (value: number) => void }) {
  const [value, setValue] = useState(String(current)); useEffect(() => setValue(String(current)), [current]);
  const type = def.type as { min: number; max: number; unit: string }, n = Number(value), valid = value.trim() !== '' && Number.isInteger(n) && n >= type.min && n <= type.max;
  return <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3"><div className="min-w-40 flex-1"><p className="font-semibold text-ink">{def.label}</p><p className="mt-0.5 text-xs text-black/60">{def.help}</p></div>
    <form className="flex shrink-0 items-center gap-2.5 text-sm" onSubmit={e => { e.preventDefault(); if (valid && n !== current) onSave(n); }}>
      <Input type="number" aria-label={def.label} min={type.min} max={type.max} value={value} aria-invalid={!valid} onChange={e => setValue(e.target.value)} className="w-20 text-center tabular-nums" /><span className="w-16 text-black/60">{unitLabels[type.unit]}</span>
      {n !== current && <Button type="submit" disabled={!valid}>Enregistrer</Button>}</form></li>;
}

function CapabilityRow({ def, overview, active, ask }: { def: Def; overview: AdminOverview; active: (key: string, scope: string, ws?: string | null) => SettingOverride | undefined; ask: (a: 'set' | 'clear', i: Record<string, unknown>, s: string) => void }) {
  const global = active(def.key, 'global'), exceptions = overview.overrides.filter(o => o.key === def.key && ['account', 'project'].includes(o.scope)).length;
  const current = global ? global.value : def.default;
  const roleRows = def.scopes.includes('role') && def.type.kind === 'boolean' && def.workspaces.length > 1;
  return <li className={`flex gap-3 px-5 py-4 sm:flex-row sm:items-start ${def.type.kind === 'enum_set' ? 'flex-col' : 'flex-row items-start'}`}>
    <div className="min-w-0 flex-1">
      <p className="font-semibold text-ink">{def.label}</p>
      {def.help && <p className="mt-0.5 text-xs text-black/60">{def.help}</p>}
      <p className="mt-0.5 text-xs text-black/50">{def.workspaces.map(w => workspaceLabels[w]).join(' · ')}{def.ownerChoice ? ' · + consentement de l’Artisan' : ''}{def.delegable ? ' · délégable' : ''}</p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {global && <Badge tone="clay">Modifié pour la plateforme</Badge>}
        {global?.locked && <Badge tone="red"><Lock size={12} className="mr-1" aria-hidden="true" />Verrouillé</Badge>}
        {exceptions > 0 && <Badge>{exceptions} exception{exceptions > 1 ? 's' : ''}</Badge>}
        {global && <button type="button" className="min-h-8 px-1 text-xs font-semibold text-teal hover:underline" onClick={() => ask('clear', { key: def.key, scope: 'global' }, `${def.label} : revenir à la valeur par défaut`)}>Rétablir le défaut</button>}
        {def.type.kind === 'boolean' && <button type="button" className="min-h-8 px-1 text-xs font-semibold text-black/55 hover:text-ink hover:underline" onClick={() => ask('set', { key: def.key, scope: 'global', value: current, locked: !global?.locked }, `${def.label} : ${global?.locked ? 'déverrouiller' : 'verrouiller (coupe toutes les exceptions)'}`)}>{global?.locked ? 'Déverrouiller' : 'Verrouiller'}</button>}
      </div>
      {roleRows && <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-black/60"><span className="font-semibold">Par espace :</span>{def.workspaces.map(ws => {
        const role = active(def.key, 'role', ws);
        return <label key={ws} className="flex items-center gap-1.5">{workspaceLabels[ws]}<select value={role ? String(role.value) : 'inherit'} className="min-h-8 rounded-lg border border-black/10 bg-white px-2 py-1 text-xs"
          onChange={e => e.target.value === 'inherit' ? ask('clear', { key: def.key, scope: 'role', workspace: ws }, `${def.label} (${workspaceLabels[ws]}) : hériter`) : ask('set', { key: def.key, scope: 'role', workspace: ws, value: e.target.value === 'true' }, `${def.label} (${workspaceLabels[ws]}) : ${e.target.value === 'true' ? 'actif' : 'restreint'}`)}>
          <option value="inherit">Hérite</option><option value="true">Actif</option><option value="false">Restreint</option></select></label>;
      })}</div>}
    </div>
    <div className="flex shrink-0 items-center gap-3 sm:pt-0.5">
      {def.type.kind === 'enum_set' ? <fieldset className="flex flex-wrap gap-2"><legend className="sr-only">{def.label}</legend>{def.type.values.map(mode => {
          const list: string[] = Array.isArray(current) ? current : [], on = list.includes(mode), next = on ? list.filter(m => m !== mode) : [...list, mode];
          return <label key={mode} className={`flex min-h-9 items-center gap-2 rounded-lg border px-2.5 text-sm ${on ? 'border-teal/40 bg-teal/[0.06] text-ink' : 'border-black/10 text-black/60'}`}>
            <input type="checkbox" className="h-4 w-4 accent-teal" checked={on} disabled={!next.length}
              onChange={() => ask('set', { key: def.key, scope: 'global', value: (def.type as any).values.filter((m: string) => next.includes(m)) }, `${def.label} : ${on ? 'retirer' : 'ajouter'} « ${modeLabels[mode]} »`)} />{modeLabels[mode]}</label>;
        })}</fieldset>
        : <><span className={`text-sm font-semibold ${current === false ? 'text-clay' : 'text-teal'}`}>{current === false ? 'Restreint' : 'Actif'}</span>
          <Switch checked={current !== false} label={`${def.label} sur la plateforme`} onChange={() => ask('set', { key: def.key, scope: 'global', value: current === false, locked: false }, `${def.label} : ${current === false ? 'activer' : 'restreindre'} sur la plateforme`)} /></>}
    </div>
  </li>;
}

function ChoiceRow({ def, current, overridden, onSave, onReset }: { def: any; current: string; overridden: boolean; onSave: (v: string) => void; onReset: () => void }) {
  const [value, setValue] = useState(current); useEffect(() => setValue(current), [current]);
  return <li className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
    <div className="min-w-0 flex-1"><p className="font-semibold text-ink">{def.label}</p>
      {def.help && <p className="mt-0.5 text-xs text-black/60">{def.help}</p>}
      <p className="mt-0.5 text-xs text-black/50">Défaut : {engineLabels[def.default] ?? def.default} · {def.effect === 'live' ? 'effet immédiat' : 'nouveaux dossiers uniquement'} · clé dans Intégrations & API</p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">{overridden && <Badge tone="clay">Modifié pour la plateforme</Badge>}
        {overridden && <button type="button" className="min-h-8 px-1 text-xs font-semibold text-teal hover:underline" onClick={onReset}>Rétablir le défaut</button>}</div></div>
    <div className="flex shrink-0 flex-wrap items-center gap-2"><label className="text-sm"><span className="sr-only">{def.label}</span>
      <select value={value} onChange={e => setValue(e.target.value)} className="min-h-10 rounded-xl border border-black/10 bg-white px-3 py-2 text-sm">
        {def.type.values.map((v: string) => <option key={v} value={v}>{engineLabels[v] ?? v}</option>)}</select></label>
      <Button type="button" disabled={value === current} onClick={() => onSave(value)}>Enregistrer</Button></div>
  </li>;
}

function ValueRow({ def, current, overridden, onSave, onReset }: { def: any; current: number; overridden: boolean; onSave: (v: number) => void; onReset: () => void }) {
  const [value, setValue] = useState(String(current)); useEffect(() => setValue(String(current)), [current]);
  const n = Number(value), valid = Number.isInteger(n) && n >= def.type.min && n <= def.type.max && n !== current;
  return <li className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
    <div className="min-w-0 flex-1"><p className="font-semibold text-ink">{def.label}</p>
      <p className="mt-0.5 text-xs text-black/50">Défaut {def.default} · bornes {def.type.min}–{def.type.max} {unitLabels[def.type.unit]} · {def.effect === 'live' ? 'effet immédiat' : 'nouveaux dossiers uniquement'}</p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">{overridden && <Badge tone="clay">Modifié pour la plateforme</Badge>}
        {overridden && <button type="button" className="min-h-8 px-1 text-xs font-semibold text-teal hover:underline" onClick={onReset}>Rétablir le défaut</button>}</div></div>
    <div className="flex shrink-0 items-center gap-2"><label className="flex items-center gap-2 text-sm"><span className="sr-only">{def.label}</span>
      <Input type="number" min={def.type.min} max={def.type.max} value={value} onChange={e => setValue(e.target.value)} className="w-24 py-2 text-right tabular-nums" /><span className="text-black/55">{unitLabels[def.type.unit]}</span></label>
      <Button type="button" disabled={!valid} onClick={() => onSave(n)}>Enregistrer</Button></div>
  </li>;
}


function Exceptions({ overview, ask }: { overview: AdminOverview; ask: (a: 'set' | 'clear', i: Record<string, unknown>, s: string) => void }) {
  const { targets, error } = useTargets();
  const keys = SETTINGS_CATALOG.filter(d => d.family === 'capability' && d.implemented && d.scopes.some(s => s === 'account' || s === 'project'));
  const [form, setForm] = useState({ key: keys[0]?.key ?? '', scope: 'account', target: '', workspace: '', value: 'false', until: '', modes: [] as string[] });
  const def = keys.find(d => d.key === form.key), scopes = (def?.scopes ?? []).filter(s => s === 'account' || s === 'project');
  const list = overview.overrides.filter(o => o.scope === 'account' || o.scope === 'project');
  const label = (o: SettingOverride) => `${settingLabel(o.key)} · ${scopeLabels[o.scope]} ${o.target_label ?? ''}${o.workspace ? ` (${workspaceLabels[o.workspace]})` : ''}`;
  return <div className="space-y-4"><Card className="space-y-3"><h2 className="font-bold">Nouvelle exception</h2>
    <p className="text-sm text-black/60">Restreindre une fonction pour un compte ou un chantier, ou l’ouvrir temporairement quand la plateforme l’a restreinte (Admin uniquement, échéance obligatoire). Impossible si la valeur est verrouillée.</p>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm font-semibold">Fonction<select className="mt-1 w-full rounded-xl border border-black/10 p-3" value={form.key} onChange={e => setForm({ ...form, key: e.target.value, scope: 'account', target: '' })}>{keys.map(k => <option key={k.key} value={k.key}>{k.label}</option>)}</select></label>
      <label className="text-sm font-semibold">Portée<select className="mt-1 w-full rounded-xl border border-black/10 p-3" value={form.scope} onChange={e => setForm({ ...form, scope: e.target.value, target: '' })}>{scopes.map(s => <option key={s} value={s}>{scopeLabels[s]}</option>)}</select></label>
      <label className="text-sm font-semibold">{form.scope === 'account' ? 'Compte' : 'Chantier'}<select className="mt-1 w-full rounded-xl border border-black/10 p-3" value={form.target} onChange={e => setForm({ ...form, target: e.target.value })}>
        <option value="">Choisir…</option>{(form.scope === 'account' ? targets?.accounts.filter(a => a.roles.some(r => def?.workspaces.includes(r as any))) : targets?.projects)?.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
      {def && def.workspaces.length > 1 && <label className="text-sm font-semibold">Espace<select className="mt-1 w-full rounded-xl border border-black/10 p-3" value={form.workspace} onChange={e => setForm({ ...form, workspace: e.target.value })}>
        <option value="">Tous</option>{def.workspaces.map(w => <option key={w} value={w}>{workspaceLabels[w]}</option>)}</select></label>}
      {def?.type.kind === 'boolean' && <label className="text-sm font-semibold">Effet<select className="mt-1 w-full rounded-xl border border-black/10 p-3" value={form.value} onChange={e => setForm({ ...form, value: e.target.value })}>
        <option value="false">Restreindre</option><option value="true">Ouvrir (exception positive)</option></select></label>}
      {def?.type.kind === 'enum_set' && <fieldset className="text-sm"><legend className="font-semibold">Modes autorisés</legend><div className="mt-1 flex flex-wrap gap-3">{def.type.values.map(m =>
        <label key={m} className="flex items-center gap-2"><input type="checkbox" checked={form.modes.includes(m)} onChange={() => setForm({ ...form, modes: form.modes.includes(m) ? form.modes.filter(x => x !== m) : [...form.modes, m] })} />{modeLabels[m]}</label>)}</div></fieldset>}
      <label className="text-sm font-semibold">Fin {form.value === 'true' ? '(obligatoire)' : '(facultative)'}<Input type="date" value={form.until} onChange={e => setForm({ ...form, until: e.target.value })} className="mt-1" /></label>
    </div>
    <Button type="button" disabled={!form.target || (def?.type.kind === 'enum_set' ? !form.modes.length : form.value === 'true' && !form.until)} onClick={() => ask('set', {
      key: form.key, scope: form.scope, [form.scope === 'account' ? 'user_id' : 'project_id']: form.target, workspace: form.workspace || null,
      value: def?.type.kind === 'enum_set' ? (def.type as any).values.filter((m: string) => form.modes.includes(m)) : form.value === 'true', valid_until: form.until ? new Date(`${form.until}T23:59:59`).toISOString() : null,
    }, `${def?.label} : ${form.value === 'true' ? 'ouvrir' : 'restreindre'} pour ${(form.scope === 'account' ? targets?.accounts : targets?.projects)?.find(t => t.id === form.target)?.name ?? ''}`)}>Préparer l’exception</Button></Card>
    <Card><h2 className="font-bold">Exceptions en vigueur ({list.length})</h2>{!list.length ? <p className="mt-2 text-sm text-black/60">Aucune exception.</p> :
      <div className="mt-3"><DataTable label="Exceptions en vigueur" rows={list} rowKey={o => o.id} columns={[
        { id: 'what', header: 'Exception', sortValue: o => label(o), cell: o => <span className="break-words font-semibold">{label(o)}</span> },
        { id: 'value', header: 'Valeur', sortValue: o => formatSettingValue(o.key, o.value), cell: o => formatSettingValue(o.key, o.value) },
        { id: 'until', header: 'Échéance', hideBelow: 'sm', sortValue: o => o.valid_until ?? '', cell: o => <span className="text-black/65">{o.valid_until ? `jusqu’au ${new Date(o.valid_until).toLocaleDateString('fr-FR')}` : 'sans échéance'}{!o.live ? ' · expirée' : ''}</span> },
        { id: 'reason', header: 'Motif', hideBelow: 'md', cell: o => <span className="text-black/65">{o.mandate_id ? 'Posée par un Gestionnaire mandaté · ' : ''}{o.reason}</span> },
        { id: 'act', header: <span className="sr-only">Action</span>, align: 'right', cell: o => <button type="button" className="min-h-9 rounded-xl px-3 font-semibold text-teal" onClick={() => ask('clear', { key: o.key, scope: o.scope, workspace: o.workspace, user_id: o.user_id, project_id: o.project_id }, `Retirer : ${label(o)}`)}>Retirer</button> },
      ] satisfies DataColumn<(typeof list)[number]>[]} /></div>}</Card></div>;
}

function Preview() {
  const { targets, error } = useTargets();
  const [user, setUser] = useState(''), [ws, setWs] = useState('client'), [project, setProject] = useState(''), [result, setResult] = useState<EffectiveSettings | null>(null), [failure, setFailure] = useState('');
  const account = targets?.accounts.find(a => a.id === user);
  return <Card className="space-y-3"><h2 className="font-bold">Voir comme…</h2><p className="text-sm text-black/60">Affiche les options effectives d’un compte et leur origine, sans afficher ses données ni rien modifier.</p>
    {(error || failure) && <p role="alert" className="text-sm text-red-700">{error || failure}</p>}
    <div className="grid gap-3 sm:grid-cols-3">
      <label className="text-sm font-semibold">Compte<select className="mt-1 w-full rounded-xl border border-black/10 p-3" value={user} onChange={e => { setUser(e.target.value); setResult(null); const a = targets?.accounts.find(x => x.id === e.target.value); if (a && !a.roles.includes(ws)) setWs(a.roles[0]); }}>
        <option value="">Choisir…</option>{targets?.accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
      <label className="text-sm font-semibold">Espace<select className="mt-1 w-full rounded-xl border border-black/10 p-3" value={ws} onChange={e => setWs(e.target.value)}>{(account?.roles ?? ['client', 'contractor']).map(r => <option key={r} value={r}>{workspaceLabels[r]}</option>)}</select></label>
      <label className="text-sm font-semibold">Chantier (facultatif)<select className="mt-1 w-full rounded-xl border border-black/10 p-3" value={project} onChange={e => setProject(e.target.value)}><option value="">Aucun</option>{targets?.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label></div>
    <Button type="button" disabled={!user} onClick={() => { setFailure(''); fetchAdminPreview(user, ws, project || null).then(setResult).catch((e: any) => setFailure(e.message)); }}>Simuler</Button>
    {result && <table className="w-full text-left text-sm"><thead><tr className="text-xs text-black/50"><th className="py-2">Option</th><th>Valeur</th><th>Origine</th></tr></thead><tbody>
      {Object.entries(result.settings).map(([key, e]) => <tr key={key} className="border-t border-black/5"><td className="py-2">{settingLabel(key)}</td>
        <td>{e.state === 'unavailable' ? <Badge tone="clay">Indisponible</Badge> : formatSettingValue(key, e.value)}{e.owner_choice !== undefined && <span className="ml-2 text-xs text-black/50">Choix de l’Artisan : {e.owner_choice ? 'oui' : 'non'}</span>}</td>
        <td className="text-xs text-black/60">{sourceLabels[e.source] ?? e.source}</td></tr>)}</tbody></table>}</Card>;
}

function History() {
  const [rows, setRows] = useState<SettingEvent[]>([]), [more, setMore] = useState(true), [error, setError] = useState('');
  const page = useCallback(async (before?: SettingEvent) => { try { const next = await fetchAdminHistory(null, before); setRows(r => before ? [...r, ...next] : next); setMore(next.length === 50); } catch (e: any) { setError(e.message); } }, []);
  useEffect(() => { void page(); }, [page]);
  const describe = (e: SettingEvent) => e.action === 'trade_active' ? `Métier ${e.target_ref} : ${e.new_value ? 'activé' : 'désactivé'}`
    : e.action === 'trade_create' ? `Métier ajouté : ${e.new_value}` : e.action === 'trade_rename' ? `Métier renommé : ${e.old_value} → ${e.new_value}`
    : e.action === 'trade_proposal' ? `Proposition « ${e.old_value} » ${e.new_value?.decision === 'accept' ? 'acceptée' : 'refusée'}`
    : `${settingLabel(e.key)} · ${scopeLabels[e.scope]}${e.target_label ? ` ${e.target_label}` : ''}${e.workspace ? ` (${workspaceLabels[e.workspace]})` : ''} : ${e.action === 'clear' ? 'retour à l’héritage' : `${formatSettingValue(e.key, e.old_value)} → ${formatSettingValue(e.key, e.new_value)}${e.new_locked ? ' (verrouillée)' : ''}`}`;
  return <Card>{error && <p role="alert" className="text-sm text-red-700">{error}</p>}{!rows.length ? <p className="text-sm text-black/60">Aucune modification.</p> :
    <ol className="divide-y divide-black/5">{rows.map(e => <li key={e.id} className="py-3 text-sm"><p className="font-semibold">{describe(e)}</p>
      <p className="text-xs text-black/50">{new Date(e.created_at).toLocaleString('fr-FR')} · {e.actor ?? 'Équipe D.A.O.'}{e.mandate_id ? ' (mandat)' : ''} · v{e.version} · {e.reason}</p></li>)}</ol>}
    {more && rows.length > 0 && <button type="button" className="mt-3 min-h-10 rounded-xl px-3 text-sm font-semibold text-teal" onClick={() => void page(rows[rows.length - 1])}>Plus ancien</button>}</Card>;
}
