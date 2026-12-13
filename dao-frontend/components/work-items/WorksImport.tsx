'use client';

// #619 E4 — Import d'ouvrages par collage tableur ou fichier CSV : aperçu ligne par ligne, tout refusé tant qu'une
// ligne est invalide (unité ou sous-lot inconnu), puis envoi en une seule commande groupée `add_many` (origine « import »).
import { useMemo, useState } from 'react';
import { FileUp, X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { fieldClass, primaryAction } from '../../app/app/projects/_components/ProjectUi';
import { importItems, parseWorkImport } from '../../../dao-backend/src/work-import/parse';
import { StatusBadge, ToolButton } from '../ui/layout';

export type ImportTarget = { requestId: string; title: string; subLots: Array<{ id: string; title: string }> };

export default function WorksImport({ lot, busy, onImport, onClose }: {
  lot: ImportTarget; busy: boolean; onClose: () => void;
  onImport: (items: Record<string, unknown>[], source: { kind: 'paste' | 'csv'; name?: string }) => Promise<boolean>;
}) {
  const [text, setText] = useState('');
  const [source, setSource] = useState<{ kind: 'paste' | 'csv'; name?: string }>({ kind: 'paste' });
  const preview = useMemo(() => parseWorkImport(text, lot.subLots), [text, lot.subLots]);
  const items = importItems(preview);
  async function pick(file: File | undefined) {
    if (!file) return;
    if (file.size > 1_000_000) { setText(''); return; }
    setText(await file.text()); setSource({ kind: 'csv', name: file.name.slice(0, 120) });
  }
  return <div className="rounded-panel border border-black/10 bg-white p-4" data-testid="works-import">
    <div className="flex items-center justify-between gap-2">
      <p className="text-sm font-semibold text-ink">Importer des ouvrages dans « {lot.title} »</p>
      <button type="button" className="inline-flex h-10 w-10 items-center justify-center rounded-control border border-black/10 hover:bg-sand" onClick={onClose} aria-label="Fermer l’import"><X size={15} aria-hidden="true" /></button>
    </div>
    <p className="mt-1 text-xs text-ink/65">Collez des lignes depuis un tableur, ou choisissez un fichier CSV. Colonnes : <strong>Ouvrage</strong>, puis <strong>Unité</strong> et <strong>Sous-lot</strong> (facultatives). Aucune quantité ni prix : les dimensions se saisissent ensuite dans les métrés.</p>
    <label className="mt-3 block text-xs font-semibold text-ink/70">Lignes à importer
      <textarea className={cn(fieldClass, 'mt-1 min-h-32 font-mono text-xs')} value={text} onChange={e => { setText(e.target.value); setSource({ kind: 'paste' }); }} placeholder={'Ouvrage\tUnité\tSous-lot\nEnduit mural\tm²\t\nPorte intérieure\tu'} aria-label="Lignes à importer" />
    </label>
    <label className="mt-2 inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-control border border-black/10 bg-white px-3 text-sm font-semibold text-ink hover:bg-sand">
      <FileUp size={15} aria-hidden="true" />Choisir un fichier CSV<input type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" className="sr-only" onChange={e => void pick(e.target.files?.[0])} /></label>
    {preview.errors.map(e => <p key={e} role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{e}</p>)}
    {preview.rows.length > 0 && <>
      <p className="mt-3 text-sm text-ink/80" aria-live="polite"><strong>{preview.valid}</strong> ligne(s) valide(s){preview.invalid > 0 && <>, <strong className="text-red-700">{preview.invalid} à corriger</strong> : rien ne sera enregistré tant qu’il reste une erreur</>}.</p>
      <div className="mt-2 max-h-72 overflow-auto rounded-lg border border-black/10">
        <table className="w-full text-left text-xs"><thead className="sticky top-0 bg-sand"><tr><th className="px-2 py-1.5">Ligne</th><th className="px-2 py-1.5">Ouvrage</th><th className="px-2 py-1.5">Unité</th><th className="px-2 py-1.5">Sous-lot</th><th className="px-2 py-1.5">État</th></tr></thead>
          <tbody>{preview.rows.slice(0, 200).map(r => <tr key={r.line} className={cn('border-t border-black/5', r.errors.length && 'bg-red-50/60')}>
            <td className="px-2 py-1.5 tabular-nums">{r.line}</td><td className="px-2 py-1.5">{r.label || '—'}</td><td className="px-2 py-1.5">{r.unitCode ?? '—'}</td>
            <td className="px-2 py-1.5">{lot.subLots.find(s => s.id === r.subLotId)?.title ?? '—'}</td>
            <td className="px-2 py-1.5">{r.errors.length ? <StatusBadge tone="problem">{r.errors[0]}</StatusBadge> : <StatusBadge tone="success">Prête</StatusBadge>}</td></tr>)}</tbody></table>
      </div>
      {preview.rows.length > 200 && <p className="mt-1 text-xs text-ink/60">Aperçu des 200 premières lignes ; les {preview.rows.length - 200} suivantes sont vérifiées de la même façon.</p>}
    </>}
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" className={primaryAction} disabled={busy || !items} onClick={() => void onImport(items!, source).then(ok => { if (ok) { setText(''); onClose(); } })}>
        Importer {items ? `${items.length} ouvrage(s)` : ''}</button>
      <ToolButton onClick={onClose}>Annuler</ToolButton>
    </div>
  </div>;
}
