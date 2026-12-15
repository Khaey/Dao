'use client';

// #619 E5 — « Appliquer un modèle de local » : un sous-lot qui contient déjà des ouvrages (ex. « Salle de bain 1 »)
// sert de modèle ; on le reproduit sous de nouveaux noms de pièces. Construit uniquement sur les commandes existantes :
// sous-lots (E7, `replace_client_request_sub_lots_v1`) puis `duplicate` (E2). Aucune quantité, métré ni prix copié :
// les dimensions se renseignent ensuite, pièce par pièce. Refus serveur après publication ou attribution.
import { useMemo, useState } from 'react';
import { Copy, X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { fieldClass, primaryAction } from '../../app/app/projects/_components/ProjectUi';
import { parseRoomNames } from '../../../dao-backend/src/work-import/room-model';
import { subLotsApi } from './SubLotsQuickEdit';
import { workItemKey, workItemsApi, type WorkItem } from './workItemsApi';

type Page = { total: number; items: WorkItem[]; nextCursor: string | null };

export default function RoomModel({ projectId, lot, onApplied, onClose }: {
  projectId: string;
  lot: { requestId: string; title: string; subLots: Array<{ id: string; title: string; itemCount: number }> };
  onApplied: (message: string) => Promise<void> | void; onClose: () => void;
}) {
  const models = lot.subLots.filter(s => s.itemCount > 0);
  const [modelId, setModelId] = useState(models[0]?.id ?? '');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const parsed = useMemo(() => parseRoomNames(text, lot.subLots.map(s => s.title)), [text, lot.subLots]);
  const model = models.find(m => m.id === modelId);
  const total = parsed.names.length * (model?.itemCount ?? 0);

  async function apply() {
    if (!model || parsed.names.length === 0 || parsed.errors.length > 0) return;
    setBusy(true); setError('');
    let created = 0;
    try {
      // 1. Ouvrages du modèle (page serveur : 200 au plus, largement assez pour une pièce).
      const q = new URLSearchParams({ project_id: projectId, view: 'page', request_id: lot.requestId, sub_lot_id: model.id, limit: '200' });
      const page = await workItemsApi<Page>(`/api/projects/work-items?${q}`);
      const ids = page.items.map(i => i.id);
      if (ids.length === 0) throw new Error('Le modèle ne contient plus d’ouvrage.');
      // 2. Nouveaux sous-lots, ajoutés à la suite des existants (liste complète + version attendue du lot).
      const snap = await subLotsApi('GET', lot.requestId);
      const next = await subLotsApi('PUT', lot.requestId, { requestId: lot.requestId, expectedRequestVersionId: snap.requestVersionId,
        items: [...snap.items.map(i => ({ id: i.id, title: i.title, scope: i.scope, budgetMillimes: i.budgetMillimes })), ...parsed.names.map(n => ({ id: null, title: n, scope: n, budgetMillimes: null }))] });
      created = parsed.names.length;
      // 3. Copie des ouvrages (sans métré) dans chaque nouveau sous-lot, une commande rejouable par pièce.
      let copied = 0;
      for (const name of parsed.names) {
        const target = next.items.find(i => i.title === name);
        if (!target) throw new Error(`Sous-lot « ${name} » introuvable après création.`);
        const r = await workItemsApi<{ counts: { created: number } }>('/api/projects/work-items', { idempotencyKey: workItemKey('duplicate'), action: 'duplicate', requestId: lot.requestId, subLotId: target.id, items: ids.map(itemId => ({ itemId })) });
        copied += r.counts.created;
      }
      await onApplied(`${created} pièce(s) créée(s) d’après « ${model.title} » : ${copied} ouvrage(s) copié(s), sans quantité ni prix.`);
      onClose();
    } catch (e: any) {
      setError(`${e?.message ?? 'Opération refusée.'}${created ? ` ${created} sous-lot(s) déjà créé(s) restent dans le lot.` : ''}`);
      await onApplied('');
    } finally { setBusy(false); }
  }

  return <section aria-label={`Modèle de local du lot ${lot.title}`} className="rounded-panel border border-black/10 bg-white p-4" data-testid="room-model">
    <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold text-ink">Appliquer un modèle de local · « {lot.title} »</p>
      <button type="button" className="inline-flex h-11 w-11 items-center justify-center rounded-control border border-black/10" onClick={onClose} aria-label="Fermer le modèle de local"><X size={15} aria-hidden="true" /></button></div>
    {models.length === 0
      ? <p className="mt-2 text-xs text-ink/65">Aucun sous-lot du lot ne contient d’ouvrage : créez d’abord une pièce type (ex. « Salle de bain 1 ») avec ses ouvrages, elle servira de modèle.</p>
      : <>
        <label className="mt-2 block text-xs font-semibold text-ink/70">Modèle (sous-lot existant)
          <select className={cn(fieldClass, 'mt-1 w-full min-w-0')} value={modelId} onChange={e => setModelId(e.target.value)} aria-label="Modèle de local">
            {models.map(m => <option key={m.id} value={m.id}>{m.title} ({m.itemCount} ouvrage(s))</option>)}</select></label>
        <label className="mt-2 block text-xs font-semibold text-ink/70">Nouvelles pièces (une par ligne)
          <textarea className={cn(fieldClass, 'mt-1 min-h-24 w-full')} value={text} onChange={e => setText(e.target.value)} placeholder={'Salle de bain 2\nSalle de bain 3'} aria-label="Nouvelles pièces" /></label>
        {parsed.errors.map(m => <p key={m} role="alert" className="mt-1 text-xs text-red-800">{m}</p>)}
        {error && <p role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        <p className="mt-2 text-xs text-ink/65" data-testid="room-model-preview">{parsed.names.length ? `${parsed.names.length} pièce(s) × ${model?.itemCount ?? 0} ouvrage(s) = ${total} ouvrage(s) copié(s), sans quantité ni prix.` : 'Saisissez au moins un nom de pièce.'}</p>
        <div className="mt-3"><button type="button" className={primaryAction} disabled={busy || !model || parsed.names.length === 0 || parsed.errors.length > 0} onClick={() => void apply()}><Copy size={15} aria-hidden="true" />Appliquer le modèle</button></div>
      </>}
  </section>;
}
