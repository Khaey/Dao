'use client';
import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { DELIVERY, PRICE_TAX, QUALITY, SUPPLY } from '../../../dao-backend/src/lib/quote-line';
import { hasPrice, lineTotal, type QuoteLine } from '../../lib/bid-quote';
import { formatMillimes } from '../../lib/money';
import { cn } from '../../lib/utils';
import { DataTable, type DataColumn } from '../ui';
import { ToolButton } from '../ui/layout';

export const deckField = 'min-h-10 rounded-field border border-deck-line bg-white px-2.5 text-sm font-semibold text-ink outline-none focus:border-vif focus:ring-4 focus:ring-teal/15 disabled:bg-transparent disabled:text-ink/60';
const number = cn(deckField, 'text-right tabular-nums');

/** Choix facultatif : un second clic l'annule. */
function Choice({ label, value, options, disabled, onChange }: { label: string; value?: string; options: Record<string, string>; disabled: boolean; onChange: (value?: string) => void }) {
  return <span role="group" aria-label={label} className="flex flex-wrap items-center gap-2"><span className="text-[13px] text-[#5E584F]">{label}</span>{Object.entries(options).map(([id, text]) =>
    <button key={id} type="button" disabled={disabled} aria-pressed={value === id} onClick={() => onChange(value === id ? undefined : id)}
      className={cn('min-h-9 rounded-chip border px-3 text-[13px]', value === id ? 'border-vif bg-deck-open font-semibold text-ink' : 'border-deck-line bg-transparent text-ink hover:bg-sand')}>{text}</button>)}</span>;
}

/** « Prix par ouvrage » : les ouvrages du lot sont déjà là, l'Artisan met ses quantités et ses prix. */
export default function QuoteByWork({ rows, editable, canAdd, onChange }: { rows: QuoteLine[]; editable: boolean; canAdd: boolean; onChange: (rows: QuoteLine[]) => void }) {
  const [open, setOpen] = useState('');
  const set = (id: string, patch: Partial<QuoteLine>) => onChange(rows.map(row => row.id === id ? { ...row, ...patch } : row));
  const setAll = (patch: Partial<QuoteLine>) => onChange(rows.map(row => ({ ...row, ...patch })));
  const columns: DataColumn<QuoteLine>[] = [
    { id: 'name', header: 'Ouvrage', cell: row => row.workId
      ? <span className="flex flex-wrap items-center gap-x-3"><span>{row.designation}</span>
        <button type="button" aria-label={`Préciser ${row.designation}`} aria-expanded={open === row.id} onClick={() => setOpen(open === row.id ? '' : row.id)} className="ml-auto min-h-8 text-[13px] font-semibold text-teal min-[701px]:ml-0">{open === row.id ? 'Fermer' : 'Préciser'}</button>
        {open === row.id && <span className="mt-2 flex basis-full flex-wrap gap-x-5 gap-y-2 font-normal">
          <Choice label="Gamme" options={QUALITY} disabled={!editable} value={row.quality} onChange={quality => set(row.id, { quality })} />
          <Choice label="Livraison" options={DELIVERY} disabled={!editable} value={row.delivery} onChange={delivery => set(row.id, { delivery })} /></span>}</span>
      : <span className="flex items-center gap-2"><input aria-label="Nom du poste ajouté" placeholder="Ex. nettoyage du chantier" maxLength={240} disabled={!editable} className={cn(deckField, 'w-full min-w-0 max-w-sm')} value={row.designation} onChange={e => set(row.id, { designation: e.target.value })} />
        {editable && <button type="button" aria-label={`Supprimer ${row.designation || 'le poste ajouté'}`} className="shrink-0 rounded-field p-2 text-red-700 hover:bg-red-50" onClick={() => onChange(rows.filter(item => item.id !== row.id))}><Trash2 aria-hidden="true" size={16} /></button>}</span> },
    { id: 'quantity', header: 'Quantité', align: 'right', width: '11rem', cell: row => <span className="inline-flex items-center gap-1.5"><input aria-label={`Quantité, ${row.designation || 'poste ajouté'}`} placeholder="Qté" inputMode="decimal" disabled={!editable} className={cn(number, 'w-[4.2rem] min-[701px]:w-20')} value={row.quantity} onChange={e => set(row.id, { quantity: e.target.value })} />
      {row.workId ? <span className="text-left text-[13px] text-[#5E584F] min-[701px]:w-14">{row.unit}</span>
        : <input aria-label="Unité du poste ajouté" maxLength={40} disabled={!editable} className={cn(deckField, 'w-14 px-1.5 font-normal')} value={row.unit} onChange={e => set(row.id, { unit: e.target.value })} />}</span> },
    { id: 'price', header: 'Votre prix (TND)', stackLabel: 'Votre prix (TND)', align: 'right', width: '9.5rem', cell: row => <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="text-[13px] text-[#6f675d] min-[701px]:hidden">×</span><input aria-label={`Prix, ${row.designation || 'poste ajouté'}`} placeholder="Prix" inputMode="decimal" disabled={!editable}
      className={cn(number, 'w-[4.6rem] min-[701px]:w-24', !hasPrice(row) && 'border-vif')} value={row.unitPrice} onChange={e => set(row.id, { unitPrice: e.target.value })} /></span> },
    { id: 'total', header: 'Total', align: 'right', width: '8.5rem', cell: row => <span className="whitespace-nowrap font-bold">{hasPrice(row) ? formatMillimes(lineTotal(row)) : '—'}</span> },
  ];
  return <>
    <p className="text-sm text-[#5E584F]">Les ouvrages demandés par le Client sont déjà là. Mettez vos prix, le total se calcule.</p>
    <DataTable deck label="Ouvrages du devis" rows={rows} rowKey={row => row.id} columns={columns} virtualizeAbove={1000} />
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      {editable && canAdd && <ToolButton onClick={() => onChange([...rows, { id: crypto.randomUUID(), section: 'other', designation: '', unit: 'forfait', quantity: '1', unitPrice: '', tax: rows[0]?.tax, supply: rows[0]?.supply }])}><Plus size={16} aria-hidden="true" />Ajouter un poste</ToolButton>}
      <Choice label="Mes prix sont" options={PRICE_TAX} disabled={!editable} value={rows[0]?.tax} onChange={tax => setAll({ tax })} />
      <Choice label="Matériaux" options={SUPPLY} disabled={!editable} value={rows[0]?.supply} onChange={supply => setAll({ supply })} />
    </div>
  </>;
}
