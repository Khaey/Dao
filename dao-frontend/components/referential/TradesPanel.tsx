'use client';
import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { DataTable, Input, type DataColumn } from '../ui';
import { StatusBadge, ToolButton } from '../ui/layout';
import { StaffButton as Button } from '../backoffice/PageChrome';
import { adminReviewTradeProposal, adminSaveTrade, adminSetTradeActive, fetchTradeProposals, type TradeProposal } from '../../lib/settings';
import { normalize, type BtpLot, type BtpTrade } from '../../lib/referential';
import { Chips, DeckCard, DetailPanel, openMark, SearchField, Toolbar } from './DeckTools';

// Gestion des métiers (#547) : mêmes RPC, mêmes données (public.trades, audit setting_events).
type Props = { trades: BtpTrade[]; lots: BtpLot[]; versionCode: string; onLot: (id: string) => void; onChanged: (m: string) => Promise<void>; onError: (m: string) => void };
type Shown = 'active' | 'inactive' | 'proposals';
const contextLabel = (p: TradeProposal) => p.context === 'profile' ? 'Profil professionnel' : 'Lot de chantier';
const danger = 'bg-white text-red-700 ring-1 ring-red-200 hover:bg-red-50';
const field = 'block text-sm font-semibold';

export default function TradesPanel({ trades, lots, versionCode, onLot, onChanged, onError }: Props) {
  const [query, setQuery] = useState(''), [shown, setShown] = useState<Shown>('active'), [open, setOpen] = useState<string | null>(null);
  const [proposals, setProposals] = useState<TradeProposal[]>([]);
  const refresh = useCallback(() => fetchTradeProposals().then(setProposals).catch((e: any) => onError(e.message)), [onError]);
  useEffect(() => { void refresh(); }, [refresh]);
  const lotsOf = (id: string) => lots.filter(l => l.tradeId === id), q = normalize(query.trim());
  const trade = trades.find(t => t.id === open), proposal = proposals.find(p => p.id === open);
  async function act(action: Promise<unknown>, message: string) {
    try { await action; setOpen(null); void refresh(); await onChanged(message); } catch (e: any) { onError(e.message); }
  }
  const columns: DataColumn<BtpTrade>[] = [
    { id: 'name', header: 'Métier', sortValue: t => t.name, cell: t => t.name },
    { id: 'lots', header: `Lots du référentiel ${versionCode}`, sortValue: t => lotsOf(t.id).length, cell: t => <span className="text-[#5E584F]">{lotsOf(t.id).map(l => l.label).join(', ') || '—'}</span> },
    { id: 'state', header: 'Statut', width: '8rem', cell: t => <StatusBadge vivid tone={t.active ? 'success' : 'neutral'}>{t.active ? 'Actif' : 'Inactif'}</StatusBadge> },
    { id: 'open', header: <span className="sr-only">Fiche</span>, width: '3rem', cell: () => openMark },
  ];
  const proposalColumns: DataColumn<TradeProposal>[] = [
    { id: 'label', header: 'Métier proposé', cell: p => p.label }, { id: 'context', header: 'Origine', cell: contextLabel }, { id: 'proposer', header: 'Proposé par', cell: p => p.proposer },
    { id: 'open', header: <span className="sr-only">Fiche</span>, width: '3rem', cell: () => openMark },
  ];
  return <DeckCard label="Métiers">
    <Chips label="Afficher" value={shown} onChange={setShown} options={[['active', 'Actifs', trades.filter(t => t.active).length], ['inactive', 'Inactifs', trades.filter(t => !t.active).length], ['proposals', 'Propositions à examiner', proposals.length]]} />
    <Toolbar search={<SearchField label="Rechercher un métier" value={query} onChange={setQuery} />} actions={<ToolButton onClick={() => setOpen('new')}><Plus size={16} aria-hidden="true" /><span>Ajouter<span className="hidden min-[701px]:inline"> un métier</span></span></ToolButton>} />
    {shown === 'proposals' ? <DataTable deck label="Propositions de métiers" rows={proposals.filter(p => normalize(p.label).includes(q))} columns={proposalColumns} rowKey={p => p.id} onRowActivate={p => setOpen(p.id)} rowActionLabel={p => `Examiner ${p.label}`} empty="Aucune proposition en attente." />
      : <DataTable deck label="Métiers" rows={trades.filter(t => t.active === (shown === 'active') && normalize(t.name).includes(q))} columns={columns} rowKey={t => t.id} initialSort={{ columnId: 'name', direction: 'asc' }} virtualizeAbove={400}
        selectedKey={open} onRowActivate={t => setOpen(t.id)} rowActionLabel={t => `Ouvrir ${t.name}`} empty="Aucun métier ne correspond." />}
    <p className="text-xs text-[#5E584F]">Les métiers sont communs à toutes les versions. Un métier inactif n’est plus proposé pour les nouveaux lots ; les lots existants ne changent pas.</p>
    {open === 'new' && <DetailPanel kicker="Référentiel" title="Nouveau métier" onClose={() => setOpen(null)}><TradeForm submitLabel="Ajouter" onSave={(name, reason) => act(adminSaveTrade(null, name, reason), `Métier « ${name} » ajouté.`)} /></DetailPanel>}
    {trade && <DetailPanel key={trade.id} kicker="Métier" title={trade.name} onClose={() => setOpen(null)}>
      <dl className="text-sm"><dt className="font-semibold text-black/55">Lots de {versionCode}</dt><dd>{lotsOf(trade.id).length ? <ul>{lotsOf(trade.id).map(l => <li key={l.id}><button type="button" className="font-semibold text-teal hover:underline" onClick={() => onLot(l.id)}>{l.label}</button></li>)}</ul> : 'Aucun'}</dd></dl>
      <TradeForm name={trade.name} submitLabel="Renommer" onSave={(name, reason) => act(adminSaveTrade(trade.id, name, reason), `Métier renommé en « ${name} ».`)} />
      <ReasonForm submitLabel={trade.active ? 'Désactiver ce métier' : 'Activer ce métier'} danger={trade.active} onSave={reason => act(adminSetTradeActive(trade.id, !trade.active, reason), `Métier « ${trade.name} » ${trade.active ? 'désactivé' : 'activé'}.`)} />
    </DetailPanel>}
    {proposal && <DetailPanel key={proposal.id} kicker="Proposition" title={proposal.label} sub={`${contextLabel(proposal)} · ${proposal.proposer}`} onClose={() => setOpen(null)}><ProposalForm proposal={proposal} trades={trades.filter(t => t.active)} act={act} /></DetailPanel>}
  </DeckCard>;
}

function TradeForm({ name: initial = '', submitLabel, onSave }: { name?: string; submitLabel: string; onSave: (name: string, reason: string) => Promise<void> }) {
  const [name, setName] = useState(initial), [reason, setReason] = useState('');
  return <form className="space-y-3" onSubmit={e => { e.preventDefault(); void onSave(name.trim(), reason); }}>
    <label className={field}>Nom du métier<Input className="mt-1" value={name} maxLength={80} onChange={e => setName(e.target.value)} /></label>
    <label className={field}>Motif (5 caractères minimum)<Input className="mt-1" value={reason} onChange={e => setReason(e.target.value)} /></label>
    <Button type="submit" disabled={name.trim().length < 2 || name.trim() === initial || reason.trim().length < 5}>{submitLabel}</Button></form>;
}
function ReasonForm({ submitLabel, danger: red, onSave }: { submitLabel: string; danger: boolean; onSave: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState('');
  return <form className="space-y-3 border-t border-deck-line pt-5" onSubmit={e => { e.preventDefault(); void onSave(reason); }}>
    <label className={field}>Motif de ce changement<Input className="mt-1" value={reason} onChange={e => setReason(e.target.value)} /></label>
    <Button type="submit" className={red ? danger : undefined} disabled={reason.trim().length < 5}>{submitLabel}</Button></form>;
}
function ProposalForm({ proposal: p, trades, act }: { proposal: TradeProposal; trades: BtpTrade[]; act: (action: Promise<unknown>, message: string) => Promise<void> }) {
  const [target, setTarget] = useState(''), [label, setLabel] = useState(p.label), [reason, setReason] = useState('');
  const ready = reason.trim().length >= 5;
  return <div className="space-y-3">
    <label className={field}>Rattacher à<select aria-label="Rattacher à" className="mt-1 w-full rounded-field border border-deck-line bg-transparent p-3 text-sm" value={target} onChange={e => setTarget(e.target.value)}><option value="">Nouveau métier</option>{trades.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
    {!target && <label className={field}>Nom du nouveau métier<Input className="mt-1" value={label} maxLength={80} onChange={e => setLabel(e.target.value)} /></label>}
    <label className={field}>Motif de la décision<Input className="mt-1" placeholder="5 caractères minimum" value={reason} onChange={e => setReason(e.target.value)} /></label>
    <div className="flex gap-2"><Button type="button" disabled={!ready} onClick={() => void act(adminReviewTradeProposal(p.id, 'accept', target || null, target ? null : label, reason), `Proposition « ${p.label} » acceptée.`)}>Accepter</Button>
      <Button type="button" className={danger} disabled={!ready} onClick={() => void act(adminReviewTradeProposal(p.id, 'reject', null, null, reason), `Proposition « ${p.label} » refusée.`)}>Refuser</Button></div>
  </div>;
}
