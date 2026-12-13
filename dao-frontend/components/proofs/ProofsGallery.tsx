'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FileText, ImageIcon } from 'lucide-react';
import { Card } from '../ui';
import { StatusBadge, ToolButton } from '../ui/layout';
import DocumentPreview from '../documents/DocumentPreview';
import { fetchProofs, PROOF_KIND_LABELS, PROOF_LABELS, PROOF_TONES, type ProofItem, type ProofLevel, type ProofsPage } from './proofsApi';

const LEVELS: ProofLevel[] = ['declared', 'photographed', 'observed', 'accepted'];
const fieldClass = 'min-h-10 rounded-control border border-black/10 bg-white px-3 text-sm text-ink focus:outline-none focus:ring-4 focus:ring-teal/15';
const date = (value: string) => new Date(value).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });

/** Galerie en rectangles des preuves du chantier (#619 C4/S3). « Accepté » n'est ni une réception juridique ni un paiement. */
export default function ProofsGallery({ projectId }: { projectId: string }) {
  const [items, setItems] = useState<ProofItem[]>([]);
  const [summary, setSummary] = useState<ProofsPage['summary']>(null);
  const [lots, setLots] = useState<Map<string, string>>(new Map());
  const [lotId, setLotId] = useState('');
  const [level, setLevel] = useState('');
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<ProofItem | null>(null);

  const load = useCallback(async (append: boolean, before: ProofItem | null) => {
    setLoading(true); setError('');
    try {
      const page = await fetchProofs(projectId, { lotId, level, before });
      setItems(current => append ? [...current, ...page.items] : page.items);
      if (!append) setSummary(page.summary);
      setMore(page.items.length === 24);
      setLots(current => { const next = new Map(current); page.items.forEach(item => next.set(item.award_item_id, item.lot_title)); return next; });
    } catch (exception: any) { setError(exception?.message ?? 'Preuves indisponibles.'); }
    finally { setLoading(false); }
  }, [projectId, lotId, level]);
  useEffect(() => { void load(false, null); }, [load]);

  const lotOptions = useMemo(() => [...lots.entries()], [lots]);
  return <section aria-labelledby="proofs-title" className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h2 id="proofs-title" className="text-lg font-bold text-ink">Preuves du chantier</h2>
        <p className="mt-1 text-sm text-ink/65">Justificatifs du carnet, des contrôles et des réserves. Le niveau ne vaut ni réception juridique ni paiement.</p></div>
      <div className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor="proof-lot">Lot</label>
        <select id="proof-lot" className={fieldClass} value={lotId} onChange={event => setLotId(event.target.value)}>
          <option value="">Tous les lots</option>{lotOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <label className="sr-only" htmlFor="proof-level">Niveau de preuve</label>
        <select id="proof-level" className={fieldClass} value={level} onChange={event => setLevel(event.target.value)}>
          <option value="">Tous les niveaux</option>{LEVELS.slice(1).map(value => <option key={value} value={value}>{PROOF_LABELS[value]}</option>)}
        </select>
      </div>
    </div>
    {summary && <ul className="flex flex-wrap gap-2" aria-label="Synthèse par niveau">
      {LEVELS.map(value => <li key={value}><StatusBadge tone={PROOF_TONES[value]}>{PROOF_LABELS[value]} : {summary[value] ?? 0}</StatusBadge></li>)}
      {summary.contested > 0 && <li><StatusBadge tone="problem">Contestés : {summary.contested}</StatusBadge></li>}
    </ul>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {!loading && !error && items.length === 0 && <Card className="p-6 text-sm text-ink/65">Aucune preuve pour ces filtres. Les justificatifs apparaissent quand ils sont joints au carnet, à un contrôle ou à une réserve.</Card>}
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {items.map(item => <li key={item.id}>
        <button type="button" onClick={() => setPreview(item)} className="flex h-full w-full flex-col overflow-hidden rounded-panel border border-black/10 bg-white text-left transition hover:border-teal/40 focus:outline-none focus:ring-4 focus:ring-teal/15">
          <span className="flex aspect-[4/3] items-center justify-center bg-sand text-ink/40" aria-hidden="true">{item.mime_type.startsWith('image/') ? <ImageIcon size={32} /> : <FileText size={32} />}</span>
          <span className="flex flex-1 flex-col gap-2 p-3">
            <span className="break-words text-sm font-semibold text-ink">{item.name}</span>
            <span className="text-xs text-ink/60">{item.lot_title} · {PROOF_KIND_LABELS[item.kind]} · {date(item.created_at)}</span>
            <span className="mt-auto flex flex-wrap gap-1.5"><StatusBadge tone={PROOF_TONES[item.level]}>{PROOF_LABELS[item.level]}</StatusBadge>{item.contested && <StatusBadge tone="problem">Contesté</StatusBadge>}</span>
          </span>
        </button>
      </li>)}
    </ul>
    {more && <ToolButton disabled={loading} onClick={() => void load(true, items[items.length - 1] ?? null)}>{loading ? 'Chargement…' : 'Voir plus'}</ToolButton>}
    {preview && <DocumentPreview document={{ id: preview.document_id, originalName: preview.name, mimeType: preview.mime_type }} onClose={() => setPreview(null)} />}
  </section>;
}
