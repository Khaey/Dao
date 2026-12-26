'use client';
import { useRef, useState } from 'react';
import { CircleAlert, Coins, Download, FileUp, PencilLine, Plus } from 'lucide-react';
import { cn } from '../../lib/utils';
import { formatMillimes } from '../../lib/money';
import { fetchAdminCatalog, importWorks, type AdminCatalog } from '../../lib/referential';
import { readXlsx, writeXlsx } from '../../../dao-backend/src/spreadsheet/xlsx';
import { previewReferentialImport, referentialSheets, type ReferentialChange, type ReferentialPreview } from '../../../dao-backend/src/work-import/referential';
import { DataTable, type DataColumn } from '../ui';
import { StatusBadge, ToolButton } from '../ui/layout';
import { StaffButton } from '../backoffice/PageChrome';
import { DeckCard } from './DeckTools';
import type { Prices } from './WorkPrices';

// #836 — Excel : exporter les ouvrages et leurs prix, les modifier, les réimporter avec un aperçu avant d'enregistrer.
type Pending = { file: string; preview: ReferentialPreview; draft: string | null; draftCode: string | null };

export function useWorksExcel({ catalog, store, onDone, onDraft }: { catalog: AdminCatalog; store: Prices; onDone: () => Promise<void>; onDraft: (versionId: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Pending | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(''), [done, setDone] = useState<{ text: string; draft: { id: string; code: string } | null } | null>(null);

  function exportFile() {
    const url = URL.createObjectURL(new Blob([writeXlsx(referentialSheets(catalog, store.prices!)) as unknown as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const link = document.createElement('a');
    link.href = url; link.download = `ouvrages-et-prix-dao-${new Date().toLocaleDateString('sv-SE')}.xlsx`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function choose(file: File | undefined) {
    if (!file) return;
    setBusy(true); setError(''); setDone(null); setPending(null);
    try {
      if (file.size > 3_000_000) throw new Error('Fichier trop volumineux : 3 Mo au maximum.');
      // Les ajouts vont dans le brouillon s'il existe : c'est donc à lui que le fichier est comparé.
      const draft = catalog.versions.find(v => v.status === 'draft') ?? null, published = catalog.versions.find(v => v.status === 'published') ?? null, target = draft ?? published;
      const [rows, base] = await Promise.all([file.arrayBuffer().then(b => readXlsx(b)), target?.id === catalog.version?.id ? catalog : fetchAdminCatalog(target?.id ?? null)]);
      setPending({ file: file.name.slice(0, 120), preview: previewReferentialImport(rows, base, store.prices!), draft: draft?.id ?? null, draftCode: draft?.code ?? null });
    } catch (e: any) { setError(e.message || 'Fichier illisible.'); }
    finally { setBusy(false); if (input.current) input.current.value = ''; }
  }
  async function save() {
    if (!pending?.preview.payload) return;
    setBusy(true); setError('');
    try {
      const r = await importWorks({ draftVersionId: pending.draft, ...pending.preview.payload }, `Import Excel : ${pending.file}`);
      const parts = [r.prices && `${r.prices} prix enregistré(s)`, r.added && `${r.added} ouvrage(s) ajouté(s)`, r.renamed && `${r.renamed} ouvrage(s) renommé(s)`].filter(Boolean);
      setPending(null); setDone({ text: `${parts.join(' ; ')}.`, draft: r.draft });
      await Promise.all([store.load(), onDone()]);
    } catch (e: any) { setError(e.code === '40001' ? 'Un prix ou le référentiel a changé entre-temps. Rechargez la page, puis choisissez de nouveau le fichier.' : e.message || 'Import refusé.'); }
    finally { setBusy(false); }
  }
  const locked = !store.prices || busy;
  const actions = <>
    <ToolButton onClick={exportFile} disabled={locked} aria-label="Exporter en Excel" title="Exporter en Excel"><Download size={16} aria-hidden="true" /><span className="hidden min-[701px]:inline">Exporter</span></ToolButton>
    <ToolButton onClick={() => input.current?.click()} disabled={locked} aria-label="Importer un fichier Excel" title="Importer un fichier Excel"><FileUp size={16} aria-hidden="true" /><span className="hidden min-[701px]:inline">Importer</span></ToolButton>
    <input ref={input} type="file" accept=".xlsx" aria-label="Fichier Excel à importer" className="hidden" onChange={e => void choose(e.target.files?.[0])} /></>;
  const messages = <>
    {error && <p role="alert" className="mb-3 rounded-field bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    <div role="status" aria-live="polite" className={done ? 'mb-3 rounded-field bg-teal/10 p-3 text-sm text-teal' : 'sr-only'}>{done && <>{done.text}{done.draft && <> Les ouvrages ajoutés ou renommés sont dans le brouillon {done.draft.code} : ils seront visibles une fois cette version publiée. <button type="button" className="font-semibold underline" onClick={() => onDraft(done.draft!.id)}>Ouvrir le brouillon</button></>}</>}</div></>;
  return { actions, messages, preview: pending && <ImportPreview pending={pending} busy={busy} onSave={() => void save()} onClose={() => setPending(null)} /> };
}

const typeOf = (l: ReferentialChange) => l.errors.length ? 'error' : l.kind === 'new' ? 'new' : l.after && (!l.before || l.before.amount !== l.after.amount || l.before.min !== l.after.min || l.before.max !== l.after.max) ? 'price' : l.rename ? 'rename' : 'text';
const TYPES = { error: ['À corriger dans le fichier', 'À corriger', 'problem', CircleAlert, '#B42318'], price: ['Prix modifiés', 'Prix modifié', 'action', Coins, '#F26B1D'], new: ['Ouvrages ajoutés', 'Nouveau', 'success', Plus, '#2E9E6B'], rename: ['Ouvrages renommés', 'Renommé', 'waiting', PencilLine, '#D97706'], text: ['Précisions modifiées', 'Précision', 'neutral', PencilLine, '#5E584F'] } as const;
const ORDER = Object.keys(TYPES) as Array<keyof typeof TYPES>;
const columns: DataColumn<ReferentialChange>[] = [
  { id: 'label', header: 'Ouvrage', cell: l => <span className="block min-w-0">{l.label}<span className="block text-xs font-normal text-[#5E584F]">Ligne {l.line}{l.rename && ` · ancien nom : ${l.rename}`}</span>{l.errors.map(e => <span key={e} className="block text-[13px] font-normal text-red-700">{e}</span>)}</span> },
  { id: 'before', header: 'Prix actuel', stackLabel: 'Actuel', align: 'right', cell: l => <span className="whitespace-nowrap text-[#5E584F]">{l.before ? formatMillimes(l.before.amount) : '—'}</span> },
  { id: 'after', header: 'Nouveau prix', stackLabel: 'Nouveau', align: 'right', cell: l => <strong className="whitespace-nowrap">{l.after ? formatMillimes(l.after.amount) : '—'}</strong> },
  { id: 'gap', header: 'Écart', align: 'right', cell: l => l.percent ? <span className={cn('whitespace-nowrap', Math.abs(l.percent) >= 50 && 'font-bold text-red-700')}>{l.percent > 0 ? '+' : ''}{l.percent} %</span> : '—' },
  { id: 'range', header: 'Fourchette', hideBelow: 'md', align: 'right', cell: l => <span className="whitespace-nowrap">{l.after ? `${formatMillimes(l.after.min)} à ${formatMillimes(l.after.max)}` : '—'}</span> },
  { id: 'type', header: 'Changement', cell: l => <StatusBadge vivid tone={TYPES[typeOf(l)][2]}>{TYPES[typeOf(l)][1]}</StatusBadge> },
];

/** L'aperçu remplace le tableau des ouvrages, dans la même présentation, jusqu'à l'enregistrement ou l'annulation. */
function ImportPreview({ pending, busy, onSave, onClose }: { pending: Pending; busy: boolean; onSave: () => void; onClose: () => void }) {
  const { preview } = pending, changes = preview.lines.filter(l => l.errors.length || l.kind !== 'same'), same = preview.lines.length - changes.length;
  // Les lignes à corriger d'abord : ce sont elles qui bloquent l'import.
  const rows = [...changes].sort((a, b) => ORDER.indexOf(typeOf(a)) - ORDER.indexOf(typeOf(b)) || a.line - b.line);
  const toDraft = !!preview.payload?.works.some(w => 'code' in w || w.label), big = changes.filter(l => !l.errors.length && l.percent != null && Math.abs(l.percent) >= 50).length;
  return <DeckCard label="Aperçu de l’import">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0"><h2 className="break-words text-lg font-bold text-ink">Aperçu : {pending.file}</h2>
        <p className="text-sm text-[#5E584F]">{changes.length ? <><strong className="text-ink">{changes.length - preview.invalid}</strong> changement(s)</> : 'Aucun changement'}{preview.invalid > 0 && <>, <strong className="text-red-700">{preview.invalid} ligne(s) à corriger</strong></>}{same > 0 && <> · {same} ligne(s) identique(s)</>} · rien n’est encore enregistré</p></div>
      <div className="flex flex-wrap gap-2"><ToolButton onClick={onClose}>{preview.payload ? 'Annuler' : 'Fermer'}</ToolButton>
        {preview.payload && <StaffButton type="button" disabled={busy} onClick={onSave}>{busy ? 'Enregistrement…' : 'Enregistrer ces changements'}</StaffButton>}</div></div>
    {preview.errors.map(e => <p key={e} role="alert" className="rounded-field bg-red-50 p-3 text-sm text-red-800">{e}</p>)}
    {preview.invalid > 0 && <p className="text-sm">Corrigez ces lignes dans Excel, enregistrez le fichier, puis importez-le de nouveau.</p>}
    {big > 0 && <p className="text-sm font-semibold text-red-700">Attention : {big > 1 ? `${big} prix changent` : 'un prix change'} d’au moins 50 %.</p>}
    {rows.length > 0 && <DataTable deck collapsible label="Changements du fichier" rows={rows} columns={columns} rowKey={l => String(l.line)} groupNoun={['ligne', 'lignes']}
      groupBy={l => { const type = typeOf(l), [title, , , Icon, color] = TYPES[type]; return { key: type, label: <><Icon size={18} aria-hidden="true" className="flex-none" style={{ color }} />{title}</> }; }} />}
    {toDraft && <p className="text-xs text-[#5E584F]">Les prix changent tout de suite. Les ouvrages ajoutés ou renommés vont dans {pending.draftCode ? `le brouillon ${pending.draftCode}` : 'un nouveau brouillon'}, à publier ensuite.</p>}
  </DeckCard>;
}
