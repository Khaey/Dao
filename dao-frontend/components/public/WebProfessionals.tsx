'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { MapPin } from 'lucide-react';
import { Card, DataTable, Input, StatusBadge } from '../ui';
import { lotIcon } from '../ui/lot-icon';
import ProjectHero from '../project-tabs/ProjectHero';
import { Stars } from '../reviews/ReviewStars';
import { plural, professionalTypeNames } from '../professional-display';
import { formatRating } from '../../lib/reviews';
import { webPhoto, type WebCard } from '../../lib/web-professional-types';
import PublicShell from './PublicShell';

const select = 'min-h-11 max-w-full rounded-field border border-deck-line bg-transparent px-3 text-sm text-ink';
const other = 'Autres métiers';
const plain = (text: string) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const tradesOf = (row: WebCard) => row.trades.length ? row.trades : [other];

function Thumb({ row }: { row: WebCard }) {
  const [Icon, color] = lotIcon(tradesOf(row)[0]);
  const [broken, setBroken] = useState(false);
  return row.photo_id && !broken
    ? <img src={webPhoto(row.photo_id, true)} alt="" loading="lazy" onError={() => setBroken(true)} className="h-10 w-10 flex-none rounded-field object-cover" />
    : <span aria-hidden="true" className="flex h-10 w-10 flex-none items-center justify-center rounded-field bg-deck-closed"><Icon size={19} style={{ color }} /></span>;
}
function Trade({ name }: { name: string }) { const [Icon, color] = lotIcon(name); return <><Icon aria-hidden="true" size={19} style={{ color }} />{name}</>; }

export default function WebProfessionals({ initial }: { initial?: WebCard[] }) {
  const router = useRouter();
  const [rows, setRows] = useState<WebCard[] | null>(initial ?? null), [error, setError] = useState(false);
  const [query, setQuery] = useState(''), [trade, setTrade] = useState(''), [zone, setZone] = useState(''), [stars, setStars] = useState('');
  useEffect(() => {
    if (initial) return;
    let live = true;
    fetch('/api/public/professionals', { cache: 'no-store' }).then(async r => { if (!r.ok) throw new Error(); return (await r.json()).data; })
      .then(data => { if (live) setRows(data); }).catch(() => { if (live) setError(true); });
    return () => { live = false; };
  }, [initial]);
  const all = rows ?? [];
  const trades = useMemo(() => {
    const count = new Map<string, number>();
    for (const row of rows ?? []) for (const name of tradesOf(row)) count.set(name, (count.get(name) ?? 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr'));
  }, [rows]);
  const zones = useMemo(() => [...new Set((rows ?? []).flatMap(r => r.areas))].sort((a, b) => a.localeCompare(b, 'fr')), [rows]);
  // Un professionnel apparaît une seule fois : sous le métier choisi, sinon sous son premier métier.
  const group = (row: WebCard) => trade || tradesOf(row)[0];
  const words = plain(query).split(/\s+/).filter(Boolean);
  const shown = all.filter(r => (!trade || tradesOf(r).includes(trade)) && (!zone || r.areas.includes(zone)) && (!stars || (r.reviews > 0 && Number(r.rating) >= Number(stars)))
    && words.every(w => plain([r.name, r.city, ...r.trades, ...r.areas].join(' ')).includes(w)))
    .sort((a, b) => group(a).localeCompare(group(b), 'fr'));
  const chip = (label: string, count: number, value: string) => <button key={value} type="button" aria-pressed={trade === value} onClick={() => setTrade(value)}
    className={`min-h-9 shrink-0 rounded-chip border px-3 py-1.5 text-[12.5px] font-semibold ${trade === value ? 'border-vif bg-vif text-white' : 'border-deck-line'}`}>{label} <span className={trade === value ? '' : 'text-black/50'}>{count}</span></button>;

  return <PublicShell>
    <ProjectHero slim as="h1" photo="/simulateur/chantier.webp" title="Trouver un professionnel">Des professionnels vérifiés par D.A.O., qui ont accepté d’être visibles ici.</ProjectHero>
    {error ? <Card><p role="alert" className="text-sm">Les fiches sont momentanément indisponibles. Réessayez dans un instant.</p></Card>
      : !rows ? <Card><p role="status" className="text-sm text-black/55">Chargement des professionnels…</p></Card>
      : !all.length ? <Card className="space-y-3 py-10 text-center"><h2 className="text-lg font-bold">Les premières fiches arrivent</h2>
        <p className="mx-auto max-w-md text-sm text-black/60">Chaque professionnel choisit lui-même d’être visible ici, après la vérification de D.A.O.</p>
        <p className="flex flex-wrap justify-center gap-2"><Link href="/simulateur" className="inline-flex min-h-11 items-center rounded-field bg-vif px-4 text-sm font-bold text-white hover:bg-teal">Estimer mon chantier</Link><Link href="/auth/register" className="inline-flex min-h-11 items-center rounded-field border border-deck-line px-4 text-sm font-semibold">Je suis professionnel</Link></p></Card>
      : <Card className="space-y-3 !p-3 sm:!p-4">
        <div role="group" aria-label="Métiers" className="flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{chip('Tous', all.length, '')}{trades.map(([name, count]) => chip(name, count, name))}</div>
        <div className="flex flex-wrap gap-2"><div className="min-w-0 flex-[1_1_240px]"><Input type="search" aria-label="Rechercher" placeholder="Rechercher un nom, un métier ou une ville" value={query} onChange={e => setQuery(e.target.value)} /></div>
          <select aria-label="Zone" className={select} value={zone} onChange={e => setZone(e.target.value)}><option value="">Zone : toutes</option>{zones.map(z => <option key={z} value={z}>{z}</option>)}</select>
          <select aria-label="Avis" className={select} value={stars} onChange={e => setStars(e.target.value)}><option value="">Avis : tous</option><option value="4">4 ★ et plus</option><option value="3">3 ★ et plus</option></select></div>
        {shown.length ? <DataTable<WebCard> deck label="Professionnels" rows={shown} rowKey={r => r.id} groupBy={r => ({ key: group(r), label: <Trade name={group(r)} /> })} groupNoun={['professionnel', 'professionnels']}
          onRowActivate={r => router.push(`/professionnels/${r.id}`)} rowActionLabel={r => `Voir la fiche de ${r.name}`} columns={[
            { id: 'name', header: 'Professionnel', sortValue: r => r.name, cell: r => <span className="flex items-center gap-3"><Thumb row={r} /><span className="min-w-0"><b className="block text-[15px]">{r.name}</b><span className="block text-xs font-normal text-[#5E584F]">{[professionalTypeNames[r.type ?? ''] ?? 'Professionnel', r.trades.slice(0, 3).join(', ')].filter(Boolean).join(' · ')}</span></span></span> },
            { id: 'zones', header: 'Zones', cell: r => <span className="inline-flex items-center gap-1.5"><MapPin aria-hidden="true" size={15} className="shrink-0 text-vif" />{r.areas.length ? r.areas.slice(0, 2).join(', ') + (r.areas.length > 2 ? ` +${r.areas.length - 2}` : '') : r.city || 'À discuter'}</span> },
            { id: 'rating', header: 'Avis clients', sortValue: r => Number(r.rating ?? 0), cell: r => r.reviews ? <span className="inline-flex items-center gap-1.5"><Stars value={Number(r.rating)} size={13} /><b>{formatRating(r.rating)}</b><span className="text-black/55">({r.reviews} avis)</span></span> : <span className="text-black/55">Pas encore d’avis</span> },
            { id: 'years', header: 'Expérience', hideBelow: 'md', sortValue: r => r.years ?? 0, cell: r => r.years == null ? '—' : `${r.years} ${plural(r.years, 'an')}` },
            { id: 'works', header: 'Réalisations', hideBelow: 'md', align: 'right', sortValue: r => r.works, cell: r => <b>{r.works}</b> },
            { id: 'state', header: 'Statut', cell: () => <StatusBadge vivid tone="success">Vérifié</StatusBadge> },
            { id: 'open', header: '', align: 'right', cell: r => <Link href={`/professionnels/${r.id}`} onClick={e => e.stopPropagation()} aria-label={`Voir la fiche de ${r.name}`} className="whitespace-nowrap font-bold text-teal">Voir la fiche →</Link> },
          ]} /> : <p className="py-8 text-center text-sm text-black/60">Aucun professionnel ne correspond à cette recherche.</p>}
        <p className="text-sm text-[#5E584F]"><b className="text-ink">{shown.length}</b> {plural(shown.length, 'professionnel')} · <b className="text-ink">{trades.length}</b> {plural(trades.length, 'métier')}</p>
      </Card>}
  </PublicShell>;
}
