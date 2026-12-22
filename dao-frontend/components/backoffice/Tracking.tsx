'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Activity, ArrowRight, RefreshCw, Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Badge, Button, Card, DataTable, Input, type DataColumn } from '../ui';
import { displayProjectStatus, statusLabel } from '../../lib/utils';
import { readAllBackoffice } from '../../lib/backoffice';
import { StaffHeader } from './PageChrome';

// Published or closed chantiers assigned to the current reviewer. Native tracking
// deliberately does not treat the global Admin role as a project assignment.
const tracked = (status: string) => status === 'open' || status === 'closed';

export default function Tracking() {
  const router = useRouter();
  const [rows, setRows] = useState<any[] | null>(null);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true; setLoading(true); setError('');
    void readAllBackoffice('projects', { mine: 'true' })
      .then(all => { if (active) setRows(all.filter((p: any) => p.can_manage && tracked(p.status))); })
      .catch(e => { if (active) { setError((e as Error).message || 'Chantiers indisponibles.'); setRows(null); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [attempt]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (rows ?? []).filter((p: any) => !q || `${p.version?.title ?? ''} ${p.client_name ?? ''}`.toLowerCase().includes(q));
  }, [rows, query]);

  // #619 U1 — liste de gestion en tableau ; le titre reste un lien vers le suivi natif et ses réserves.
  const href = (p: any) => `/app/native-execution/${p.id}?from=dao`;
  const columns: DataColumn<any>[] = [
    { id: 'title', header: 'Chantier', sortValue: p => p.version?.title, cell: p => <><Link href={href(p)} onClick={e => e.stopPropagation()} className="block break-words font-semibold text-ink hover:text-teal focus:outline-none focus-visible:ring-2 focus-visible:ring-teal/40">{p.version?.title}</Link><span className="block truncate text-xs text-black/55 sm:hidden">{p.client_name || 'Client non affecté'}</span></> },
    { id: 'client', header: 'Client', hideBelow: 'sm', sortValue: p => p.client_name || '', cell: p => p.client_name || 'Non affecté' },
    { id: 'state', header: 'État', sortValue: p => p.status, cell: p => <Badge vivid tone={p.status === 'open' ? 'teal' : 'neutral'}>{statusLabel[displayProjectStatus(p.status)] || p.status}</Badge> },
    { id: 'open', header: <span className="sr-only">Action</span>, hideBelow: 'md', align: 'right', cell: () => <span className="inline-flex items-center gap-1 text-sm font-semibold text-teal">Suivi et réserves<ArrowRight aria-hidden="true" size={15} /></span> },
  ];
  return <section className="space-y-5">
    <StaffHeader group="Dossiers" title="Suivi terrain" description="Avancement, contrôles techniques et réserves des chantiers publiés dont vous suivez le dossier. Les décisions restent au Client et à l’Artisan." />

    <Card className="p-4" role="search">
      <label className="relative block"><span className="sr-only">Rechercher un chantier suivi</span><Search aria-hidden="true" size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-black/35" />
        <Input className="pl-10" aria-label="Rechercher un chantier suivi" placeholder="Titre ou client" value={query} onChange={e => setQuery(e.target.value)} /></label>
    </Card>

    <p className="min-h-6 text-sm text-black/55" aria-live="polite">{loading ? 'Chargement…' : error ? '' : `${visible.length} chantier${visible.length > 1 ? 's' : ''} suivi${visible.length > 1 ? 's' : ''}`}</p>

    {error && <Card className="space-y-3"><p role="alert" className="text-sm font-semibold text-red-700">{error}</p><Button type="button" className="gap-2 bg-white text-ink ring-1 ring-black/10 hover:bg-sand" onClick={() => setAttempt(n => n + 1)}><RefreshCw aria-hidden="true" size={16} />Réessayer</Button></Card>}
    {loading && !rows ? <div aria-busy="true" className="h-48 animate-pulse rounded-panel bg-black/5" />
      : !error && visible.length === 0 ? <Card className="flex items-start gap-3 border-dashed"><Activity aria-hidden="true" size={20} className="mt-0.5 shrink-0 text-black/35" /><div><p className="text-sm font-semibold text-ink">{query ? 'Aucun chantier suivi ne correspond à cette recherche.' : 'Aucun chantier publié ne vous est attribué.'}</p><p className="mt-1 text-sm text-black/55">Un chantier apparaît ici une fois publié, si vous avez pris en charge sa revue.</p></div></Card>
      : !error && <DataTable deck className="bg-deck-card" label="Chantiers suivis" rows={visible} rowKey={(p: any) => p.id} columns={columns} initialSort={{ columnId: 'title', direction: 'asc' }}
        onRowActivate={(p: any) => router.push(href(p))} rowActionLabel={(p: any) => `Ouvrir le suivi de ${p.version?.title ?? 'ce chantier'}`} />}
  </section>;
}
