'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Filter, Megaphone, RefreshCw, Search } from 'lucide-react';
import { supabaseBrowser } from '../../../../lib/supabase-browser';
import { isDaoStaff, type AppRole } from '../../../../lib/roles';
import { redirectToLoginAfterExpiry } from '../../../../lib/session-return';
import { publicationStatusLabel, publicationVisibilityLabel } from '../../../../lib/utils';
import { Badge, Button, Card, DataTable, Input, type DataColumn } from '../../../../components/ui';
import { StaffHeader } from '../../../../components/backoffice/PageChrome';

type Publication = { id: string; safe_title: string; status: string; visibility: string; published_at: string; submission_deadline: string | null };
// #619 U1 — registre en DataTable commun : tri, navigation au clavier, colonnes secondaires masquées sur mobile.
const columns: DataColumn<Publication>[] = [
  { id: 'title', header: 'Publication', sortValue: p => p.safe_title, cell: p => <><Link href={`/app/publications/${p.id}`} onClick={e => e.stopPropagation()} className="block break-words font-semibold text-ink hover:text-teal hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-teal/40">{p.safe_title}</Link><span className="block text-xs text-black/50 md:hidden">{publicationVisibilityLabel[p.visibility] ?? p.visibility} · limite {formatDate(p.submission_deadline)}</span></> },
  { id: 'visibility', header: 'Visibilité', hideBelow: 'md', sortValue: p => publicationVisibilityLabel[p.visibility] ?? p.visibility, cell: p => <span className="text-black/65">{publicationVisibilityLabel[p.visibility] ?? p.visibility}</span> },
  { id: 'published', header: 'Publiée le', hideBelow: 'lg', sortValue: p => p.published_at, cell: p => <span className="whitespace-nowrap tabular-nums text-black/65">{formatDate(p.published_at)}</span> },
  { id: 'deadline', header: 'Limite des offres', hideBelow: 'md', sortValue: p => p.submission_deadline, cell: p => <span className="whitespace-nowrap tabular-nums text-black/65">{formatDate(p.submission_deadline)}</span> },
  { id: 'status', header: 'Statut', sortValue: p => publicationStatusLabel[p.status] ?? p.status, cell: p => <Badge vivid tone={p.status === 'published' ? 'success' : 'neutral'}>{publicationStatusLabel[p.status] ?? p.status}</Badge> },
];
function formatDate(value?: string | null) { return value ? new Intl.DateTimeFormat('fr-TN', { dateStyle: 'medium' }).format(new Date(value)) : '—'; }

export default function DaoPublications() {
  const router = useRouter();
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [rows, setRows] = useState<Publication[] | null>(null);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    const result = await supabaseBrowser().from('publications').select('id,safe_title,status,visibility,published_at,submission_deadline').order('published_at', { ascending: false });
    if (result.error) setError('Impossible de charger le registre des publications.');
    else setRows((result.data ?? []) as Publication[]);
  }, []);

  useEffect(() => { void (async () => {
    const supabase = supabaseBrowser();
    const { data: userResult } = await supabase.auth.getUser();
    // No valid session = expired session, not « Accès réservé »: reconnect and come back here.
    if (!userResult.user) { redirectToLoginAfterExpiry(); return; }
    const roleResult = await supabase.from('user_roles').select('role').eq('user_id', userResult.user.id);
    const roles = (roleResult.data ?? []).map(row => row.role as AppRole);
    if (!isDaoStaff(roles)) { setAllowed(false); return; }
    setAllowed(true);
    await load();
  })(); }, [load]);

  const filtered = useMemo(() => { const normalized = query.trim().toLocaleLowerCase('fr'); return (rows ?? []).filter(row => (!status || row.status === status) && (!normalized || [row.safe_title, row.status, publicationVisibilityLabel[row.visibility]].join(' ').toLocaleLowerCase('fr').includes(normalized))); }, [query, rows, status]);
  const active = Boolean(query.trim() || status);
  const reset = () => { setQuery(''); setStatus(''); };
  if (allowed === null) return <p role="status">Chargement du registre…</p>;
  if (!allowed) return <Card><h1 className="text-xl font-bold">Accès réservé</h1><p className="mt-2 text-sm text-black/60">Le registre Gestionnaire est réservé aux rôles D.A.O autorisés.</p></Card>;
  return <section className="space-y-5">
    <StaffHeader group="Dossiers" title="Publications D.A.O" crumb="Publications" description="Ouvrez une publication pour consulter les offres et gérer ses lots selon vos droits." />
    <Card className="p-3" role="search"><div className="flex flex-col gap-3 md:flex-row"><div className="relative flex-1"><Search size={17} className="absolute left-3 top-3.5 text-black/35" /><Input aria-label="Rechercher une publication" className="pl-10" placeholder="Rechercher par titre, visibilité ou statut…" value={query} onChange={event => setQuery(event.target.value)} /></div><div className="relative md:w-56"><Filter size={16} className="absolute left-3 top-3.5 text-black/35" /><select aria-label="Filtrer les publications" className="w-full rounded-xl border border-black/10 bg-white px-9 py-3 text-sm" value={status} onChange={event => setStatus(event.target.value)}><option value="">Tous les statuts</option>{['published', 'suspended', 'closed', 'superseded'].map(value => <option key={value} value={value}>{publicationStatusLabel[value] ?? value}</option>)}</select></div></div></Card>
    <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 text-sm text-black/55" aria-live="polite">
      <span>{rows === null ? (error ? '' : 'Chargement…') : `${filtered.length} publication${filtered.length > 1 ? 's' : ''}${active ? ' correspondant aux filtres' : ''}`}</span>
      {active && <button type="button" onClick={reset} className="min-h-11 font-semibold text-teal hover:underline">Réinitialiser les filtres</button>}
    </div>
    {error ? <Card className="space-y-3"><p role="alert" className="text-sm font-semibold text-red-700">{error}</p><Button type="button" className="gap-2 bg-white text-ink ring-1 ring-black/10 hover:bg-sand" onClick={() => void load()}><RefreshCw aria-hidden="true" size={16} />Réessayer</Button></Card>
      : rows === null ? <div aria-busy="true" className="space-y-2">{[0, 1, 2].map(key => <div key={key} className="h-16 animate-pulse rounded-2xl bg-black/5" />)}</div>
      : filtered.length === 0 ? <Card className="flex items-start gap-3 border-dashed"><Megaphone aria-hidden="true" size={20} className="mt-0.5 shrink-0 text-black/35" /><div><p className="text-sm font-semibold text-ink">{active ? 'Aucune publication ne correspond à ces critères.' : 'Aucune publication pour le moment.'}</p>{active && <button type="button" onClick={reset} className="mt-1 min-h-11 text-sm font-semibold text-teal hover:underline">Réinitialiser les filtres</button>}</div></Card>
      : <DataTable deck className="bg-deck-card" label="Publications" rows={filtered} rowKey={publication => publication.id} columns={columns} initialSort={{ columnId: 'published', direction: 'desc' }}
        onRowActivate={publication => router.push(`/app/publications/${publication.id}`)} rowActionLabel={publication => `Ouvrir ${publication.safe_title}`} />}
  </section>;
}
