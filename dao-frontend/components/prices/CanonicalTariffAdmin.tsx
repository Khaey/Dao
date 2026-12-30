'use client';

import { tunisDay } from '../../lib/tunis-day';
import { StaffButton as Button, StaffHeader } from '../backoffice/PageChrome';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { projectApi } from '../../lib/collaboration';
import { Badge, Card, DataTable, Input, SectionHeading, type DataColumn } from '../ui';

type Source = { id: string; code: string; name: string; publisher: string; dataNature: string; sourceKind: string; licenseNote: string; uri: string | null };
type Revision = { revision: number; amountMinMinor: number | null; amountMaxMinor: number | null;
  shareMinBp: number | null; shareMaxBp: number | null; currency: string | null;
  taxBasis: string | null; observedOn: string; validFrom: string; validTo: string | null; sourceLocator: string };
type Tariff = { id: string; tariffType: 'work_unit' | 'project_benchmark' | 'allowance' | 'breakdown_share';
  scopeCode: string | null; workCode: string | null; workLabel: string | null;
  projectKind: string | null; buildingUsage: string | null; variant: string | null;
  basis: string | null; inclusionRelation: string | null; parentId: string | null;
  sourceId: string; status: 'pending' | 'verified' | 'rejected' | 'retired';
  currentRevision: number; current: Revision | null; verified: Revision | null };
type PriceList = { canManage: boolean; canVerify: boolean; sources: Source[]; items: Tariff[] };
type TariffKind = 'project_benchmark' | 'allowance' | 'breakdown_share';
type Form = {
  tariffType: TariffKind; sourceId: string; projectKind: string; buildingUsage: string;
  scopeCode: string; variant: string; basis: string; surfaceDefinition: string;
  inclusionRelation: string; parentId: string; countryCode: string;
  min: string; max: string; shareMin: string; shareMax: string; taxBasis: string;
  vatBp: string; observedOn: string; validFrom: string; validTo: string;
  sourceLocator: string; conditions: string; includedScopeCodes: string;
};
const today = () => tunisDay();
const initial = (): Form => ({
  tariffType: 'project_benchmark', sourceId: '', projectKind: 'construction',
  buildingUsage: 'house', scopeCode: 'house', variant: 'standard', basis: 'm2',
  surfaceDefinition: 'habitable', inclusionRelation: 'standalone', parentId: '',
  countryCode: 'TN', min: '', max: '', shareMin: '', shareMax: '',
  taxBasis: 'TTC', vatBp: '', observedOn: today(), validFrom: today(), validTo: '',
  sourceLocator: '', conditions: '', includedScopeCodes: '',
});
const key = () => `canonical-price-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

// No binary float: exact TND -> integer millimes, and % -> integer basis points.
function precise(value: string, scale: number) {
  const clean = value.trim().replace(',', '.');
  if (!/^[0-9]+(?:\.[0-9]+)?$/.test(clean)) throw Error('Saisir un montant positif, sans notation exponentielle.');
  const [whole, fraction = ''] = clean.split('.');
  if (fraction.length > scale) throw Error(`Précision maximale : ${scale} décimales.`);
  const result = BigInt(whole) * BigInt(10) ** BigInt(scale) + BigInt(fraction.padEnd(scale, '0') || '0');
  if (result > BigInt(Number.MAX_SAFE_INTEGER)) throw Error('Montant trop élevé.');
  return Number(result);
}
const fmt = (n: number | null, divisor: number) => n == null ? '—' :
  (n / divisor).toLocaleString('fr-TN', { maximumFractionDigits: divisor === 1000 ? 3 : 2 });

export default function CanonicalTariffAdmin() {
  const [data, setData] = useState<PriceList | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<Form>(initial);
  const [editing, setEditing] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [visible, setVisible] = useState(false);
  const [filter, setFilter] = useState<'all' | 'pending' | 'verified'>('all');
  const load = useCallback(async () => {
    try { setData(await projectApi<PriceList>('/api/btp/prices')); setError(''); }
    catch (e: any) { setError(e?.message ?? 'Tarifs indisponibles.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const realSources = useMemo(() => (data?.sources ?? []).filter(s => s.dataNature === 'real'), [data]);
  const typed = useMemo(() => (data?.items ?? []).filter(i => i.tariffType !== 'work_unit'), [data]);
  const filtered = typed.filter(i => filter === 'all' || i.status === filter);
  const sourceName = (id: string) => data?.sources.find(s => s.id === id)?.name ?? 'Source inconnue';
  const set = (k: keyof Form, value: string) => setForm(f => ({ ...f, [k]: value }));

  async function post(action: string, input: Record<string, unknown>, message: string) {
    setSaving(true); setError(''); setNotice('');
    try {
      await projectApi('/api/btp/prices', { action, idempotencyKey: key(), ...input });
      await load(); setNotice(message); return true;
    } catch (e: any) { setError(e?.message || 'Écriture refusée par le registre tarifaire.'); return false; }
    finally { setSaving(false); }
  }
  async function record() {
    try {
      const typedKind = form.tariffType;
      const isShare = typedKind === 'breakdown_share';
      if (!form.sourceId || !realSources.some(s => s.id === form.sourceId))
        throw Error('Sélectionnez une source réelle et documentée.');
      if (!form.sourceLocator.trim() || form.sourceLocator.trim().length < 10)
        throw Error('Précisez la référence vérifiable de la source (au moins 10 caractères).');
      if (!form.scopeCode.match(/^[a-z][a-z0-9_]{1,39}$/) && !editing) throw Error('Code de périmètre invalide.');
      let fields: Record<string, unknown> = {
        observedOn: form.observedOn, validFrom: form.validFrom,
        ...(form.validTo ? { validTo: form.validTo } : {}),
        sourceLocator: form.sourceLocator.trim(), conditions: form.conditions.trim(),
        includedScopeCodes: form.includedScopeCodes.split(',').map(s => s.trim()).filter(Boolean),
      };
      if (!editing) {
        fields = { ...fields, sourceId: form.sourceId, tariffType: typedKind, countryCode: form.countryCode, projectKind: form.projectKind,
          buildingUsage: form.buildingUsage, scopeCode: form.scopeCode, variant: form.variant,
          basis: isShare ? 'share_bp' : typedKind === 'project_benchmark' ? 'm2' : form.basis,
          ...(typedKind === 'project_benchmark' || isShare || form.basis === 'm2' ? { surfaceDefinition: form.surfaceDefinition } : {}),
          ...(typedKind === 'allowance' || isShare ? { inclusionRelation: isShare ? 'inside_base' : form.parentId ? 'outside_base' : 'standalone' } : {}),
          ...(form.parentId && typedKind !== 'project_benchmark' ? { parentId: form.parentId } : {}) };
      } else {
        const original = typed.find(i => i.id === editing);
        if (!original) throw Error('Tarif obsolète, rechargez la liste.');
        fields = { ...fields, itemId: original.id, expectedRevision: original.currentRevision };
      }
      if (isShare) {
        const min = precise(form.shareMin, 2), max = precise(form.shareMax, 2);
        if (min > max || max > 10000) throw Error('La part doit rester entre 0 et 100 %.');
        fields.shareMinBp = min; fields.shareMaxBp = max;
      } else {
        const min = precise(form.min, 3), max = precise(form.max, 3);
        if (min > max) throw Error('Fourchette inversée.');
        fields.amountMinMinor = min; fields.amountMaxMinor = max;
        fields.currency = 'TND'; fields.taxBasis = form.taxBasis;
        if (form.vatBp) fields.vatRateBp = precise(form.vatBp, 2);
      }
      if (await post('typed_record', fields, 'Révision enregistrée. Un autre Admin doit vérifier avant publication.')) {
        setVisible(false); setEditing(null); setForm(initial());
      }
    } catch (e: any) { setError(e.message ?? 'Saisie tarifaire invalide.'); }
  }
  async function decide(action: 'verify' | 'reject' | 'retire', item: Tariff) {
    if (action !== 'verify' && reason.trim().length < 3) { setError('Motif obligatoire.'); return; }
    const ok = await post(`typed_${action}`, {
      itemId: item.id, expectedRevision: item.currentRevision,
      ...(action === 'verify' ? {} : { note: reason.trim() }),
    }, action === 'verify' ? 'Contrôle enregistré.' : 'Décision historisée.');
    if (ok) setReason('');
  }
  function edit(item: Tariff) {
    const rev = item.current;
    if (!rev) { setError('Révision non accessible.'); return; }
    setForm({ ...initial(), tariffType: item.tariffType as TariffKind,
      sourceId: item.sourceId, scopeCode: item.scopeCode ?? '',
      projectKind: item.projectKind ?? 'construction', buildingUsage: item.buildingUsage ?? 'house',
      variant: item.variant ?? 'standard', basis: item.basis ?? 'm2',
      min: rev.amountMinMinor == null ? '' : String(rev.amountMinMinor / 1000),
      max: rev.amountMaxMinor == null ? '' : String(rev.amountMaxMinor / 1000),
      shareMin: rev.shareMinBp == null ? '' : String(rev.shareMinBp / 100),
      shareMax: rev.shareMaxBp == null ? '' : String(rev.shareMaxBp / 100),
      taxBasis: rev.taxBasis ?? 'TTC', observedOn: rev.observedOn, validFrom: rev.validFrom,
      validTo: rev.validTo ?? '', sourceLocator: rev.sourceLocator,
    });
    setEditing(item.id); setVisible(true); setError('');
  }

  if (!data) return <Card><p role="status">{error || 'Chargement des tarifs…'}</p></Card>;
  if (!data.canManage) return <Card><p role="alert">Édition réservée aux personnels D.A.O. autorisés.</p></Card>;
  return <section className="space-y-6">
    <StaffHeader group="Gouvernance" title="Registre tarifaire unique" crumb="Tarifs"
      description="Prix d’ouvrages, benchmarks de chantier, suppléments et ventilations. Même historique et mêmes sources. Aucun prix non justifié n’est public." />
    <Card className="space-y-2 bg-sand">
      <p className="font-semibold">Distinguer les quatre types de tarifs</p>
      <p className="text-sm text-black/65">Un prix au m² du bâtiment n’est pas le prix unitaire d’un ouvrage. Une part incluse n’est jamais ajoutée comme nouveau coût. Les durées sont gérées séparément.</p>
      <Link href="/app/dao/simulator" className="inline-block text-sm font-semibold text-teal underline">Consulter les durées et les anciennes valeurs du simulateur</Link>
    </Card>
    {error ? <p role="alert" className="rounded-card bg-red-50 px-4 py-3 text-red-700">{error}</p> : null}
    {notice ? <p role="status" className="rounded-card bg-teal/10 px-4 py-3 text-teal">{notice}</p> : null}
    {!realSources.length ? <Card><p className="text-sm">Aucune source tarifaire réelle admissible n’est enregistrée. Les prix de test restent historiques et ne peuvent pas servir de prix marché.</p></Card> : null}
    <div className="flex flex-wrap items-center gap-2">
      {(['all','pending','verified'] as const).map(f => <button key={f} onClick={() => setFilter(f)} aria-pressed={filter === f}
        className={`min-h-10 rounded-chip border px-3.5 text-sm font-semibold ${filter === f ? 'border-vif bg-vif text-white' : 'border-deck-line bg-deck-card text-ink hover:bg-sand'}`}>
        {f === 'all' ? 'Tous' : f === 'pending' ? 'À vérifier' : 'Vérifiés'}</button>)}
      <Button className="ml-auto" disabled={saving || !realSources.length} onClick={() => {setForm(initial());setEditing(null);setVisible(v=>!v);}}>Nouveau tarif</Button>
    </div>
    {visible ? <Card className="space-y-4">
      <h2 className="text-lg font-bold">{editing ? 'Nouvelle révision' : 'Créer une donnée tarifaire sourcée'}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {!editing ? <>
          <label className="text-sm font-semibold">Type
            <select className="min-h-11 w-full rounded-control border p-2" value={form.tariffType} onChange={e => set('tariffType',e.target.value)}>
              <option value="project_benchmark">Coût global du projet / m²</option>
              <option value="allowance">Supplément / enveloppe autonome</option>
              <option value="breakdown_share">Ventilation incluse (%)</option>
            </select></label>
          <label className="text-sm font-semibold">Nature du chantier<select className="min-h-11 w-full rounded-control border p-2" value={form.projectKind} onChange={e=>set('projectKind',e.target.value)}><option value="construction">Construction</option><option value="renovation">Rénovation</option></select></label>
          <label className="text-sm font-semibold">Bâtiment<select className="min-h-11 w-full rounded-control border p-2" value={form.buildingUsage} onChange={e=>set('buildingUsage',e.target.value)}><option value="house">Maison</option><option value="apartment">Appartement</option></select></label>
          <label className="text-sm font-semibold">Variante<select className="min-h-11 w-full rounded-control border p-2" value={form.variant} onChange={e=>set('variant',e.target.value)}><option value="standard">Standard</option><option value="confort">Confort</option><option value="premium">Premium</option></select></label>
          <label className="text-sm font-semibold">Code du périmètre<Input value={form.scopeCode} onChange={e=>set('scopeCode',e.target.value)} /></label>
          {form.tariffType === 'allowance' ? <label className="text-sm font-semibold">Assiette<select className="min-h-11 w-full rounded-control border p-2" value={form.basis} onChange={e=>set('basis',e.target.value)}><option value="m2">Par m²</option><option value="project">Forfait projet</option><option value="room">Par pièce</option></select></label> : null}
          {(form.tariffType !== 'allowance' || form.basis === 'm2') ? <label className="text-sm font-semibold">Surface<select className="min-h-11 w-full rounded-control border p-2" value={form.surfaceDefinition} onChange={e=>set('surfaceDefinition',e.target.value)}><option value="habitable">Habitable</option><option value="constructed">Construite</option><option value="room_floor">Plancher de la pièce</option><option value="facade">Façade</option></select></label> : null}
          {form.tariffType !== 'project_benchmark' ? <label className="text-sm font-semibold">Benchmark parent (si applicable)
            <select className="min-h-11 w-full rounded-control border p-2" value={form.parentId} onChange={e=>set('parentId',e.target.value)}><option value="">Aucun</option>
              {typed.filter(i=>i.tariffType==='project_benchmark'&&i.status==='verified').map(i=><option key={i.id} value={i.id}>{i.scopeCode} — {i.variant}</option>)}
            </select></label> : null}
        </> : null}
        <label className="text-sm font-semibold">Source réelle<select className="min-h-11 w-full rounded-control border p-2" value={form.sourceId} onChange={e=>set('sourceId',e.target.value)} disabled={!!editing}>
          <option value="">Choisir…</option>{realSources.map(s=><option key={s.id} value={s.id}>{s.publisher} — {s.name}</option>)}</select></label>
        {form.tariffType === 'breakdown_share' ? <>
          <label className="text-sm font-semibold">Part minimale (%)<Input inputMode="decimal" value={form.shareMin} onChange={e=>set('shareMin',e.target.value)}/></label>
          <label className="text-sm font-semibold">Part maximale (%)<Input inputMode="decimal" value={form.shareMax} onChange={e=>set('shareMax',e.target.value)}/></label>
        </> : <>
          <label className="text-sm font-semibold">Minimum (TND)<Input inputMode="decimal" value={form.min} onChange={e=>set('min',e.target.value)}/></label>
          <label className="text-sm font-semibold">Maximum (TND)<Input inputMode="decimal" value={form.max} onChange={e=>set('max',e.target.value)}/></label>
          <label className="text-sm font-semibold">Montant exprimé<select className="min-h-11 w-full rounded-control border p-2" value={form.taxBasis} onChange={e=>set('taxBasis',e.target.value)}><option value="TTC">TTC</option><option value="HT">HT</option></select></label>
          <label className="text-sm font-semibold">Taux TVA (%) si vérifié<Input inputMode="decimal" value={form.vatBp} onChange={e=>set('vatBp',e.target.value)}/></label>
        </>}
        <label className="text-sm font-semibold">Date d’observation<Input type="date" value={form.observedOn} onChange={e=>set('observedOn',e.target.value)}/></label>
        <label className="text-sm font-semibold">Valable dès le<Input type="date" value={form.validFrom} onChange={e=>set('validFrom',e.target.value)}/></label>
        <label className="text-sm font-semibold">Valable jusqu’au (facultatif)<Input type="date" value={form.validTo} onChange={e=>set('validTo',e.target.value)}/></label>
        <label className="text-sm font-semibold sm:col-span-2">Référence précise et vérifiable dans la source<Input value={form.sourceLocator} onChange={e=>set('sourceLocator',e.target.value)} /></label>
        <label className="text-sm font-semibold sm:col-span-2">Périmètres inclus (codes séparés par des virgules)<Input value={form.includedScopeCodes} onChange={e=>set('includedScopeCodes',e.target.value)} /></label>
        <label className="text-sm font-semibold sm:col-span-2">Conditions particulières<Input value={form.conditions} onChange={e=>set('conditions',e.target.value)} /></label>
      </div>
      <p className="text-xs text-black/60">Une révision reste « à vérifier » et n’est jamais un prix public automatiquement. Les montants n’ont pas de valeur par défaut.</p>
      <div className="flex flex-wrap gap-2"><Button onClick={()=>void record()} disabled={saving}>Enregistrer</Button><button className="min-h-11 px-4 text-sm font-semibold" onClick={()=>{setVisible(false);setEditing(null);}}>Annuler</button></div>
    </Card> : null}
    {!filtered.length ? <Card>Aucun tarif typé pour ce filtre.</Card> : null}
    {/* #619 U2 — grille de gestion des tarifs typés : mêmes actions (Corriger, Vérifier, Rejeter, Retirer) ; le motif est saisi une fois au-dessus et s'applique à l'action choisie. */}
    {filtered.length ? <label className="block text-sm font-semibold">Motif de rejet ou retrait<Input aria-label="Motif de rejet ou retrait" value={reason} onChange={e=>setReason(e.target.value)} placeholder="Motif pour rejet ou retrait (3 caractères minimum)" className="mt-1 max-w-xl"/></label> : null}
    {filtered.length ? <DataTable deck className="bg-deck-card" label="Tarifs typés" rows={filtered} rowKey={item=>item.id} maxHeight={720}
      columns={[
        {id:'tariff',header:'Tarif',sortValue:i=>`${i.scopeCode??''} ${i.variant??''}`,cell:item=><><p className="text-xs font-semibold uppercase text-black/50">{item.tariffType.replace('_',' ')} · {item.projectKind} · {item.buildingUsage}</p><p className="break-words font-bold">{item.scopeCode} — {item.variant}</p></>},
        {id:'value',header:'Valeur',align:'right',sortValue:i=>i.current?(i.tariffType==='breakdown_share'?i.current.shareMinBp:i.current.amountMinMinor):null,cell:item=>item.current ? <><span className="whitespace-nowrap font-semibold">{item.tariffType==='breakdown_share'?`${fmt(item.current.shareMinBp,100)}–${fmt(item.current.shareMaxBp,100)} %`:`${fmt(item.current.amountMinMinor,1000)}–${fmt(item.current.amountMaxMinor,1000)} TND`}</span> <span className="text-xs font-normal text-black/55">({item.current?.taxBasis || 'part incluse'})</span></> : <span className="text-black/45">—</span>},
        {id:'source',header:'Source',hideBelow:'lg',sortValue:i=>sourceName(i.sourceId),cell:item=><><span className="block text-sm">Source : {sourceName(item.sourceId)} · Révision {item.currentRevision}</span>{item.current?.sourceLocator?<span className="block text-sm text-black/65">{item.current.sourceLocator}</span>:null}</>},
        {id:'status',header:'Statut',sortValue:i=>i.status,cell:item=><Badge vivid tone={item.status==='verified'?'success':item.status==='rejected'?'red':'waiting'}>{item.status}</Badge>},
        {id:'actions',header:'Actions',cell:item=>item.status!=='retired' ? <div className="flex flex-wrap items-center gap-2">
          <Button className="min-h-9" disabled={saving || !!visible} onClick={()=>edit(item)}>Corriger</Button>
          {item.status==='pending'&&data.canVerify ? <Button className="min-h-9" disabled={saving} onClick={()=>void decide('verify',item)}>Vérifier</Button> : null}
          {item.status==='pending'&&data.canVerify ? <button className="min-h-9 px-3 text-sm text-red-700" disabled={saving || reason.trim().length<3} onClick={()=>void decide('reject',item)}>Rejeter</button> : null}
          {data.canVerify ? <button className="min-h-9 px-3 text-sm text-red-700" disabled={saving || reason.trim().length<3} onClick={()=>void decide('retire',item)}>Retirer</button> : null}
        </div> : <span className="text-black/45">Retiré</span>},
      ] satisfies DataColumn<Tariff>[]} /> : null}
    <p className="text-xs text-black/50">La vérification par l’auteur est refusée en base. Les pièces, zones, unités et inclusions sont contrôlées avant toute projection publique.</p>
    <p className="text-sm text-black/55">Les prix unitaires d’ouvrages historiques restent distincts des benchmarks et n’ont pas été copiés. Aucun montant de test n’est promu en valeur réelle.</p>
  </section>;
}
