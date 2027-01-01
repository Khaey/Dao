'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, Card, Input, StatusBadge } from '../ui';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { formatMillimes } from '../../lib/money';
import { createSendKey } from '../../lib/send-key';
import { offerAlerts } from '../../lib/phone';

type Terms = { duration_days: number; inclusions: string; exclusions: string | null };
type Counter = { id: string; status: 'pending' | 'accepted' | 'declined'; amount_millimes: number; terms: Terms; note: string | null; author_id: string; author_name: string | null; respondent_id: string; result_version_id: string | null };
type Feedback = { action: string; note: string | null; author_id: string; author_name: string | null; author_role: string };
type Version = Terms & { bid_item_id: string; bid_version_id: string; request_id: string; version_no: number; status: string; submitted_at?: string; lot_title: string; contractor_name: string; price_millimes: number; can_respond: boolean; counters: Counter[]; feedback: Feedback[] };
type Offer = Version & { awarded: boolean; can_accept: boolean; can_counter: boolean; can_withdraw: boolean; blocked: 'response' | 'pending' | null };
type Lot = { request_id: string; title: string };
type View = { viewer_role: 'client' | 'contractor' | 'staff'; eligible_lots: Lot[]; offers: Offer[]; history: Version[] };
type Action = { kind: 'counter' | 'revision_requested' | 'declined'; item: string };
const statuses: Record<string, string> = {
  submitted: 'En attente du Client', withdrawn: 'Retirée', superseded: 'Remplacée',
  expired: 'Expirée', pending: 'En attente de réponse', accepted: 'Acceptée', declined: 'Refusée',
};
const statusLabel = (status: string) => statuses[status] ?? 'Statut indisponible';
const toMillimes = (value: string): number | null => {
  const match = /^(\d+)(?:[.,](\d{1,3}))?$/.exec(value.trim());
  if (!match) return null;
  const amount = Number(match[1]) * 1000 + Number((match[2] ?? '').padEnd(3, '0'));
  return Number.isSafeInteger(amount) && amount <= 9000000000000 ? amount : null;
};
const initial = { requestId: '', price: '', days: '30', inclusions: '', exclusions: '', note: '' };
const key = () => 'direct-' + crypto.randomUUID();

function TermsFields({ form, setForm }: { form: typeof initial; setForm: (v: typeof initial) => void }) {
  return <div className="grid gap-3">
    <label className="grid gap-1 text-sm font-semibold">Prix en TND
      <Input inputMode="decimal" required value={form.price} onChange={e => setForm({ ...form, price: e.target.value })} />
    </label>
    <label className="grid gap-1 text-sm font-semibold">Délai (jours)
      <Input inputMode="numeric" type="number" min={1} max={3650} required value={form.days} onChange={e => setForm({ ...form, days: e.target.value })} />
    </label>
    <label className="grid gap-1 text-sm font-semibold">Prestations incluses
      <Input required maxLength={4000} value={form.inclusions} onChange={e => setForm({ ...form, inclusions: e.target.value })} />
    </label>
    <label className="grid gap-1 text-sm font-semibold">Prestations exclues
      <Input maxLength={4000} value={form.exclusions} onChange={e => setForm({ ...form, exclusions: e.target.value })} />
    </label>
  </div>;
}

export function DirectOfferNegotiationPanel({ projectId, onChanged, revision = 0 }: { projectId: string; onChanged?: () => void; revision?: number }) {
  const [view, setView] = useState<View | null>(null);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [action, setAction] = useState<Action | null>(null);
  const [form, setForm] = useState(initial);
  const commandKey = useRef(createSendKey());
  const load = useCallback(async () => {
    const { data, error } = await supabaseBrowser().rpc('direct_offer_negotiation_v1', { p_project: projectId });
    if (error || !data || !Array.isArray(data.offers) || !Array.isArray(data.eligible_lots) || !Array.isArray(data.history)) {
      setHidden(true); return;
    }
    setHidden(false); setView(data as View);
  }, [projectId]);
  useEffect(() => { void load(); }, [load, revision]);
  function openAction(next: Action, offer: Offer) {
    setAction(next); setMessage(''); commandKey.current.done();
    setForm({ ...initial, price: String(offer.price_millimes / 1000), days: String(offer.duration_days),
      inclusions: offer.inclusions, exclusions: offer.exclusions ?? '' });
  }
  async function run(name: string, args: Record<string, unknown>, success: string) {
    if (busy) return false;
    setBusy(true); setMessage('');
    const { error } = await supabaseBrowser().rpc(name, args);
    if (error) { setMessage('Action impossible. Vérifiez la version et la disponibilité du lot.'); setBusy(false); await load(); return false; }
    setMessage(success); setBusy(false); commandKey.current.done();
    await load(); onChanged?.(); return true;
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    const price = toMillimes(form.price), days = Number(form.days);
    if (price === null || !Number.isInteger(days) || days < 1 || days > 3650 || !form.inclusions.trim()) {
      setMessage('Vérifiez le prix, le délai et les prestations.'); return;
    }
    const token = commandKey.current.for(JSON.stringify({ action, form }));
    if (action?.kind === 'counter') {
      if (price === 0) { setMessage('Le prix proposé doit être supérieur à zéro.'); return; }
      const ok = await run('propose_direct_offer_counter_v1', { p_item: action.item, p_price: price, p_days: days,
        p_inclusions: form.inclusions, p_exclusions: form.exclusions || null, p_message: form.note || null, p_key: token }, 'Contre-proposition envoyée.');
      if (ok) { setAction(null); setForm(initial); }
    } else {
      const ok = await run('submit_direct_offer_v1', { p_idempotency_key: 'direct-' + token, p_request_id: form.requestId,
        p_price_millimes: price, p_duration_days: days, p_inclusions: form.inclusions, p_exclusions: form.exclusions || null }, 'Offre envoyée au Client. Elle reste privée.');
      if (ok) { setForm(initial); offerAlerts('offre'); }
    }
  }
  async function feedback(event: FormEvent) {
    event.preventDefault(); if (!action || action.kind === 'counter') return;
    const token = commandKey.current.for(JSON.stringify({ action, form }));
    const ok = await run('record_direct_offer_feedback_v1', { p_item: action.item, p_kind: action.kind, p_note: form.note || null, p_key: token },
      action.kind === 'declined' ? 'Offre refusée. Le rattachement est conservé.' : 'Modification demandée.');
    if (ok) { setAction(null); setForm(initial); }
  }
  if (hidden || !view || (!view.offers.length && !view.eligible_lots.length && !view.history.length)) return null;
  const selectedHistory = view.history.find(v => v.request_id === form.requestId);
  return <Card className="space-y-4">
    <header>
      <h3 className="text-lg font-bold text-ink">Offres directes (professionnels connus)</h3>
      <p className="mt-1 text-sm text-muted">Offres privées sur vos lots, sans publication ni revue. Seuls le Client et le professionnel concerné les voient.</p>
    </header>
    {!action && view.viewer_role === 'contractor' && view.eligible_lots.length > 0 && <form onSubmit={submit} className="grid gap-3 rounded-panel border border-deck-line p-4 sm:max-w-xl">
      <label className="grid gap-1 text-sm font-semibold">Lot
        <select required aria-label="Lot" className="rounded-field border border-deck-line bg-deck-card p-3" value={form.requestId}
          onChange={e => { commandKey.current.done(); setForm({ ...initial, requestId: e.target.value }); }}>
          <option value="">Choisir un lot</option>
          {view.eligible_lots.map(l => <option key={l.request_id} value={l.request_id}>{l.title}</option>)}
        </select>
      </label>
      <TermsFields form={form} setForm={setForm} />
      <div><Button className="bg-vif text-ink hover:bg-tealdark hover:text-white" disabled={busy || !form.requestId}>
        {selectedHistory ? 'Nouvelle offre' : "Envoyer l'offre au Client"}
      </Button></div>
    </form>}
    <ul className="divide-y divide-deck-line">
      {view.offers.map(offer => <li key={offer.bid_version_id} className="space-y-3 py-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div><h4 className="font-semibold">{offer.lot_title} · {offer.contractor_name}</h4>
            <p className="text-sm text-muted">Version {offer.version_no} · offre actuelle</p>
            <p className="mt-1 text-sm">{formatMillimes(offer.price_millimes)} · {offer.duration_days} jours</p>
            <p className="text-sm">Prestations incluses : {offer.inclusions}</p>
            {offer.exclusions && <p className="text-sm">Prestations exclues : {offer.exclusions}</p>}
          </div>
          <StatusBadge tone={offer.awarded ? 'success' : 'waiting'}>{offer.awarded ? 'Attribuée' : statusLabel(offer.status)}</StatusBadge>
        </div>
        {offer.blocked === 'pending' && <p className="text-sm">Contre-proposition en attente.</p>}
        {offer.blocked === 'response' && <p className="text-sm">Une nouvelle version est nécessaire.</p>}
        <div className="flex flex-wrap gap-2">
          {!action && <>{offer.can_accept && <Button className="bg-vif text-ink hover:bg-tealdark hover:text-white" disabled={busy}
            onClick={() => void run('award_bid_item_atomic', { p_idempotency_key: key(), p_bid_item_id: offer.bid_item_id }, 'Offre acceptée : le lot est attribué. Aucun contrat ni paiement créé.')}>Accepter et attribuer</Button>}
          {offer.can_counter && <Button className="border border-deck-line bg-transparent text-ink hover:bg-sand" disabled={busy}
            onClick={() => openAction({ kind: 'counter', item: offer.bid_item_id }, offer)}>Contre-proposer</Button>}
          {offer.can_accept && <><Button className="border border-deck-line bg-transparent text-ink hover:bg-sand" disabled={busy}
            onClick={() => openAction({ kind: 'revision_requested', item: offer.bid_item_id }, offer)}>Demander une modification</Button>
            <Button className="border border-deck-line bg-transparent text-ink hover:bg-sand" disabled={busy}
            onClick={() => openAction({ kind: 'declined', item: offer.bid_item_id }, offer)}>Refuser l’offre</Button></>}
          {offer.can_withdraw && <Button className="border border-deck-line bg-transparent text-ink hover:bg-sand" disabled={busy}
            onClick={() => void run('withdraw_bid_version', { p_version_id: offer.bid_version_id }, 'Offre retirée.')}>Retirer l’offre</Button>}</>}
        </div>
        {action?.item === offer.bid_item_id && <form onSubmit={action.kind === 'counter' ? submit : feedback}
          className="grid gap-3 rounded-panel border border-deck-line p-4 sm:max-w-xl">
          <h5 className="font-semibold">{action.kind === 'counter' ? 'Contre-proposition' : action.kind === 'declined' ? 'Refuser l’offre' : 'Demander une modification'}</h5>
          {action.kind === 'counter' && <TermsFields form={form} setForm={setForm} />}
          <label className="grid gap-1 text-sm font-semibold">Commentaire
            <Input required={action.kind === 'revision_requested'} maxLength={2000} value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} className="bg-vif text-ink hover:bg-tealdark hover:text-white">Envoyer la réponse</Button>
            <Button type="button" className="border border-deck-line bg-transparent text-ink hover:bg-sand" onClick={() => { setAction(null); setForm(initial); }}>Annuler</Button>
          </div>
        </form>}
      </li>)}
    </ul>
    {view.history.length > 0 && <details className="rounded-panel border border-deck-line p-3">
      <summary className="cursor-pointer font-semibold">Historique des offres</summary>
      <ul className="mt-2 divide-y divide-deck-line">
        {view.history.map(version => <li key={version.bid_version_id} className="space-y-2 py-3 text-sm">
          <p className="font-semibold">{version.lot_title} · {version.contractor_name} · Version {version.version_no}</p>
          <p>{statusLabel(version.status)} · {formatMillimes(version.price_millimes)} · {version.duration_days} jours</p>
          <p>Artisan · {version.contractor_name} : {version.inclusions}</p>
          {version.submitted_at && <time dateTime={version.submitted_at}>{new Date(version.submitted_at).toLocaleDateString('fr-TN')}</time>}
          {version.exclusions && <p>Prestations exclues : {version.exclusions}</p>}
          {version.feedback.map((f, index) => <p key={index}>Client{f.author_name ? ' · ' + f.author_name : ''} · {f.action === 'direct_offer_declined' ? 'Offre refusée' : 'Modification demandée'}{f.note ? ' · ' + f.note : ''}</p>)}
          {version.counters.map(counter => <div key={counter.id} className="space-y-1 rounded-field bg-sand/60 p-3">
            <p>Client{counter.author_name ? ' · ' + counter.author_name : ''} · Contre-proposition · {statusLabel(counter.status)}</p>
            <p>{formatMillimes(counter.amount_millimes)} · {counter.terms.duration_days} jours</p>
            <p>Prestations incluses : {counter.terms.inclusions}</p>
            {counter.terms.exclusions && <p>Prestations exclues : {counter.terms.exclusions}</p>}
            {counter.note && <p>{counter.note}</p>}
            {view.viewer_role === 'contractor' && version.can_respond && counter.status === 'pending' && <div className="flex flex-wrap gap-2">
              <Button className="bg-vif text-ink hover:bg-tealdark hover:text-white" disabled={busy} onClick={() => void run('respond_bid_counter', { p_id: counter.id, p_accept: true, p_key: crypto.randomUUID() }, 'Conditions acceptées. Une nouvelle version de l’offre est disponible.')}>Accepter les conditions</Button>
              <Button className="border border-deck-line bg-transparent text-ink hover:bg-sand" disabled={busy} onClick={() => void run('respond_bid_counter', { p_id: counter.id, p_accept: false, p_key: crypto.randomUUID() }, 'Contre-proposition refusée.')}>Refuser</Button>
            </div>}
          </div>)}
        </li>)}
      </ul>
    </details>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </Card>;
}
