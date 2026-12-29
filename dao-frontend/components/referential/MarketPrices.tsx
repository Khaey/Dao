'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, Settings2, TriangleAlert } from 'lucide-react';
import { cn } from '../../lib/utils';
import { projectApi } from '../../lib/collaboration';
import { formatMillimes } from '../../lib/money';
import type { AdminCatalog } from '../../lib/referential';
import { StaffButton } from '../backoffice/PageChrome';
import { DataTable, type DataColumn } from '../ui';
import { StatusBadge, ToolButton, type StatusTone } from '../ui/layout';
import { Chips, DeckCard, DetailPanel, LotTitle, SearchField, SelectField, Toolbar } from './DeckTools';
import { priceUnit } from './WorkPrices';

// #1012 — ce que les devis des Artisans disent de chaque prix D.A.O. Le calcul vient de la base, qui ne rend que des résultats
// groupés ; aucun prix ne change sans « Accepter ce prix ».
type Split = { name: string; amount: number; artisans: number };
type MarketRow = {
  code: string; unitCode: string; label: string; revision: number | null; amount: number | null; artisans: number; projects: number;
  state: 'todo' | 'wait' | 'ok' | 'kept' | 'shown'; trust: 'good' | 'medium' | 'low'; outside: { kind: 'paper' | 'verified'; amount: number } | null;
  excluded: { high: number; low: number; other: number }; decision: { kind: 'accepted' | 'kept'; at: string } | null;
  market?: number; proposed?: number; low?: number; high?: number; quantityMin?: number; quantityMax?: number; trend?: 'rise' | 'fall' | null; capped?: boolean; linked?: boolean;
  regions?: string[]; byRegion?: Split[] | null; byQuality?: Split[] | null;
};
type Settings = { id: number; quotesFrom: string | null; effect: 'none' | 'propose'; minArtisans: number; minProjects: number; months: number; minGap: number; maxChange: number; vat: number;
  weightRecent: boolean; weightAwarded: boolean; weightDone: boolean; splitRegion: boolean; splitQuality: boolean; clientAnalysis: boolean };
type Market = { rows: MarketRow[]; settings: Settings };
type Row = MarketRow & { lot: string; symbol: string };
type State = 'all' | 'todo' | 'wait' | 'ok';

const call = (action: string, input: Record<string, unknown> = {}) => projectApi<Market>('/api/dao/simulator', { action, input });
const TRUST: Record<MarketRow['trust'], [string, StatusTone]> = { good: ['Bonne', 'success'], medium: ['Moyenne', 'waiting'], low: ['Faible', 'neutral'] };
const QUALITY: Record<string, string> = { economy: 'Économique', standard: 'Standard', premium: 'Haut de gamme' };
const day = (value: string) => new Date(value.length === 10 ? `${value}T00:00:00` : value).toLocaleDateString('fr-FR');
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
const per = (row: Row, amount: number) => `${formatMillimes(amount)}/${row.symbol}`;
const change = (from: number, to: number) => Math.round((to / from - 1) * 100);
const percent = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value)} %`;
const group = (row: Row): Exclude<State, 'all'> => row.state === 'todo' || row.state === 'wait' ? row.state : 'ok';
/** Date du jour à Tunis : un devis envoyé avant l'annonce ne peut pas être repris après coup. */
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Tunis' });

export default function MarketPrices({ catalog }: { catalog: AdminCatalog }) {
  const [market, setMarket] = useState<Market | null>(null), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [state, setState] = useState<State>('all'), [query, setQuery] = useState(''), [lot, setLot] = useState(''), [open, setOpen] = useState<string | null>(null), [settings, setSettings] = useState(false);
  const load = useCallback(async () => { setError(''); try { setMarket(await call('market_list')); } catch (e: any) { setError(e.message || 'Prix du marché indisponibles.'); } }, []);
  useEffect(() => { void load(); }, [load]);
  const all = useMemo<Row[]>(() => {
    const lots = new Map(catalog.lots.map((l, i) => [l.id, { label: l.label, order: i }])), subLots = new Map(catalog.subLots.map(s => [s.id, s.lotId])), units = new Map(catalog.units.map(u => [u.code, u.symbol]));
    const works = new Map(catalog.works.map(w => [w.code, { label: w.label, lot: lots.get(subLots.get(w.subLotId) ?? '') }]));
    return (market?.rows ?? []).map(r => { const work = works.get(r.code); return { row: { ...r, label: work?.label ?? r.label, lot: work?.lot?.label ?? 'Autres ouvrages', symbol: units.get(r.unitCode) ?? priceUnit(r.unitCode) }, order: work?.lot?.order ?? 999 }; })
      .sort((a, b) => a.order - b.order || a.row.label.localeCompare(b.row.label, 'fr')).map(x => x.row);
  }, [market, catalog]);
  const count = (id: State) => all.filter(r => group(r) === id).length;
  const item = all.find(r => r.code === open);
  if (!market) return <DeckCard label="Prix du marché">{error ? <><p role="alert" className="rounded-field bg-red-50 p-3 text-sm text-red-800">{error}</p><ToolButton onClick={() => void load()}>Réessayer</ToolButton></>
    : <p role="status" className="text-sm text-[#5E584F]">Chargement…</p>}</DeckCard>;
  const { quotesFrom, minArtisans } = market.settings;
  const columns: DataColumn<Row>[] = [
    { id: 'label', header: 'Ouvrage', sortValue: r => r.label, cell: r => <span className="flex items-center gap-2">{r.label}{r.trend && <TriangleAlert size={16} className="shrink-0 text-deck-amber" aria-label={r.trend === 'rise' ? 'Hausse à vérifier' : 'Baisse à vérifier'} />}</span> },
    { id: 'dao', header: 'Prix D.A.O.', align: 'right', stackLabel: 'D.A.O.', sortValue: r => r.amount, cell: r => <span className="whitespace-nowrap">{r.amount == null ? '—' : per(r, r.amount)}</span> },
    { id: 'market', header: 'Prix des devis', align: 'right', stackLabel: 'Devis', sortValue: r => r.market, cell: r => <span className="whitespace-nowrap font-bold">{r.market == null ? '—' : per(r, r.market)}</span> },
    { id: 'gap', header: 'Écart', align: 'right', sortValue: r => r.market && r.amount ? change(r.amount, r.market) : null, cell: r => <span className="font-semibold">{r.market && r.amount ? percent(change(r.amount, r.market)) : ''}</span> },
    { id: 'artisans', header: 'Artisans', align: 'right', stackLabel: 'Artisans', sortValue: r => r.artisans, cell: r => <span className="whitespace-nowrap">{r.artisans < minArtisans ? `${r.artisans} sur ${minArtisans}` : r.artisans}</span> },
    { id: 'trust', header: 'Confiance', stackLabel: 'Confiance', cell: r => <StatusBadge vivid tone={TRUST[r.trust][1]}>{TRUST[r.trust][0]}</StatusBadge> },
    { id: 'open', header: <span className="sr-only">Action</span>, align: 'right', cell: r => r.state === 'wait' ? <span className="whitespace-nowrap text-[13px] text-[#5E584F]">Pas assez de devis</span>
      : r.state === 'ok' || r.state === 'kept' ? <button type="button" aria-label={`Voir ${r.label}`} onClick={() => setOpen(r.code)} className="whitespace-nowrap text-[13px] text-[#5E584F] hover:underline">{r.state === 'kept' ? 'Prix gardé' : 'À jour'}</button>
      : <button type="button" aria-label={`Voir ${r.label}`} onClick={() => setOpen(r.code)} className="inline-flex items-center gap-1 whitespace-nowrap font-semibold text-teal">Voir <ArrowRight size={15} aria-hidden="true" /></button> },
  ];
  return <DeckCard label="Prix du marché">
    {!quotesFrom && <p className="rounded-field bg-deck-open p-3 text-sm text-ink"><strong>Aucun devis n’est encore utilisé.</strong> Annoncez d’abord la date de départ dans les Conditions et la Confidentialité, puis choisissez-la dans « Réglages ».</p>}
    <div><p role="status" aria-live="polite" className={notice ? 'mb-3 text-sm font-semibold text-teal' : 'sr-only'}>{notice}</p>
    <Chips label="État" value={state} onChange={setState} options={[['all', 'Tous', all.length], ['todo', 'À valider', count('todo')], ['wait', 'Pas assez de devis', count('wait')], ['ok', 'À jour', count('ok')]]} /></div>
    <Toolbar search={<SearchField label="Rechercher un ouvrage" value={query} onChange={setQuery} />} actions={<ToolButton onClick={() => { setNotice(''); setSettings(true); }}><Settings2 size={16} aria-hidden="true" />Réglages</ToolButton>}
      filters={<SelectField label="Lot" all="Lot : tous" value={lot} onChange={setLot} options={[...new Set(all.map(r => r.lot))].map(l => [l, l])} />} />
    <DataTable deck collapsible label="Prix du marché" groupNoun={['ouvrage', 'ouvrages']} rows={all.filter(r => (state === 'all' || group(r) === state) && (!lot || r.lot === lot))} columns={columns} rowKey={r => r.code}
      query={query} searchText={r => r.label} groupBy={r => ({ key: r.lot, label: <LotTitle title={r.lot} /> })} empty="Aucun ouvrage ne correspond." />
    {item?.market != null && <PriceProposal key={item.code} row={item} settings={market.settings} onClose={() => setOpen(null)} onStale={load} onDone={(next, text) => { setMarket(next); setOpen(null); setNotice(text); }} />}
    {settings && <MarketSettings settings={market.settings} onClose={() => setSettings(false)} onStale={load} onDone={next => { setMarket(next); setSettings(false); setNotice('Réglages enregistrés.'); }} />}
  </DeckCard>;
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="flex items-baseline justify-between gap-4 border-b border-deck-line py-2.5 text-sm"><dt className="shrink-0 text-[#5E584F]">{label}</dt><dd className="text-right font-semibold text-ink">{children}</dd></div>;
}

function PriceProposal({ row, settings, onClose, onDone, onStale }: { row: Row; settings: Settings; onClose: () => void; onDone: (next: Market, text: string) => void; onStale: () => Promise<void> }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const todo = row.state === 'todo', target = todo ? row.proposed! : row.market!, { high, low, other } = row.excluded;
  const excluded = [high && `${high} (trop haut)`, low && `${low} (trop bas)`].filter(Boolean).join(', ');
  const alerts = [row.trend === 'rise' && 'Hausse rapide depuis trois mois', row.trend === 'fall' && 'Baisse rapide depuis trois mois', row.linked && 'Comptes liés, comptés une seule fois'].filter(Boolean) as string[];
  const quantity = (milli: number) => (milli / 1000).toLocaleString('fr-FR').replace(/ /g, ' ');
  async function decide(action: 'market_accept' | 'market_keep') {
    setBusy(true); setError('');
    try { onDone(await call(action, { code: row.code, expectedRevision: row.revision, proposed: row.proposed }), action === 'market_accept' ? `Nouveau prix enregistré : ${row.label}, ${per(row, target)}.` : `Prix gardé : ${row.label}.`); }
    catch (e: any) { setError(e.message || 'Décision non enregistrée.'); setBusy(false); await onStale(); }
  }
  return <DetailPanel kicker={todo ? 'Nouveau prix proposé' : 'Prix du marché'} title={row.label} onClose={onClose}>
    <div className="flex items-center gap-2.5 whitespace-nowrap rounded-field bg-deck-open p-3 sm:gap-4 sm:p-4">
      <div><p className="text-xs text-[#5E584F]">Aujourd’hui</p><p className="text-base font-bold tabular-nums text-ink sm:text-xl">{row.amount == null ? 'Aucun prix' : per(row, row.amount)}</p></div><ArrowRight className="shrink-0 text-vif" aria-hidden="true" />
      <div><p className="text-xs text-[#5E584F]">{todo ? 'Proposé' : 'Devis'}</p><p className="text-lg font-extrabold tabular-nums text-ink sm:text-2xl">{per(row, target)}</p></div>
      {row.amount != null && <span className="ml-auto text-base font-bold text-ink sm:text-lg">{percent(change(row.amount, target))}</span>}</div>
    <dl>
      <Line label="Devis utilisés">{plural(row.artisans, 'Artisan')}, {plural(row.projects, 'chantier')}</Line>
      <Line label="Prix des devis">{row.low === row.high ? per(row, row.low!) : `${formatMillimes(row.low).replace(/\sTND$/, '')} à ${per(row, row.high!)}`}</Line>
      {todo && row.capped && <Line label="Milieu des devis">{per(row, row.market!)}, limité à {settings.maxChange} % en une fois</Line>}
      <Line label="Quantités">{row.quantityMin === row.quantityMax ? '' : `${quantity(row.quantityMin!)} à `}{quantity(row.quantityMax!)} {row.symbol}</Line>
      {excluded && <Line label={high + low > 1 ? 'Prix écartés' : 'Prix écarté'}>{excluded}</Line>}
      {other > 0 && <Line label="Non comparables">{other} (pose seule, livraison en plus ou non précisé)</Line>}
      {!!row.regions?.length && <Line label="Régions">{row.regions.join(', ')}</Line>}
      {row.byRegion?.map(s => <Line key={s.name} label={`À ${s.name}`}>{per(row, s.amount)} ({plural(s.artisans, 'Artisan')})</Line>)}
      {row.byQuality?.map(s => <Line key={s.name} label={`Gamme ${QUALITY[s.name]?.toLowerCase() ?? s.name}`}>{per(row, s.amount)} ({plural(s.artisans, 'Artisan')})</Line>)}
      <Line label="Source indépendante">{row.outside ? `${row.outside.kind === 'paper' ? 'Devis papier' : 'Tarif vérifié'} : ${per(row, row.outside.amount)}` : 'Aucune'}</Line>
      <Line label="Alertes">{alerts.length ? alerts.map(a => <span key={a} className="block">{a}</span>) : 'Aucune'}</Line>
      <Line label="Confiance"><StatusBadge vivid tone={TRUST[row.trust][1]}>{TRUST[row.trust][0]}</StatusBadge></Line>
      {row.decision && <Line label="Dernière décision">{row.decision.kind === 'accepted' ? 'Prix accepté' : 'Prix gardé'} le {day(row.decision.at)}</Line>}
    </dl>
    <p className="text-[13px] text-[#5E584F]">HT, matériaux compris.{todo && ' Le nouveau prix servira au simulateur et aux prochaines estimations. L’ancien reste dans l’historique.'}</p>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {todo && <div className="flex flex-wrap gap-2"><StaffButton className="min-h-11" disabled={busy} onClick={() => void decide('market_accept')}>Accepter ce prix</StaffButton>
      <ToolButton className="min-h-11" disabled={busy} onClick={() => void decide('market_keep')}>{row.amount == null ? 'Ne pas ajouter de prix' : `Garder ${formatMillimes(row.amount)}`}</ToolButton></div>}
  </DetailPanel>;
}

const EFFECTS = [['none', 'Aucun effet', 'Les prix des devis sont seulement affichés.'], ['propose', 'Proposer, puis valider', 'D.A.O. propose un prix, un Admin l’accepte ou le refuse.']] as const;
const NUMBERS = [['minArtisans', 'Artisans différents, au moins', 'Artisans', 3, 50], ['minProjects', 'Chantiers différents, au moins', 'chantiers', 2, 50], ['months', 'Devis des derniers', 'mois', 1, 60],
  ['minGap', 'Écart avec le prix D.A.O., au moins', '%', 1, 100], ['maxChange', 'Changement maximum en une fois', '%', 1, 50], ['vat', 'TVA retirée des prix TTC', '%', 0, 30]] as const;
const WEIGHTS = [['weightRecent', 'Devis récents'], ['weightAwarded', 'Devis retenus par un Client'], ['weightDone', 'Travaux réalisés et réglés']] as const;
const SPLITS = [['splitRegion', 'Par région'], ['splitQuality', 'Par gamme']] as const;

function MarketSettings({ settings, onClose, onDone, onStale }: { settings: Settings; onClose: () => void; onDone: (next: Market) => void; onStale: () => Promise<void> }) {
  const { id, ...initial } = settings;
  const [values, setValues] = useState(initial), [numbers, setNumbers] = useState(() => Object.fromEntries(NUMBERS.map(([key]) => [key, String(settings[key])])) as Record<(typeof NUMBERS)[number][0], string>);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const wrong = NUMBERS.find(([key, , , min, max]) => !/^\d{1,3}$/.test(numbers[key]) || Number(numbers[key]) < min || Number(numbers[key]) > max);
  const past = !!values.quotesFrom && values.quotesFrom !== settings.quotesFrom && values.quotesFrom < today();
  const heading = 'text-sm font-bold text-ink', line = 'flex items-center justify-between gap-3 border-b border-deck-line py-1.5 text-sm text-ink';
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (wrong || past) return;
    setBusy(true); setError('');
    try { onDone(await call('market_settings', { ...values, ...Object.fromEntries(NUMBERS.map(([key]) => [key, Number(numbers[key])])), expectedId: String(id) })); }
    catch (x: any) { setError(x.message || 'Réglages non enregistrés.'); setBusy(false); await onStale(); }
  }
  const flag = ([key, label]: (typeof WEIGHTS)[number] | (typeof SPLITS)[number]) => <label key={key} className={cn(line, 'min-h-11')}><span>{label}</span>
    <input type="checkbox" className="h-5 w-5 shrink-0 accent-[#f26b1d]" checked={values[key]} onChange={e => setValues({ ...values, [key]: e.target.checked })} /></label>;
  return <DetailPanel kicker="Prix du marché" title="Réglages" onClose={onClose}><form onSubmit={save} className="space-y-5">
    <label className={cn(line, 'flex-wrap')}><span className="min-w-0 flex-1 basis-48"><span className={cn(heading, 'block')}>Utiliser les devis envoyés à partir du</span><span className="block text-[13px] text-[#5E584F]">Après l’annonce dans les Conditions et la Confidentialité. Sans date, aucun devis n’est utilisé.</span></span>
      <input type="date" aria-label="Utiliser les devis envoyés à partir du" min={today()} className="h-10 rounded-field border border-deck-line bg-white px-2 font-semibold" value={values.quotesFrom ?? ''} onChange={e => setValues({ ...values, quotesFrom: e.target.value || null })} /></label>
    <fieldset className="space-y-2"><legend className={cn(heading, 'mb-2')}>Effet des devis sur les prix D.A.O.</legend>{EFFECTS.map(([key, title, text]) => <label key={key} className={cn('flex cursor-pointer items-start gap-3 rounded-field border p-3', values.effect === key ? 'border-vif bg-deck-open' : 'border-deck-line')}>
      <input type="radio" name="effect" className="mt-0.5 h-5 w-5 shrink-0 accent-[#f26b1d]" checked={values.effect === key} onChange={() => setValues({ ...values, effect: key })} /><span><span className="block text-sm font-semibold text-ink">{title}</span><span className="block text-[13px] text-[#5E584F]">{text}</span></span></label>)}</fieldset>
    <div><h3 className={heading}>{values.effect === 'none' ? 'Quand afficher un prix' : 'Quand proposer un prix'}</h3>{NUMBERS.filter(([key]) => values.effect === 'propose' || (key !== 'minGap' && key !== 'maxChange')).map(([key, label, unit, min, max]) => <label key={key} className={cn(line, 'min-h-12')}><span>{label}</span>
      <span className="flex shrink-0 items-center gap-2"><input inputMode="numeric" aria-label={label} aria-invalid={wrong?.[0] === key || undefined} title={`De ${min} à ${max}`} className={cn('h-9 w-16 rounded-field border bg-white px-2 text-right font-semibold tabular-nums', wrong?.[0] === key ? 'border-red-700' : 'border-deck-line')}
        value={numbers[key]} onChange={e => setNumbers({ ...numbers, [key]: e.target.value.trim() })} /><span className="w-14 text-[13px] text-[#5E584F]">{unit}</span></span></label>)}</div>
    <div><h3 className={heading}>Donner plus de poids aux</h3>{WEIGHTS.map(flag)}</div>
    <div><h3 className={heading}>Séparer les prix quand il y a assez d’Artisans</h3>{SPLITS.map(flag)}</div>
    <div><h3 className={heading}>Analyse des devis pour le Client</h3><label className={cn(line, 'min-h-11')}><span><span className="block">Montrer l’analyse aux Clients</span><span className="block text-[13px] text-[#5E584F]">À ouvrir quand l’architecte a validé les prix.</span></span>
      <input type="checkbox" aria-label="Montrer l’analyse aux Clients" className="h-5 w-5 shrink-0 accent-[#f26b1d]" checked={values.clientAnalysis} onChange={e => setValues({ ...values, clientAnalysis: e.target.checked })} /></label></div>
    <div className="sticky -bottom-5 -mx-5 -mb-5 space-y-2 border-t border-deck-line bg-deck-card px-5 py-3">
      {(wrong || past) && <p role="status" className="text-sm text-red-700">{past ? 'La date ne peut pas être passée : les devis déjà envoyés ne sont pas repris.' : `${wrong![1]} : de ${wrong![3]} à ${wrong![4]}.`}</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <StaffButton type="submit" className="min-h-11" disabled={busy || !!wrong || past}>Enregistrer</StaffButton></div>
  </form></DetailPanel>;
}
