'use client';
// Compte signataire : la personne qui signe les contrats à trois parties pour D.A.O. Un seul compte à la fois, réservé au Gestionnaire et à l'Admin.
import { useEffect, useState } from 'react';
import { daoSigner, type DaoSigner } from '../../lib/work-contract';
import { field, label } from '../payments/parts';
import { StaffButton } from './PageChrome';

const fields = [['name', 'Nom et prénom', 160], ['quality', 'Fonction', 80], ['company', 'Société', 160], ['taxId', 'Matricule fiscal', 40], ['address', 'Adresse de la société', 300]] as const;

export default function DaoSignerForm({ userId, name, staff }: { userId: string; name: string; staff: boolean }) {
  const [saved, setSaved] = useState<DaoSigner | null | undefined>(undefined), [on, setOn] = useState(false), [form, setForm] = useState<DaoSigner>({ userId, name, quality: 'Gérant', company: '', taxId: '', address: '' });
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  useEffect(() => { let live = true;
    daoSigner().then(current => { if (!live) return; setSaved(current); setOn(current?.userId === userId);
      if (current) setForm(current.userId === userId ? current : { ...current, userId, name, quality: 'Gérant' }); }, e => { if (live) setError(e.message); });
    return () => { live = false; }; }, [userId, name]);
  if (!staff) return <p className="text-black/60">Donnez d’abord le rôle Gestionnaire ou Admin à ce compte.</p>;
  if (saved === undefined) return error ? <p role="alert" className="text-red-700">{error}</p> : <p role="status" className="text-black/60">Chargement…</p>;
  const mine = saved?.userId === userId, other = saved && !mine ? saved : null;
  const ready = fields.every(([key]) => form[key].trim().length >= 2), same = mine && fields.every(([key]) => form[key].trim() === saved![key]);
  async function save(input: Parameters<typeof daoSigner>[0], done: string) {
    setBusy(true); setError(''); setMessage('');
    try { const next = await daoSigner(input); setSaved(next); setOn(next?.userId === userId); setMessage(done); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }
  return <form className="space-y-3" data-testid="dao-signer" onSubmit={e => { e.preventDefault(); if (ready && !busy) void save({ ...form, userId, name: form.name.trim(), quality: form.quality.trim(), company: form.company.trim(), taxId: form.taxId.trim(), address: form.address.trim() }, 'Compte signataire enregistré.'); }}>
    <label className="flex items-start gap-3"><input type="checkbox" className="mt-0.5 h-4 w-4 flex-none accent-vif" checked={on} disabled={busy} onChange={e => { setOn(e.target.checked); setMessage(''); }} /><span><strong className="text-ink">Compte signataire</strong><span className="block text-xs text-black/60">Vérifie et signe les contrats pour D.A.O., après le Client et l’Artisan.</span></span></label>
    {on && other && <p className="rounded-field border border-deck-line border-l-4 border-l-deck-amber px-3.5 py-2.5">{other.name} signe aujourd’hui. Ce compte signera à sa place les nouveaux contrats.</p>}
    {on && <div className="grid gap-3 sm:grid-cols-2">{fields.map(([key, text, max]) => <label key={key} className={`${label} ${key === 'address' ? 'sm:col-span-2' : ''}`}>{text}<input className={field} value={form[key]} maxLength={max} disabled={busy} onChange={e => { setMessage(''); setForm(f => ({ ...f, [key]: e.target.value })); }} /></label>)}</div>}
    {error && <p role="alert" className="text-red-700">{error}</p>}{message && <p role="status" className="text-teal">{message}</p>}
    {on && !same && <StaffButton type="submit" disabled={busy || !ready}>Enregistrer le signataire</StaffButton>}
    {!on && mine && <StaffButton type="button" disabled={busy} onClick={() => void save({ userId, remove: true }, 'Ce compte ne signe plus pour D.A.O.')}>Retirer le signataire</StaffButton>}
  </form>;
}
