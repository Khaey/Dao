'use client';

// #619 S1 — Emplacements du chantier (axe « Où » facultatif) : composant autonome.
// Un tableau de gestion (DataTable) par niveau avec fil d'Ariane, ajout de plusieurs emplacements d'un coup
// (un par ligne, collage tableur), panneau latéral pour renommer, déplacer ou retirer. Aucun niveau n'est
// imposé et la profondeur n'est pas limitée. Le branchement dans l'onglet Travaux se fait avec le fil Navigation.
// Rendu uniquement si le chantier utilise l'axe ou si le Client choisit de l'ajouter (révélé par l'usage).
import { useMemo, useState } from 'react';
import { ChevronRight, FolderTree, Plus, Pencil } from 'lucide-react';
import { Button, Badge, Card, DataTable, FilterBar, Input, SidePanel, StatCard, ToolButton, type DataColumn } from '../ui';
import { locationCommand, searchLocations, useProjectLocations, type LocationNode } from './locationsApi';

export default function ProjectLocations({ projectId }: { projectId: string }) {
  const [parentId, setParentId] = useState<string | null>(null);
  const { view, state, error, reload } = useProjectLocations(projectId, parentId);
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [names, setNames] = useState('');
  const [selected, setSelected] = useState<LocationNode | null>(null);
  const [draftName, setDraftName] = useState('');
  const [moveQuery, setMoveQuery] = useState('');
  const [moveMatches, setMoveMatches] = useState<LocationNode[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const levelLabel = (depth: number) => view?.levels.find(l => l.depth === depth)?.label ?? 'Emplacement';
  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true); setMessage('');
    try { await action(); await reload(); setMessage(done); return true; }
    catch (e: any) { setMessage(e?.message ?? 'Opération refusée.'); await reload(); return false; }
    finally { setBusy(false); }
  };

  const columns = useMemo<DataColumn<LocationNode>[]>(() => [
    { id: 'name', header: 'Nom', cell: l => <span className="font-semibold">{l.name}</span>, sortValue: l => l.name },
    { id: 'level', header: 'Niveau', cell: l => <Badge>{levelLabel(l.depth)}</Badge>, hideBelow: 'sm' },
    { id: 'children', header: 'Sous-emplacements', align: 'right', cell: l => l.childCount ?? 0, sortValue: l => l.childCount ?? 0, hideBelow: 'md' },
    { id: 'items', header: 'Ouvrages', align: 'right', cell: l => l.subtreeItemCount ?? 0, sortValue: l => l.subtreeItemCount ?? 0 },
    { id: 'open', header: '', align: 'right', cell: l => <ToolButton aria-label={`Ouvrir ${l.name}`} onClick={e => { e.stopPropagation(); setParentId(l.id); setQuery(''); }}>Ouvrir <ChevronRight size={14} aria-hidden /></ToolButton> },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [view?.levels]);

  if (state === 'forbidden') return null; // Artisan ou tiers : jamais d'accès à l'arbre (la base refuse).
  if (state === 'loading' && !view) return <Card><p className="text-sm text-black/55">Chargement des emplacements…</p></Card>;
  if (!view) return <Card><p className="text-sm text-red-700">{error || 'Emplacements indisponibles.'}</p></Card>;

  const crumbs = view.parent?.pathNames?.map((n, i) => ({ name: n, id: view.parent!.pathIds![i] })) ?? [];
  const addNames = async () => {
    const list = names.split('\n').map(n => n.trim()).filter(Boolean);
    if (!list.length) return;
    if (await run(() => locationCommand({ action: 'create', projectId, parentId, names: list.slice(0, 200) }), `${list.length} emplacement(s) ajouté(s).`)) { setNames(''); setAdding(false); }
  };
  const closePanel = () => { setSelected(null); setMoveQuery(''); setMoveMatches([]); };

  return <section aria-label="Emplacements du chantier" className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-3">
      <StatCard label="Emplacements" value={view.totals.locations} />
      <StatCard label="Ouvrages classés" value={`${view.totals.locatedItems} / ${view.totals.items}`} progress={view.totals.items ? (100 * view.totals.locatedItems) / view.totals.items : 0} />
      <StatCard label={parentId ? levelLabel(view.parent?.depth ?? 0) : 'Racine'} value={view.parent?.name ?? 'Tout le chantier'} hint="Facultatif : un chantier simple n’en a pas besoin." />
    </div>
    <nav aria-label="Fil d’Ariane des emplacements" className="flex flex-wrap items-center gap-1 text-sm">
      <button type="button" className="font-semibold text-teal hover:underline" onClick={() => setParentId(null)}><FolderTree size={14} className="mr-1 inline" aria-hidden />Chantier</button>
      {crumbs.map((c, i) => <span key={c.id} className="flex items-center gap-1"><ChevronRight size={14} aria-hidden className="text-black/35" />
        {i === crumbs.length - 1 ? <span className="font-semibold">{c.name}</span> : <button type="button" className="text-teal hover:underline" onClick={() => setParentId(c.id)}>{c.name}</button>}</span>)}
    </nav>
    <FilterBar label="Filtrer les emplacements" search={<Input aria-label="Rechercher un emplacement" placeholder="Rechercher un emplacement" value={query} onChange={e => setQuery(e.target.value)} />}
      actions={view.canEdit ? <Button type="button" onClick={() => setAdding(a => !a)}><Plus size={16} className="mr-1.5" aria-hidden />Ajouter</Button> : undefined} />
    {adding && <Card className="space-y-3">
      <label className="block text-sm font-semibold" htmlFor="loc-names">{levelLabel((view.parent?.depth ?? -1) + 1)} à ajouter (un par ligne)</label>
      <textarea id="loc-names" rows={4} value={names} onChange={e => setNames(e.target.value)} className="w-full rounded-control border border-black/10 bg-white px-3.5 py-3 text-sm outline-none focus:border-teal focus:ring-4 focus:ring-teal/10" placeholder={'Bâtiment A\nBâtiment B'} />
      <div className="flex gap-2"><Button type="button" disabled={busy || !names.trim()} onClick={addNames}>Ajouter</Button><ToolButton onClick={() => setAdding(false)}>Annuler</ToolButton></div>
    </Card>}
    {message && <p role="status" className="text-sm text-black/65">{message}</p>}
    <DataTable<LocationNode> label="Emplacements" rows={view.children} columns={columns} rowKey={l => l.id} query={query} searchText={l => l.name}
      selectedKey={selected?.id ?? null} onRowActivate={view.canEdit ? l => { setSelected(l); setDraftName(l.name); } : l => setParentId(l.id)}
      rowActionLabel={l => `${view.canEdit ? 'Modifier' : 'Ouvrir'} ${l.name}`} initialSort={undefined}
      empty={parentId ? 'Aucun sous-emplacement. Ajoutez-en si cela aide à situer les ouvrages.' : 'Aucun emplacement : l’axe « Où » est facultatif. Ajoutez un site, un bâtiment ou une zone quand vous en avez besoin.'} />
    <SidePanel open={Boolean(selected)} onClose={closePanel} label="Modifier l’emplacement" title={<h3 className="text-lg font-bold">{selected?.name}</h3>}>
      {selected && <>
        <div className="space-y-2"><label htmlFor="loc-rename" className="text-sm font-semibold">Nom</label>
          <div className="flex gap-2"><Input id="loc-rename" value={draftName} onChange={e => setDraftName(e.target.value)} />
            <Button type="button" disabled={busy || !draftName.trim() || draftName.trim() === selected.name}
              onClick={() => run(() => locationCommand({ action: 'rename', locationId: selected.id, expectedRevision: selected.revision, name: draftName.trim() }), 'Nom modifié.').then(ok => ok && closePanel())}><Pencil size={16} aria-hidden /><span className="sr-only">Renommer</span></Button></div></div>
        <div className="space-y-2"><label htmlFor="loc-move" className="text-sm font-semibold">Déplacer sous…</label>
          <Input id="loc-move" placeholder="Rechercher le nouvel emplacement parent" value={moveQuery}
            onChange={e => { const v = e.target.value; setMoveQuery(v); if (v.trim().length >= 2) searchLocations(projectId, v.trim()).then(setMoveMatches).catch(() => setMoveMatches([])); else setMoveMatches([]); }} />
          <ul className="max-h-48 divide-y divide-black/5 overflow-auto rounded-control border border-black/10">
            {moveMatches.filter(m => m.id !== selected.id && !m.pathIds?.includes(selected.id)).map(m =>
              <li key={m.id}><button type="button" disabled={busy} className="w-full px-3 py-2 text-left text-sm hover:bg-sand" onClick={() => run(() => locationCommand({ action: 'move', locationId: selected.id, expectedRevision: selected.revision, parentId: m.id }), 'Sous-arbre déplacé.').then(ok => ok && closePanel())}>{m.pathNames?.join(' › ')}</button></li>)}
          </ul>
          {selected.parentId && <ToolButton disabled={busy} onClick={() => run(() => locationCommand({ action: 'move', locationId: selected.id, expectedRevision: selected.revision, parentId: null }), 'Déplacé à la racine.').then(ok => ok && closePanel())}>Placer à la racine</ToolButton>}</div>
        <div className="space-y-2 border-t border-black/10 pt-4"><p className="text-sm text-black/60">Retirer masque l’emplacement et ses sous-emplacements ; les ouvrages et l’historique sont conservés.</p>
          <ToolButton disabled={busy} className="border-red-200 text-red-700" onClick={() => run(() => locationCommand({ action: 'retire', locationId: selected.id, expectedRevision: selected.revision }), 'Emplacement retiré.').then(ok => ok && closePanel())}>Retirer cet emplacement</ToolButton></div>
      </>}
    </SidePanel>
  </section>;
}
