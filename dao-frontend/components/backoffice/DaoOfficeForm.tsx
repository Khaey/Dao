'use client';
// Bureau d'études de D.A.O. (#1014) : le compte Architecte qui répond aux Clients et contrôle pour D.A.O. Un seul à la fois, choisi par l'Admin.
import { useEffect, useState } from 'react';
import { daoOffice } from '../../lib/technical-controls';
import { StaffButton } from './PageChrome';

export default function DaoOfficeForm({ userId }: { userId: string }) {
  const [saved, setSaved] = useState<string | null | undefined>(undefined), [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  useEffect(() => { let live = true; daoOffice().then(id => { if (live) { setSaved(id); setOn(id === userId); } }, e => { if (live) setError(e.message); }); return () => { live = false; }; }, [userId]);
  if (saved === undefined) return error ? <p role="alert" className="text-red-700">{error}</p> : <p role="status" className="text-black/60">Chargement…</p>;
  const mine = saved === userId;
  async function save() {
    setBusy(true); setError(''); setMessage('');
    try { const id = await daoOffice({ userId, active: on }); setSaved(id); setOn(id === userId); setMessage(on ? 'Ce compte contrôle maintenant pour D.A.O.' : 'Ce compte ne contrôle plus pour D.A.O.'); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }
  return <form className="space-y-3" data-testid="dao-office" onSubmit={e => { e.preventDefault(); if (!busy && on !== mine) void save(); }}>
    <label className="flex items-start gap-3"><input type="checkbox" className="mt-0.5 h-4 w-4 flex-none accent-vif" checked={on} disabled={busy} onChange={e => { setOn(e.target.checked); setMessage(''); }} /><span><strong className="text-ink">Contrôle les chantiers pour D.A.O.</strong><span className="block text-xs text-black/60">Les Clients peuvent alors demander un prix à D.A.O. Ce compte reçoit les demandes et répond. Sans compte choisi, les Clients ne voient pas ce choix.</span></span></label>
    {on && !mine && saved && <p className="rounded-field border border-deck-line border-l-4 border-l-deck-amber px-3.5 py-2.5">Un autre compte le fait aujourd’hui. Celui-ci le remplacera. Les demandes sans prix accepté seront fermées, les contrôles en cours continuent.</p>}
    {!on && mine && <p className="rounded-field border border-deck-line border-l-4 border-l-deck-amber px-3.5 py-2.5">Les demandes sans prix accepté seront fermées. Les contrôles en cours continuent.</p>}
    {error && <p role="alert" className="text-red-700">{error}</p>}{message && <p role="status" className="text-teal">{message}</p>}
    {on !== mine && <StaffButton type="submit" disabled={busy}>Enregistrer</StaffButton>}
  </form>;
}
