'use client';
import { useCallback, useEffect, useState } from 'react';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { offerAlerts } from '../../lib/phone';
import { formatMillimes } from '../../lib/money';
import { Button, Card, Input, StatusBadge } from '../ui';

// C9 (#619) : circuit court des interventions privées. Composant autonome (branché par le fil Navigation C1).
// Toutes les règles de droit sont revérifiées côté base (direct_offers_v1 / submit_direct_offer_v1 / award_bid_item_atomic).
type Offer = { bid_item_id: string; request_id: string; lot_title: string; contractor_name: string; price_millimes: number; duration_days: number; inclusions: string; status: string; awarded: boolean; can_accept: boolean; can_withdraw: boolean; bid_version_id: string };
type Lot = { request_id: string; title: string; budget_millimes: number | null };
type View = { viewer_role: 'client' | 'contractor' | 'staff'; eligible_lots: Lot[]; offers: Offer[] };
const key = () => 'direct-' + crypto.randomUUID();

export function DirectOffersPanel({ projectId, onChanged, revision=0 }: { projectId: string; onChanged?: () => void; revision?: number }) {
  const [view, setView] = useState<View | null>(null);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [form, setForm] = useState({ requestId: '', tnd: '', days: '30', inclusions: '' });
  const load = useCallback(async () => {
    const result = await supabaseBrowser().rpc('direct_offers_v1', { p_project_id: projectId });
    if (result.error) { setHidden(true); return; }
    setHidden(false);
    setView(result.data as View);
  }, [projectId]);
  useEffect(() => { void load(); }, [load, revision]);
  if (hidden || !view || (!view.offers.length && !view.eligible_lots.length)) return null;

  async function submit() {
    setBusy(true); setMessage('');
    const millimes = Math.round(Number(form.tnd.replace(',', '.')) * 1000);
    const result = await supabaseBrowser().rpc('submit_direct_offer_v1', { p_idempotency_key: key(), p_request_id: form.requestId, p_price_millimes: millimes, p_duration_days: Number(form.days), p_inclusions: form.inclusions, p_exclusions: null });
    setBusy(false);
    if (result.error) { setMessage('Offre non envoyée : ' + result.error.message); return; }
    setMessage('Offre envoyée au Client. Elle reste privée.'); offerAlerts('offre'); setForm({ requestId: '', tnd: '', days: '30', inclusions: '' }); await load(); onChanged?.();
  }
  async function accept(offer: Offer) {
    setBusy(true); setMessage('');
    const result = await supabaseBrowser().rpc('award_bid_item_atomic', { p_idempotency_key: key(), p_bid_item_id: offer.bid_item_id });
    setBusy(false);
    setMessage(result.error ? 'Acceptation impossible : ' + result.error.message : 'Offre acceptée : le lot est attribué. Aucun contrat ni paiement n\'est créé automatiquement.');
    await load(); if (!result.error) onChanged?.();
  }
  async function withdraw(offer: Offer) {
    setBusy(true);
    const result = await supabaseBrowser().rpc('withdraw_bid_version', { p_version_id: offer.bid_version_id });
    setBusy(false); setMessage(result.error ? 'Retrait impossible : ' + result.error.message : 'Offre retirée.'); await load(); if (!result.error) onChanged?.();
  }

  return (
    <Card>
      <h3 className="font-semibold">Offres directes (professionnels connus)</h3>
      <p className="text-sm text-muted">Offres privées sur vos lots, sans publication ni revue. Seuls le Client et le professionnel concerné les voient.</p>
      {view.viewer_role === 'contractor' && view.eligible_lots.length > 0 && (
        <div className="mt-3 grid gap-2 sm:max-w-xl">
          <select aria-label="Lot" className="rounded border p-2" value={form.requestId} onChange={e => setForm({ ...form, requestId: e.target.value })}>
            <option value="">Choisir un lot</option>
            {view.eligible_lots.map(lot => <option key={lot.request_id} value={lot.request_id}>{lot.title}</option>)}
          </select>
          <Input aria-label="Prix en TND" inputMode="decimal" placeholder="Prix (TND)" value={form.tnd} onChange={e => setForm({ ...form, tnd: e.target.value })} />
          <Input aria-label="Durée en jours" inputMode="numeric" placeholder="Durée (jours)" value={form.days} onChange={e => setForm({ ...form, days: e.target.value })} />
          <Input aria-label="Prestations incluses" placeholder="Prestations incluses" value={form.inclusions} onChange={e => setForm({ ...form, inclusions: e.target.value })} />
          <div><Button disabled={busy || !form.requestId || !form.tnd || !form.inclusions.trim()} onClick={() => void submit()}>Envoyer l'offre au Client</Button></div>
        </div>
      )}
      <ul className="mt-3 divide-y">
        {view.offers.map(offer => (
          <li key={offer.bid_version_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div>
              <div className="font-medium">{offer.lot_title} · {offer.contractor_name}</div>
              <div className="text-sm text-muted">{formatMillimes(offer.price_millimes)} · {offer.duration_days} j · {offer.inclusions}</div>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge tone={offer.awarded ? 'success' : 'waiting'}>{offer.awarded ? 'Attribuée' : offer.status === 'submitted' ? 'En attente du Client' : offer.status}</StatusBadge>
              {offer.can_accept && <Button disabled={busy} onClick={() => void accept(offer)}>Accepter et attribuer</Button>}
              {offer.can_withdraw && <Button disabled={busy} onClick={() => void withdraw(offer)}>Retirer</Button>}
            </div>
          </li>
        ))}
      </ul>
      {message && <p role="status" className="mt-2 text-sm">{message}</p>}
    </Card>
  );
}
