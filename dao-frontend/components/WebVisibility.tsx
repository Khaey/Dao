'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Card, StatusBadge } from './ui';
import { StaffButton as Button } from './backoffice/PageChrome';
import { professionalApi } from '../lib/professionals';

const shown = ['Nom commercial et métiers', 'Ville et zones d’intervention', 'Réalisations et photos approuvées', 'Note et avis vérifiés', 'Badge « Vérifié par D.A.O. »'];
const never = ['Téléphone, e-mail et adresse', 'Pièce d’identité, RNE, patente', 'Attestation d’assurance', 'Vos offres et vos prix'];
/** Accord explicite du professionnel : case jamais cochée d'avance, retrait immédiat. */
export default function WebVisibility({ id, visible, online, run }: { id: string; visible: boolean; online: boolean; run: (fn: () => Promise<any>) => Promise<void> }) {
  const [accepted, setAccepted] = useState(false);
  const save = (value: boolean) => run(async () => { await professionalApi('web_visibility', { visible: value }); setAccepted(false); });
  return <Card data-testid="web-visibility"><div className="flex flex-wrap items-start justify-between gap-3">
    <div className="min-w-0 flex-1 basis-64"><h2 className="text-lg font-bold">Fiche visible sur Internet, sans compte</h2><p className="mt-1 text-sm text-black/65">C’est votre choix. Sans votre accord, seuls les clients connectés voient votre fiche.</p></div>
    <StatusBadge vivid tone={online ? 'success' : 'waiting'}>{online ? 'Visible' : visible ? 'En attente' : 'Non visible'}</StatusBadge></div>
    {visible ? <>
      <p className="mt-3 text-sm">{online ? 'Votre fiche est visible par tous. Vous pouvez la retirer à tout moment, l’effet est immédiat.' : 'Votre accord est enregistré. Votre fiche apparaîtra dès que D.A.O. aura vérifié votre dossier et approuvé votre fiche.'}</p>
      <div className="mt-4 flex flex-wrap gap-2">{online && <Link href={`/professionnels/${id}`} className="inline-flex min-h-11 items-center rounded-field bg-vif px-4 text-sm font-bold text-white hover:bg-teal">Voir ma fiche en ligne</Link>}
        <button type="button" onClick={() => void save(false)} className="min-h-11 rounded-field border border-deck-line px-4 text-sm font-semibold">Retirer ma fiche d’Internet</button></div>
    </> : <>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">{([['Ce que tout le monde verra', shown], ['Ce qui ne sera jamais affiché', never]] as const).map(([title, items]) => <div key={title} className="rounded-field border border-deck-line p-4"><h3 className="text-sm font-bold">{title}</h3><ul className="mt-2 list-disc space-y-1 ps-5 text-sm text-black/70">{items.map(item => <li key={item}>{item}</li>)}</ul></div>)}</div>
      <label className="mt-4 flex items-start gap-3 text-sm"><input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-vif" />J’accepte que ma fiche soit visible par tous et trouvable dans les moteurs de recherche. Je peux la retirer à tout moment.</label>
      <Button className="mt-4 min-h-11" disabled={!accepted} onClick={() => void save(true)}>Rendre ma fiche visible</Button>
    </>}
  </Card>;
}
