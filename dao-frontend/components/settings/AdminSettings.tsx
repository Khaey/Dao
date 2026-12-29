'use client';
import Link from 'next/link';
import { StaffButton as Button, StaffHeader } from '../backoffice/PageChrome';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronRight, History as HistoryIcon, ListChecks, Lock, ShieldCheck, SlidersHorizontal, UserCog, UserSearch, type LucideIcon } from 'lucide-react';
import { Badge, Card, DataTable, Input, type DataColumn } from '../ui';
import { Chips, DeckCard, DetailPanel, SearchField } from '../referential/DeckTools';
import { cn } from '../../lib/utils';
import { useTargets } from './useTargets';
import AdminDelegations from './AdminDelegations';
import AdminIntegrations from './AdminIntegrations';
import { topics, type TopicId, type TopicLink } from './topics';
import {
  SETTINGS_CATALOG, adminSettingCommand, definitionOf, paymentHolder, fetchAdminHistory, fetchAdminOverview, fetchAdminPreview, formatSettingValue,
  engineLabels, modeLabels, scopeLabels, settingLabel, sourceLabels, unitLabels, workspaceLabels, type AdminOverview, type PaymentHolder, type EffectiveSettings, type SettingEvent, type SettingOverride,
} from '../../lib/settings';
import { cleanRib, showRib, validRib } from '../payments/model';

type Tool = 'exceptions' | 'delegations' | 'preview' | 'history' | 'fixed';
type View = TopicId | Tool;
const tools: Array<[Tool, string, LucideIcon]> = [['exceptions', 'Exceptions', ListChecks], ['delegations', 'Délégations', UserCog], ['preview', 'Vérifier un compte', UserSearch], ['history', 'Historique', HistoryIcon], ['fixed', 'Règles fixes', ShieldCheck]];
const fixedRules = ['Attribution commerciale par lot uniquement, jamais par sous-lot.', 'Accès aux données : JWT et RLS font foi ; un paramètre ne donne jamais un accès.',
  'Suspension de compte : gérée dans Utilisateurs & rôles, pas ici.', 'Effets juridiques de la signature, de la réception et des garanties : décision séparée.',
  'Devise TND / millimes ; fiscalité hors paramètres.', 'Le logiciel ne déplace aucun argent : il garde la trace de ce que chacun a confirmé.', 'Notifications critiques (attribution, revue, contrat) non désactivables.',
  'Secrets et exploitation (Supabase, e-mail, VPS, OCE) hors de l’interface produit.', 'Choix des titulaires (opt-in Artisan, coordonnées publiques, contrat par chantier) : modifiables seulement par eux.'];
type Def = (typeof SETTINGS_CATALOG)[number];
type Ask = (action: 'set' | 'clear', input: Record<string, unknown>, summary: string) => void;
type Active = (key: string, scope: string, ws?: string | null) => SettingOverride | undefined;
type RowProps = { overview: AdminOverview; active: Active; ask: Ask; onExceptions: () => void };
type Pending = { action: 'set' | 'clear'; input: Record<string, unknown>; summary: string } | null;
/** Réglage courant : appliqué tout de suite, avec « Annuler ». Le motif reste demandé pour un réglage sensible ou une exception. */
const QUICK_REASON = 'Changé depuis Paramètres, sans motif saisi';
const normalize = (text: string) => text.toLocaleLowerCase('fr').normalize('NFD').replace(/[̀-ͯ]/g, '');
const valueText = (def: Def, value: any) => def.type.kind === 'boolean' ? (value ? 'activé' : 'désactivé') : formatSettingValue(def.key, value);

export function Switch({ checked, label, disabled, onChange }: { checked: boolean; label: string; disabled?: boolean; onChange: () => void }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={onChange}
    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition focus:outline-none focus-visible:ring-4 focus-visible:ring-teal/25 disabled:opacity-50 ${checked ? 'bg-teal' : 'bg-black/20'}`}>
    <span aria-hidden="true" className={`inline-block h-5 w-5 rounded-full bg-white shadow transition ${checked ? 'translate-x-6' : 'translate-x-1'}`} />
  </button>;
}

export default function AdminSettings({ tabs }: { tabs?: React.ReactNode }) {
  const [view, setView] = useState<View>('create'), [data, setData] = useState<AdminOverview | null>(null), [error, setError] = useState(''), [status, setStatus] = useState('');
  const [undo, setUndo] = useState<(() => void) | null>(null), [changedOnly, setChangedOnly] = useState(false);
  const [pending, setPending] = useState<Pending>(null), [reason, setReason] = useState(''), [saving, setSaving] = useState(false), [query, setQuery] = useState('');
  const load = useCallback(async () => { setError(''); try { setData(await fetchAdminOverview()); } catch (e: any) { setError(e.message || 'Chargement impossible.'); } }, []);
  useEffect(() => { void load(); }, [load]);
  const find = (key: string, scope: string, ws: string | null = null, user: string | null = null, project: string | null = null) =>
    data?.overrides.find(o => o.key === key && o.scope === scope && o.workspace === ws && o.user_id === user && o.project_id === project);
  const active: Active = (key, scope, ws = null) => find(key, scope, ws);
  const say = (text: string) => { setUndo(null); setStatus(text); };
  async function run(change: NonNullable<Pending>, why: string, before?: SettingOverride) {
    setSaving(true); setError(''); say('');
    try {
      const done = await adminSettingCommand(change.action, { ...change.input, reason: why }); setPending(null);
      setStatus(`${change.summary}. Enregistré.`);
      if (why === QUICK_REASON) setUndo(() => () => void run({ action: before ? 'set' : 'clear', summary: 'Changement annulé',
        input: { key: change.input.key, scope: 'global', ...(before ? { value: before.value, locked: before.locked } : {}), expected_override_id: done?.override_id ?? null } }, 'Changement annulé'));
      await load();
    } catch (e: any) { setError(e.message || 'Modification refusée.'); } finally { setSaving(false); }
  }
  const ask: Ask = (action, input, summary) => {
    if (saving) return;
    const before = find(String(input.key), String(input.scope), (input.workspace as string) ?? null, (input.user_id as string) ?? null, (input.project_id as string) ?? null);
    const change = { action, input: { ...input, expected_override_id: before?.id ?? null }, summary };
    if (action === 'set' && input.scope === 'global' && !input.locked && !before?.locked && definitionOf(String(input.key))?.sensitivity === 'normal') { void run(change, QUICK_REASON, before); return; }
    setPending(change); setReason(''); say('');
  };
  const open = (next: View) => { setView(next); setQuery(''); setChangedOnly(false); say(''); };
  const changed = useMemo(() => new Set((data?.overrides ?? []).filter(o => (o.scope === 'global' && (o.locked || JSON.stringify(o.value) !== JSON.stringify(definitionOf(o.key)?.default))) || o.scope === 'role').map(o => o.key)), [data]);
  const words = normalize(query.trim()), filtering = !!words || changedOnly;
  const hit = (...texts: Array<string | undefined>) => !words || texts.some(text => text && normalize(text).includes(words));
  const shown = topics.filter(topic => filtering || topic.id === view).map(topic => ({ ...topic,
    groups: topic.groups.map(group => ({ ...group, keys: group.keys.filter(key => !filtering || (!changedOnly || changed.has(key)) && hit(settingLabel(key), definitionOf(key)?.help, group.title, topic.title)) })).filter(group => group.keys.length),
    links: (topic.links ?? []).filter(link => !filtering || !changedOnly && hit(link.label, link.help, topic.title)) })).filter(topic => !filtering || topic.groups.length || topic.links.length);
  const isTopic = topics.some(topic => topic.id === view);
  const row: RowProps | null = data && { overview: data, active, ask, onExceptions: () => open('exceptions') };
  const entry = (id: View, label: string, Icon: LucideIcon) => <button key={id} type="button" aria-current={!filtering && view === id ? 'page' : undefined} onClick={() => open(id)}
    className={cn('flex min-h-10 w-full items-center gap-2.5 rounded-field px-3 text-left text-sm transition', !filtering && view === id ? 'bg-vif font-semibold text-white' : 'font-medium text-ink/75 hover:bg-deck-closed hover:text-ink')}><Icon size={17} strokeWidth={1.8} aria-hidden="true" className="shrink-0" />{label}</button>;
  return <section className="space-y-3 lg:space-y-4" aria-labelledby="staff-page-title">
    <StaffHeader slim group="Gouvernance" title="Paramètres D.A.O" crumb="Paramètres" description="Un changement vaut pour la suite. Ce qui existe déjà ne bouge pas." />
    {tabs}
    <div className="grid gap-3 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-5">
      <nav aria-label="Rubriques des paramètres" className="hidden space-y-1 self-start rounded-panel border border-deck-line bg-deck-card p-2 lg:sticky lg:top-4 lg:block">
        {topics.map(topic => entry(topic.id, topic.title, topic.icon))}
        <p className="border-t border-deck-line px-3 pb-1 pt-3 text-xs font-semibold text-ink/60">Cas particuliers et contrôle</p>
        {tools.map(([id, label, Icon]) => entry(id, label, Icon))}
      </nav>
      <div className="min-w-0 space-y-3">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
          <SearchField label="Rechercher un réglage" value={query} onChange={setQuery} />
          <Chips label="Filtrer les réglages" value={changedOnly ? 'changed' : 'all'} onChange={value => setChangedOnly(value === 'changed')} options={[['all', 'Tous'], ['changed', 'Modifiés', changed.size]]} />
          <div className="col-span-2 lg:hidden"><select aria-label="Rubrique" value={view} onChange={e => open(e.target.value as View)} className="min-h-11 w-full rounded-field border border-deck-line bg-deck-card px-3 text-[15px] font-semibold text-ink">
            <optgroup label="Réglages">{topics.map(topic => <option key={topic.id} value={topic.id}>{topic.title}</option>)}</optgroup>
            <optgroup label="Cas particuliers et contrôle">{tools.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</optgroup></select></div>
        </div>
        {error && <p role="alert" className="rounded-field bg-red-50 p-3.5 text-sm text-red-800">{error}</p>}
        <div className={status ? 'flex items-center justify-between gap-3 rounded-field border border-deck-line border-l-4 border-l-deck-green bg-deck-card px-3.5 py-2 text-sm text-ink' : 'sr-only'}><p role="status" aria-live="polite">{status}</p>
          {undo && <button type="button" disabled={saving} onClick={undo} className="min-h-9 shrink-0 font-semibold text-teal hover:underline">Annuler</button>}</div>
        {!row || !data ? !error && <div aria-busy="true" className="space-y-2"><p role="status" className="sr-only">Chargement…</p>{[0, 1, 2].map(k => <div key={k} className="h-16 animate-pulse rounded-panel bg-black/5" />)}</div>
          : filtering || isTopic ? <>
            {filtering && !shown.length && <DeckCard label="Aucun résultat"><p className="text-sm text-ink/70">{changedOnly ? 'Aucun réglage modifié : D.A.O. utilise partout ses valeurs de départ.' : `Aucun réglage ne correspond à « ${query} ».`}</p></DeckCard>}
            {shown.map(topic => <DeckCard key={topic.id} label={topic.title}>
              <h2 className="flex items-center gap-2 text-lg font-bold text-ink"><topic.icon size={19} aria-hidden="true" className="text-vif" />{topic.title}</h2>
              {topic.groups.map(group => <div key={group.title} data-testid={topic.id === 'payment' ? 'payment-settings' : undefined}>
                <h3 className="rounded-field bg-deck-closed px-3 py-1.5 text-[13px] font-bold text-ink">{group.title}</h3>
                <ul className="divide-y divide-deck-line">
                  {!filtering && group.title === 'Quand payer' && <Always name="Par lot" help="En une fois, quand le lot est terminé." />}
                  {!filtering && group.title === 'Comment payer' && <Always name="Virement direct" help="Le Client paie l’Artisan depuis sa banque." />}
                  {group.keys.map(key => { const def = definitionOf(key)!; return key === 'payments.held' ? <HeldSettings key={key} def={def} row={row} /> : <SettingRow key={key} def={def} {...row} />; })}
                </ul></div>)}
              {topic.links.length > 0 && <div>{topic.groups.length > 0 && <h3 className="rounded-field bg-deck-closed px-3 py-1.5 text-[13px] font-bold text-ink">Réglé sur un autre écran</h3>}
                <ul className="divide-y divide-deck-line">{topic.links.map(link => <LinkRow key={link.label} {...link} />)}</ul></div>}
              {topic.id === 'integrations' && !filtering && <AdminIntegrations onStatus={say} />}
            </DeckCard>)}
          </> : <>
            {view === 'exceptions' && <Exceptions overview={data} ask={ask} />}
            {view === 'delegations' && <AdminDelegations onStatus={say} />}
            {view === 'preview' && <Preview />}
            {view === 'history' && <History />}
            {view === 'fixed' && <Card><h2 className="font-bold">Règles fixes</h2><p className="mt-1 text-sm text-ink/70">Personne ne peut les changer ici.</p><ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-ink/80">{fixedRules.map(r => <li key={r}>{r}</li>)}</ul></Card>}
          </>}
      </div>
    </div>
    {pending && <div className="fixed inset-0 z-[60] flex items-end justify-center bg-ink/40 p-4 sm:items-center">
      <Card role="dialog" aria-modal="true" aria-labelledby="pending-title" className="w-full max-w-lg space-y-3"><h2 id="pending-title" className="font-bold">Confirmer : {pending.summary}</h2>
        <p className="text-sm text-ink/70">Vaut pour les nouvelles actions. Ce qui existe déjà ne bouge pas.</p>
        <label className="block text-sm font-semibold">Motif (obligatoire)<textarea autoFocus value={reason} onChange={e => setReason(e.target.value)} maxLength={500} rows={2} className="mt-1 w-full rounded-field border border-deck-line bg-transparent p-3 text-sm" /></label>
        <div className="flex flex-wrap gap-2"><Button type="button" disabled={saving || reason.trim().length < 5} onClick={() => void run(pending, reason)}>{saving ? 'Enregistrement…' : 'Confirmer'}</Button>
          <button type="button" className="min-h-10 rounded-field border border-deck-line px-4 text-sm font-semibold hover:bg-sand" onClick={() => setPending(null)}>Annuler</button></div></Card></div>}
  </section>;
}

function Always({ name, help }: { name: string; help: string }) {
  return <li className="flex items-center gap-3 px-3 py-3"><div className="min-w-0 flex-1"><p className="font-semibold text-ink">{name}</p><p className="mt-0.5 text-[13px] text-ink/65">{help}</p></div><span className="inline-flex shrink-0 items-center gap-1.5 text-[13px] text-ink/65"><Lock size={13} aria-hidden="true" />Toujours actif</span></li>;
}
function LinkRow({ href, label, help }: TopicLink) {
  return <li><Link href={href} className="flex items-center gap-3 rounded-field px-3 py-3 hover:bg-deck-closed"><span className="min-w-0 flex-1"><span className="block font-semibold text-ink">{label}</span><span className="mt-0.5 block text-[13px] text-ink/65">{help}</span></span><ChevronRight size={18} aria-hidden="true" className="shrink-0 text-ink/45" /></Link></li>;
}

/** Une ligne : le nom, une phrase, la commande. Le reste est dans « Plus d’options ». */
function SettingRow({ def, active, ask, overview, onExceptions, bare = false, disabled = false }: RowProps & { def: Def; bare?: boolean; disabled?: boolean }) {
  const Row = bare ? 'div' : 'li', type = def.type, global = active(def.key, 'global'), current = global ? global.value : def.default, [more, setMore] = useState(false);
  const exceptions = overview.overrides.filter(o => o.key === def.key && o.scope !== 'global').length;
  const isChanged = !!global && JSON.stringify(global.value) !== JSON.stringify(def.default);
  const set = (value: unknown) => ask('set', { key: def.key, scope: 'global', value, locked: false }, `${def.label} : ${valueText(def, value)}`);
  const wide = type.kind !== 'boolean';
  return <Row className={cn('flex gap-x-3 gap-y-2 px-3 py-3', wide ? 'flex-wrap items-center' : 'items-center')}>
    <div className={cn('min-w-0 flex-1', wide && 'basis-full sm:basis-52')}><p className="font-semibold text-ink">{def.label}
      {(isChanged || global?.locked || exceptions > 0) && <span className="ml-2 inline-flex flex-wrap gap-1.5 align-middle">{isChanged && <Badge tone="clay">Modifié</Badge>}{global?.locked && <Badge tone="red">Verrouillé</Badge>}{exceptions > 0 && <Badge>{exceptions} exception{exceptions > 1 ? 's' : ''}</Badge>}</span>}</p>
      {def.help && <p className="mt-0.5 text-[13px] text-ink/65">{def.help}</p>}</div>
    <div className={cn('flex items-center gap-2', wide ? 'min-w-0 max-sm:w-full max-sm:justify-between sm:shrink-0' : 'shrink-0')}>
      {type.kind === 'boolean' && <Switch checked={current === true} disabled={disabled} label={def.label} onChange={() => set(current !== true)} />}
      {type.kind === 'int' && <NumberField def={def} current={Number(current)} onSave={set} />}
      {type.kind === 'enum' && <select aria-label={def.label} value={String(current)} onChange={e => set(e.target.value)} className="min-h-10 min-w-0 rounded-field border border-deck-line bg-transparent px-3 text-sm">{type.values.map(v => <option key={v} value={v}>{engineLabels[v] ?? v}</option>)}</select>}
      {type.kind === 'enum_set' && <fieldset className="flex flex-wrap gap-2"><legend className="sr-only">{def.label}</legend>{type.values.map(mode => {
        const list: string[] = Array.isArray(current) ? current : [], on = list.includes(mode), next = type.values.filter(m => m === mode ? !on : list.includes(m));
        return <label key={mode} className={cn('flex min-h-9 items-center gap-2 rounded-chip border px-2.5 text-[13.5px]', on ? 'border-vif bg-deck-open text-ink' : 'border-deck-line text-ink/70')}>
          <input type="checkbox" className="h-4 w-4 accent-vif" checked={on} disabled={next.length < type.minItems} onChange={() => set(next)} />{modeLabels[mode]}</label>; })}</fieldset>}
      <button type="button" aria-label={`Plus d’options : ${def.label}`} title="Plus d’options" onClick={() => setMore(true)} className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-field text-ink/55 hover:bg-deck-closed hover:text-ink"><SlidersHorizontal size={16} aria-hidden="true" /></button>
    </div>
    {more && <SettingDetail {...{ def, active, ask, overview }} exceptions={exceptions} onExceptions={onExceptions} onClose={() => setMore(false)} />}
  </Row>;
}
function NumberField({ def, current, onSave }: { def: Def; current: number; onSave: (value: number) => void }) {
  const [value, setValue] = useState(String(current)); useEffect(() => setValue(String(current)), [current]);
  const type = def.type as { min: number; max: number; unit: string }, n = Number(value), valid = value.trim() !== '' && Number.isInteger(n) && n >= type.min && n <= type.max;
  return <form className="flex flex-wrap items-center gap-2 text-sm sm:justify-end" onSubmit={e => { e.preventDefault(); if (valid && n !== current) onSave(n); }}>
    <Input type="number" aria-label={def.label} title={`De ${type.min} à ${type.max}`} min={type.min} max={type.max} value={value} aria-invalid={!valid} onChange={e => setValue(e.target.value)} className="w-[4.5rem] px-2 py-2 text-center tabular-nums" /><span className="text-[13px] sm:w-[4.5rem] text-ink/65">{unitLabels[type.unit]}</span>
    {!valid ? <span className="text-xs text-red-700">De {type.min} à {type.max}</span> : n !== current && <Button type="submit">Enregistrer</Button>}</form>;
}
function SettingDetail({ def, active, ask, exceptions, onExceptions, onClose }: Pick<RowProps, 'active' | 'ask' | 'overview' | 'onExceptions'> & { def: Def; exceptions: number; onClose: () => void }) {
  const global = active(def.key, 'global'), type = def.type, current = global ? global.value : def.default;
  // La fenêtre se ferme avant la confirmation : une seule question à l'écran.
  const go: Ask = (...change) => { onClose(); ask(...change); };
  const line = 'flex items-start justify-between gap-4 py-2.5', action = 'min-h-10 w-full rounded-field border border-deck-line px-3 text-left text-sm font-semibold text-ink hover:bg-deck-closed';
  const individual = def.scopes.some(scope => scope === 'account' || scope === 'project');
  return <DetailPanel kicker="Plus d’options" title={def.label} sub={def.help} onClose={onClose}><div className="space-y-5 text-sm">
    <dl className="divide-y divide-deck-line border-y border-deck-line text-ink">
      <div className={line}><dt className="text-ink/65">Aujourd’hui</dt><dd className="text-right font-semibold">{formatSettingValue(def.key, current)}</dd></div>
      <div className={line}><dt className="text-ink/65">Au départ</dt><dd className="text-right">{formatSettingValue(def.key, def.default)}</dd></div>
      {type.kind === 'int' && <div className={line}><dt className="text-ink/65">Permis</dt><dd>de {type.min} à {type.max} {unitLabels[type.unit]}</dd></div>}
      <div className={line}><dt className="text-ink/65">Concerne</dt><dd className="text-right">{def.workspaces.map(w => workspaceLabels[w]).join(', ')}</dd></div>
      <div className={line}><dt className="text-ink/65">Prend effet</dt><dd className="text-right">{def.effect === 'live' ? 'tout de suite' : 'pour les nouvelles actions'}</dd></div>
      {global && <div className={line}><dt className="text-ink/65">Dernier motif</dt><dd className="min-w-0 break-words text-right">{global.reason}</dd></div>}
    </dl>
    {def.scopes.includes('role') && type.kind === 'boolean' && def.workspaces.length > 1 && <div className="space-y-2"><h3 className="font-bold text-ink">Régler par profil</h3>{def.workspaces.map(ws => { const role = active(def.key, 'role', ws);
      return <label key={ws} className="flex items-center justify-between gap-3">{workspaceLabels[ws]}<select value={role ? String(role.value) : 'inherit'} className="min-h-10 rounded-field border border-deck-line bg-transparent px-3" onChange={e => e.target.value === 'inherit' ? go('clear', { key: def.key, scope: 'role', workspace: ws }, `${def.label} (${workspaceLabels[ws]}) : comme tout le monde`)
        : go('set', { key: def.key, scope: 'role', workspace: ws, value: e.target.value === 'true' }, `${def.label} (${workspaceLabels[ws]}) : ${e.target.value === 'true' ? 'activé' : 'désactivé'}`)}><option value="inherit">Comme tout le monde</option><option value="true">Activé</option><option value="false">Désactivé</option></select></label>; })}</div>}
    <div className="space-y-2">
      {individual && <button type="button" className={action} onClick={() => { onClose(); onExceptions(); }}>{exceptions ? `Voir les exceptions (${exceptions})` : 'Faire une exception pour un compte ou un chantier'}</button>}
      {type.kind === 'boolean' && individual && <button type="button" className={action} onClick={() => go('set', { key: def.key, scope: 'global', value: current, locked: !global?.locked }, `${def.label} : ${global?.locked ? 'autoriser les exceptions' : 'interdire toute exception'}`)}>{global?.locked ? 'Autoriser de nouveau les exceptions' : 'Interdire toute exception (verrouiller)'}</button>}
      {global && <button type="button" className={action} onClick={() => go('clear', { key: def.key, scope: 'global' }, `${def.label} : valeur de départ`)}>Revenir à la valeur de départ</button>}
    </div></div></DetailPanel>;
}

const holders = [['dao', 'D.A.O.', 'L’équipe D.A.O. reçoit l’argent. Demande un agrément : voyez votre juriste avant d’activer.'], ['bank', 'Une banque', 'La banque garde l’argent sur un compte dédié.'], ['provider', 'Un prestataire', 'DHMAD ou un autre service d’escrow.']] as const;
/** Qui garde l'argent, quand un lot choisit ce mode. Tout est confirmé à la main tant qu'aucune liaison automatique n'existe. */
function HeldSettings({ def, row }: { def: Def; row: RowProps }) {
  const on = (row.active(def.key, 'global')?.value ?? def.default) === true;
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
  return <li data-testid="held-settings"><SettingRow bare def={def} {...row} disabled={!on && !saved} />
    {form && <form className="space-y-4 px-5 pb-4 text-sm" onSubmit={e => { e.preventDefault(); void save(); }}><fieldset><legend className="mb-2 font-semibold text-ink">Qui garde l’argent ?</legend><div className="grid gap-2 lg:grid-cols-3">{holders.map(([value, title, help]) => <label key={value} className={`flex cursor-pointer items-start gap-2.5 rounded-field border p-3 ${form.kind === value ? 'border-vif bg-deck-open' : 'border-deck-line'}`}>
        <input type="radio" name="held-kind" className="mt-0.5 h-4 w-4 flex-none accent-vif" checked={form.kind === value} onChange={() => change(saved?.kind === value ? { ...saved, rib: showRib(saved.rib) } : { kind: value, name: value === 'dao' ? 'D.A.O.' : '', accountHolder: '', rib: '' })} /><span className="min-w-0"><strong className="text-ink">{title}</strong><span className="block text-xs text-black/60">{help}</span></span></label>)}</div></fieldset>
      <div className="grid gap-3 lg:grid-cols-3">{([['Nom affiché', 'name', 'DHMAD'], ['Titulaire du compte', 'accountHolder', ''], ['RIB (20 chiffres)', 'rib', '']] as const).map(([text, key, hint]) => <label key={key} className="block text-xs font-semibold text-ink/75">{text}<Input className="mt-1" value={form[key]} placeholder={form.kind === 'provider' ? hint : ''} disabled={busy} maxLength={key === 'name' ? 80 : 120} onChange={e => change({ [key]: e.target.value })} /></label>)}</div>
      {cleanRib(form.rib).length >= 20 && !validRib(form.rib) && <p className="text-xs text-red-700">RIB invalide : vérifiez les 20 chiffres sur le relevé.</p>}
      {!saved && <p className="text-xs text-black/60">Enregistrez d’abord l’intermédiaire, puis activez ce mode.</p>}
      {message && <p role="status" className="text-teal">{message}</p>}
      {!same && <Button type="submit" disabled={busy || !ok}>Enregistrer</Button>}</form>}
    {error && <p role="alert" className="px-5 pb-4 text-sm text-red-700">{error}</p>}</li>;
}

function Exceptions({ overview, ask }: { overview: AdminOverview; ask: Ask }) {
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
