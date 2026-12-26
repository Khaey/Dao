'use client';

import { StaffButton as Button, StaffHeader } from '../backoffice/PageChrome';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { projectApi } from '../../lib/collaboration';
import { Badge, Card, DataTable, Input, SectionHeading, type DataColumn } from '../ui';

type Event = { type: string; revision: number; note: string | null; at: string; actor: string | null };
type Rate = {
  id: string; code: string; measure: 'cost' | 'duration'; projectKind: 'construction' | 'renovation' | 'building' | 'other'; scope: string; variant: string; basis: 'm2' | 'unit' | 'share_bp' | 'project';
  label: string; lotCodes: string[]; workCodes: string[]; position: number; revision: number; min: number; max: number; sourceCode: string; sourceLocator: string; note: string;
  status: 'pending' | 'verified' | 'rejected' | 'retired'; verifiedAt: string | null; events: Event[];
};
type Source = { id: string; code: string; title: string; publisher: string; kind: string; uri: string | null; publishedOn: string | null; accessedOn: string; note: string };
type Data = { rates: Rate[]; sources: Source[] };

const STATUS = { pending: ['À vérifier', 'waiting'], verified: ['Vérifiée', 'success'], rejected: ['Rejetée', 'red'], retired: ['Retirée', 'neutral'] } as const;
const KIND = { construction: 'Construction', renovation: 'Rénovation', building: 'Bâtiment', other: 'Autre construction' };
const DEMO_SOURCE = 'valeur-factice-dao';
/** Les coûts historiques (maison, rénovation) restent dans le registre canonique ; bâtiment et autre construction s'administrent ici. */
const editable = (r: { measure: string; projectKind: string }) => r.measure === 'duration' || r.projectKind === 'building' || r.projectKind === 'other';
const nf = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 3 }).replace(/[  ]/g, ' ');
const unitOf = (r: Pick<Rate, 'measure' | 'basis'>) => r.measure === 'duration' ? (r.basis === 'unit' ? 'jours par pièce' : 'jours') : r.basis === 'share_bp' ? '%' : r.basis === 'm2' ? 'TND/m²' : 'TND forfait';
const toDisplay = (r: Pick<Rate, 'measure' | 'basis'>, v: number) => r.measure === 'duration' ? v : r.basis === 'share_bp' ? v / 100 : v / 1000;
const fromDisplay = (measure: string, basis: string, v: number) => Math.round(measure === 'duration' ? v : basis === 'share_bp' ? v * 100 : v * 1000);
const valueText = (r: Rate) => `${nf(toDisplay(r, r.min))}${r.max !== r.min ? ` à ${nf(toDisplay(r, r.max))}` : ''} ${unitOf(r)}`;
const key = () => `sim-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export default function SimulatorRatesAdmin() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState<'pending' | 'verified' | 'all'>('pending');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Rate | 'new' | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    try { setData(await projectApi<Data>('/api/dao/simulator')); setError(''); }
    catch (e: any) { setError(e.message || 'Barème indisponible.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const call = async (action: string, input: Record<string, unknown>, success: string) => {
    setBusy(true); setNotice(''); setError('');
    try { await projectApi('/api/dao/simulator', { action, input }); setNotice(success); await load(); return true; }
    catch (e: any) { setError(e.message || 'Action refusée.'); return false; }
    finally { setBusy(false); }
  };
  const sources = useMemo(() => new Map((data?.sources ?? []).map(s => [s.code, s])), [data]);
  const rates = (data?.rates ?? []).filter(r => filter === 'all' ? true : r.status === filter);
  const pendingBySource = useMemo(() => {
    const map = new Map<string, Rate[]>();
    for (const r of data?.rates ?? []) if (editable(r) && r.status === 'pending') map.set(r.sourceCode, [...(map.get(r.sourceCode) ?? []), r]);
    return map;
  }, [data]);

  async function verifySource(code: string) {
    const list = pendingBySource.get(code) ?? [];
    setBusy(true); setNotice(''); setError('');
    let done = 0;
    try {
      for (const r of list) { await projectApi('/api/dao/simulator', { action: 'verify', input: { rateId: r.id, expectedRevision: r.revision, note: 'Vérifiée par lot de source dans l’Admin' } }); done++; }
      setNotice(`${done} valeur${done > 1 ? 's' : ''} vérifiée${done > 1 ? 's' : ''} : elles sont désormais utilisées par le simulateur public.`);
    } catch (e: any) { setError(`${done} valeur(s) vérifiée(s), puis : ${e.message}`); }
    finally { setBusy(false); await load(); }
  }

  if (error && !data) return <Card><p role="alert" className="text-sm text-red-700">{error}</p></Card>;
  if (!data) return <p role="status">Chargement du barème…</p>;
  const counts = { pending: data.rates.filter(r => r.status === 'pending').length, verified: data.rates.filter(r => r.status === 'verified').length };

  return <div className="space-y-6">
    <StaffHeader group="Gouvernance" title="Barème du simulateur public" crumb="Barème simulateur"
      description="Durées actives et anciens barèmes de coût conservés en lecture seule. Les coûts historiques ne sont plus éligibles au simulateur ; les prix estimés se changent dans le Référentiel, onglet Ouvrages." />
    <div className="flex flex-wrap items-center gap-2">
      {([['pending', `À vérifier (${counts.pending})`], ['verified', `Vérifiées (${counts.verified})`], ['all', `Toutes (${data.rates.length})`]] as const).map(([k, l]) =>
        <button key={k} onClick={() => setFilter(k)} aria-pressed={filter === k} className={`min-h-10 rounded-chip border px-3.5 text-sm font-semibold ${filter === k ? 'border-vif bg-vif text-white' : 'border-deck-line bg-deck-card text-ink hover:bg-sand'}`}>{l}</button>)}
      <Link href="/app/dao/prices" className="min-h-11 rounded-control bg-teal/10 px-4 py-3 text-sm font-semibold text-teal">Registre tarifaire unique</Link>
      <Button className="ml-auto" onClick={() => setEditing('new')} disabled={busy}>Ajouter une durée</Button>
    </div>
    {notice ? <p role="status" className="rounded-card border border-teal/30 bg-teal/5 px-4 py-3 text-sm font-semibold text-teal">{notice}</p> : null}
    {error ? <p role="alert" className="rounded-card border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
    {editing ? <RateForm rate={editing === 'new' ? null : editing} sources={data.sources} busy={busy} onCancel={() => setEditing(null)}
      onSubmit={async input => { if (await call('record', input, 'Valeur enregistrée, à vérifier avant publication.')) setEditing(null); }} /> : null}

    {filter === 'pending' && pendingBySource.size ? <Card className="space-y-3">
      <h2 className="text-lg font-bold">Vérifier par source</h2>
      <p className="text-sm text-black/60">Ouvrez la source, comparez les extraits ci-dessous, puis vérifiez. Vous pouvez aussi vérifier ou rejeter chaque valeur une à une.</p>
      {[...pendingBySource].map(([code, list]) => { const s = sources.get(code); return <div key={code} className="flex flex-wrap items-center gap-3 rounded-card bg-sand p-3">
        <span className="min-w-0 flex-1"><b>{s?.publisher ?? code}</b> — {s?.title}{s?.uri ? <> · <a className="font-semibold text-teal underline" href={s.uri} target="_blank" rel="noopener noreferrer">Ouvrir la source</a></> : null}<small className="block text-black/55">{list.length} valeur{list.length > 1 ? 's' : ''} à vérifier</small></span>
        <Button onClick={() => void verifySource(code)} disabled={busy}>Vérifier les {list.length} valeurs</Button></div>; })}
    </Card> : null}

    {rejecting ? <Card className="space-y-2"><p className="text-sm font-semibold">Rejeter : {data.rates.find(x => x.id === rejecting)?.label}</p><div className="flex flex-wrap items-center gap-2"><Input aria-label="Motif du rejet" placeholder="Motif du rejet (obligatoire)" value={reason} onChange={e => setReason(e.target.value)} className="flex-1" />
      <Button disabled={busy || reason.trim().length < 3} onClick={async () => { const target = data.rates.find(x => x.id === rejecting); if (target && await call('reject', { rateId: target.id, expectedRevision: target.revision, note: reason.trim() }, 'Valeur rejetée : elle n’est pas utilisée.')) { setRejecting(null); setReason(''); } }}>Rejeter</Button>
      <button className="min-h-11 rounded-control px-3 text-sm font-semibold text-black/60" onClick={() => setRejecting(null)}>Annuler</button></div></Card> : null}
    {/* #619 U2 — barème en tableau de gestion : mêmes actions (vérifier, rejeter, corriger, retirer), mêmes règles de lecture seule des coûts historiques. */}
    <DataTable deck className="bg-deck-card" label="Barème du simulateur" rows={rates} rowKey={r => r.id} empty="Aucune valeur dans cette vue." maxHeight={720}
      columns={[
        { id: 'label', header: 'Valeur', sortValue: r => r.label, cell: r => <><p className="text-xs font-semibold uppercase tracking-wide text-black/50">{KIND[r.projectKind]} · {r.measure === 'cost' ? 'Coût' : 'Durée'} · {r.scope}{r.variant !== 'all' ? ` · ${r.variant}` : ''}</p><p className="mt-0.5 break-words font-bold">{r.label}{r.sourceCode === DEMO_SOURCE ? <span className="ml-2 rounded-pill bg-amber-100 px-2 py-0.5 align-middle text-xs font-bold text-amber-900">{r.measure === 'cost' ? 'Prix estimé' : 'Valeur factice : à remplacer'}</span> : null}</p><p className="mt-0.5 text-xs text-black/55 lg:hidden">{r.sourceLocator}</p>
          {r.events.length ? <details className="mt-1 text-xs text-black/55"><summary className="cursor-pointer font-semibold">Historique ({r.events.length})</summary><ul className="mt-1 space-y-1">{r.events.map((e, i) => <li key={i}>{new Date(e.at).toLocaleString('fr-FR')} — {e.type} (rév. {e.revision}){e.actor ? ` par ${e.actor}` : ''}{e.note ? ` : ${e.note}` : ''}</li>)}</ul></details> : null}</> },
        { id: 'value', header: 'Plage', align: 'right', sortValue: r => r.min, cell: r => r.measure === 'cost' && r.sourceCode === DEMO_SOURCE ? <Link href="/app/dao/referential?tab=ouvrages" className="text-sm font-semibold text-teal underline">Calculée avec la liste de prix</Link> : <span className="whitespace-nowrap font-semibold text-teal">{valueText(r)}</span> },
        { id: 'source', header: 'Source', hideBelow: 'lg', sortValue: r => r.sourceCode, cell: r => { const s = sources.get(r.sourceCode); return <><blockquote className="border-l-4 border-teal/40 pl-2 text-xs text-black/75">{r.sourceLocator}</blockquote><span className="mt-1 block text-xs text-black/55">{s ? <>{s.publisher} — {s.uri ? <a className="underline" href={s.uri} target="_blank" rel="noopener noreferrer">{s.title}</a> : s.title}</> : r.sourceCode} · rév. {r.revision}{r.lotCodes.length ? ` · lots : ${r.lotCodes.join(', ')}` : ''}{r.workCodes.length ? ` · ouvrages : ${r.workCodes.join(', ')}` : ''}</span></>; } },
        { id: 'status', header: 'Statut', sortValue: r => r.status, cell: r => <Badge vivid tone={STATUS[r.status][1] as any}>{r.measure === 'cost' && !editable(r) ? 'Historique, non publié' : STATUS[r.status][0]}</Badge> },
        { id: 'actions', header: 'Actions', cell: r => <div className="flex flex-wrap gap-2">
          {editable(r) && r.status === 'pending' ? <Button className="min-h-9" disabled={busy} onClick={() => void call('verify', { rateId: r.id, expectedRevision: r.revision }, 'Durée vérifiée : utilisée par le simulateur public.')}>Vérifier</Button> : null}
          {editable(r) && r.status === 'pending' ? <button disabled={busy} onClick={() => { setRejecting(r.id); setReason(''); }} className="min-h-9 rounded-control px-3 text-sm font-semibold text-red-700 ring-1 ring-red-200">Rejeter</button> : null}
          {editable(r) && r.status !== 'retired' ? <button disabled={busy} onClick={() => setEditing(r)} className="min-h-9 rounded-control px-3 text-sm font-semibold ring-1 ring-black/15">Corriger</button> : null}
          {editable(r) && r.status !== 'retired' ? <button disabled={busy} onClick={() => void call('retire', { rateId: r.id, expectedRevision: r.revision, note: 'Retirée dans l’Admin' }, 'Durée retirée du simulateur.')} className="min-h-9 rounded-control px-3 text-sm font-semibold text-black/60 ring-1 ring-black/15">Retirer</button> : null}
        </div> },
      ] satisfies DataColumn<Rate>[]} />
  </div>;
}

function RateForm({ rate, sources, busy, onCancel, onSubmit }: { rate: Rate | null; sources: Source[]; busy: boolean; onCancel: () => void; onSubmit: (input: Record<string, unknown>) => void }) {
  const [f, setF] = useState({
    measure: rate?.measure ?? 'duration', projectKind: rate?.projectKind ?? 'construction', scope: rate?.scope ?? 'r1', variant: rate?.variant ?? 'all', basis: rate?.basis ?? 'project',
    label: rate?.label ?? '', lotCodes: rate?.lotCodes.join(', ') ?? '', workCodes: rate?.workCodes.join(', ') ?? '', position: String(rate?.position ?? 10),
    min: rate ? String(toDisplay(rate, rate.min)) : '', max: rate ? String(toDisplay(rate, rate.max)) : '',
    sourceId: sources.find(s => s.code === rate?.sourceCode)?.id ?? sources.find(s => s.kind === 'dao_rule')?.id ?? '', locator: '', note: '',
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF(v => ({ ...v, [k]: e.target.value }));
  const list = (v: string) => v.split(',').map(x => x.trim()).filter(Boolean);
  const min = Number(f.min.replace(',', '.')), max = Number(f.max.replace(',', '.'));
  const ok = f.label.trim().length >= 2 && Number.isFinite(min) && Number.isFinite(max) && f.min !== '' && f.max !== '' && max >= min && f.sourceId && f.locator.trim().length >= 2;
  const select = 'min-h-11 w-full rounded-control border border-black/15 bg-white px-3';
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ok) return;
    const values = { min: fromDisplay(f.measure, f.basis, min), max: fromDisplay(f.measure, f.basis, max), sourceId: f.sourceId, sourceLocator: f.locator.trim(), ...(f.note.trim() ? { note: f.note.trim() } : {}) };
    if (rate) return onSubmit({ rateId: rate.id, expectedRevision: rate.revision, ...values });
    const code = `${f.measure}.${f.projectKind}.${f.scope}.${f.variant}.${f.label}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9_.-]+/g, '_').slice(0, 90) + '.' + key().slice(-4);
    onSubmit({ code, measure: f.measure, projectKind: f.projectKind, scope: f.scope.trim(), variant: f.variant.trim() || 'all', basis: f.basis, label: f.label.trim(),
      lotCodes: list(f.lotCodes), workCodes: list(f.workCodes), position: Number(f.position) || 0, ...values });
  }
  return <Card><form onSubmit={submit} className="space-y-4">
    <h2 className="text-lg font-bold">{rate ? `Corriger : ${rate.label}` : 'Ajouter une valeur'}</h2>
    <p className="text-sm text-black/60">{rate ? 'La correction crée une nouvelle révision, à vérifier avant d’être utilisée.' : 'Pour une durée : construction → périmètre single_storey, r1, r1_flat ou house ; rénovation → kitchen, bathroom, living, bedrooms, whole, facade. Variante « parallel » : la phase démarre avec la précédente. Bâtiment : usages housing, commercial, office, mixed, basement. Autre construction : extension, pool, hangar, fence_mesh, fence_wall, fence_stone. Une valeur factice se remplace par une correction sourcée, à vérifier ensuite.'}</p>
    {!rate ? <div className="grid gap-3 sm:grid-cols-3">
      <label className="text-sm font-semibold">Mesure<select className={select} value={f.measure} onChange={set('measure')}><option value="duration">Durée</option></select></label>
      <label className="text-sm font-semibold">Projet<select className={select} value={f.projectKind} onChange={set('projectKind')}><option value="construction">Construction</option><option value="renovation">Rénovation</option><option value="building">Bâtiment</option><option value="other">Autre construction</option></select></label>
      <label className="text-sm font-semibold">Base<select className={select} value={f.basis} onChange={set('basis')}>{(f.measure === 'duration' ? [['project', 'Par phase (jours)'], ['unit', 'Par pièce (jours)']] : [['m2', 'Par m²'], ['unit', 'Forfait'], ['share_bp', 'Part du coût (%)']]).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <label className="text-sm font-semibold">Périmètre<Input value={f.scope} onChange={set('scope')} /></label>
      <label className="text-sm font-semibold">Variante<Input value={f.variant} onChange={set('variant')} /></label>
      <label className="text-sm font-semibold">Ordre<Input inputMode="numeric" value={f.position} onChange={set('position')} /></label>
      <label className="text-sm font-semibold sm:col-span-3">Libellé (phase ou poste)<Input value={f.label} onChange={set('label')} /></label>
      <label className="text-sm font-semibold sm:col-span-3">Lots concernés (codes, séparés par des virgules)<Input value={f.lotCodes} onChange={set('lotCodes')} placeholder="btp_lot_earth_structure" /></label>
      <label className="text-sm font-semibold sm:col-span-3">Ouvrages concernés (facultatif)<Input value={f.workCodes} onChange={set('workCodes')} /></label>
    </div> : null}
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm font-semibold">Minimum ({unitOf({ measure: f.measure as any, basis: f.basis as any })})<Input inputMode="decimal" value={f.min} onChange={set('min')} /></label>
      <label className="text-sm font-semibold">Maximum ({unitOf({ measure: f.measure as any, basis: f.basis as any })})<Input inputMode="decimal" value={f.max} onChange={set('max')} /></label>
    </div>
    <label className="block text-sm font-semibold">Source<select className={select} value={f.sourceId} onChange={set('sourceId')}><option value="">Choisir…</option>{sources.map(s => <option key={s.id} value={s.id}>{s.publisher} — {s.title}</option>)}</select></label>
    <label className="block text-sm font-semibold">Extrait ou référence exacte dans la source<Input value={f.locator} onChange={set('locator')} placeholder="Citation, tableau ou page" /></label>
    <label className="block text-sm font-semibold">Note (facultatif)<Input value={f.note} onChange={set('note')} /></label>
    <div className="flex gap-2"><Button disabled={busy || !ok}>Enregistrer (à vérifier)</Button><button type="button" onClick={onCancel} className="min-h-11 rounded-control px-4 text-sm font-semibold text-black/60">Annuler</button></div>
  </form></Card>;
}
