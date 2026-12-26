'use client';
// #523 — Annuler une attribution : le serveur dit d'abord ce qui rouvre, ou pourquoi ce n'est pas possible.
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ActionDialog, dialogAction } from '../../../../components/ui';
import { commandBackoffice } from '../../../../lib/backoffice';
import { projectApi } from '../../../../lib/collaboration';
import { supabaseBrowser } from '../../../../lib/supabase-browser';

export const cancellationReasons: Record<string, string> = { award_error: 'Erreur d’attribution', disagreement: 'Désaccord entre les parties', withdrawal: 'Désistement', financing: 'Problème de financement / paiement', unavailable: 'Indisponibilité', mutual_agreement: 'Accord amiable', deadline: 'Non-respect d’un délai', other: 'Autre' };
const field = 'mt-1.5 w-full rounded-field border border-deck-line bg-transparent px-3.5 py-3 text-sm text-ink outline-none transition focus:border-teal focus:ring-4 focus:ring-teal/10';

type Preview = { awardId: string; projectId: string; allowed: boolean; active: boolean; blockers: ('dao_contract' | 'signed_contract' | 'payment')[]; lots: string[] };
const blocked = {
  signed_contract: 'Un contrat signé a été déposé pour ce lot. D.A.O. n’annule jamais un contrat : mettez-vous d’accord avec l’Artisan.',
  dao_contract: 'Un contrat est déjà préparé pour ce lot. D.A.O. n’annule jamais un contrat : mettez-vous d’accord avec l’Artisan.',
  payment: 'Un versement est enregistré sur ce lot. Retirez-le, ou demandez son annulation à l’Artisan, dans le budget du chantier.',
};

export default function AwardCancellation({ awardItemId, initialReason = '', assisted, assistance, assistanceReason, onClose, onDone }: {
  awardItemId: string; initialReason?: string; assisted: boolean; assistance: ReactNode; assistanceReason: string; onClose: () => void; onDone: () => Promise<void> | void;
}) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [checking, setChecking] = useState(true);
  const [reason, setReason] = useState(initialReason);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [key] = useState(() => crypto.randomUUID());
  useEffect(() => {
    let active = true;
    // Aperçu indisponible : le formulaire reste utilisable, la commande vérifie tout de nouveau.
    void supabaseBrowser().rpc('award_cancellation_preview_v1', { p_award_item_id: awardItemId })
      .then(({ data }) => { if (active) { setPreview((data as Preview | null) ?? null); setChecking(false); } }, () => { if (active) setChecking(false); });
    return () => { active = false; };
  }, [awardItemId]);
  async function cancel() {
    setSaving(true); setError('');
    try {
      if (assisted) await commandBackoffice('assisted_cancel', { award_item_id: awardItemId, cancellation_reason: reason, comment, reason: assistanceReason });
      else await projectApi('/api/awards/cancel', { award_item_id: awardItemId, reason, comment, idempotency_key: key });
      await onDone();
    } catch (cause: any) { setError(cause?.message || 'Annulation refusée.'); setSaving(false); }
  }
  const title = 'Annuler l’attribution';
  const blockers = preview?.active ? preview.blockers : [];
  if (preview && blockers.length) return <ActionDialog title="Attribution impossible à annuler" onClose={onClose} actions={<>
    <Link href={blockers[0] === 'payment' ? `/app/projects/${preview.projectId}?tab=budget` : blockers[0] === 'signed_contract' ? `/app/awards/${preview.awardId}/contrat` : '/app/contracts'} className={dialogAction.main}>{blockers[0] === 'payment' ? 'Voir les versements' : 'Voir le contrat'}</Link>
    <button type="button" className={dialogAction.back} onClick={onClose}>Retour</button>
  </>}>{blockers.map(item => <p key={item}>{blocked[item]}</p>)}</ActionDialog>;
  const several = (preview?.lots.length ?? 0) > 1;
  return <ActionDialog title={title} busy={saving} onClose={onClose} actions={<>
    <button type="button" className={dialogAction.danger} disabled={checking || saving || (assisted && !assistanceReason.trim()) || !reason || (reason === 'other' && !comment.trim())} onClick={() => void cancel()}>{saving ? 'Annulation…' : 'Confirmer l’annulation'}</button>
    <button type="button" className={dialogAction.back} disabled={saving} onClick={onClose}>Retour</button>
  </>}>
    <p>{several ? 'Ces lots vont ensemble : ils redeviennent tous ouverts aux offres.' : 'Le lot redevient ouvert aux offres. Les offres déjà reçues sont conservées.'}</p>
    {several && <ul className="list-disc space-y-0.5 pl-5 font-semibold text-ink" translate="no">{preview!.lots.map((lot, index) => <li key={index}>{lot}</li>)}</ul>}
    <label className="block font-semibold text-ink">Motif d’annulation<select className={field} value={reason} onChange={event => setReason(event.target.value)}><option value="">Choisir un motif</option>{Object.entries(cancellationReasons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    {reason === 'other' && <label className="block font-semibold text-ink">Commentaire<textarea rows={2} className={field} value={comment} onChange={event => setComment(event.target.value)} required /></label>}
    {assisted && assistance}
    {error && <p role="alert" className="rounded-field bg-red-50 px-3 py-2.5 text-red-700">{error}</p>}
  </ActionDialog>;
}
