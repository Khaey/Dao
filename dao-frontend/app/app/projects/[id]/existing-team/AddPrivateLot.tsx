'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { supabaseBrowser } from '../../../../../lib/supabase-browser';
import { primaryAction, secondaryAction } from '../../_components/ProjectUi';
import { controlClass, Field } from '../../new/_components/CreationUi';

export default function AddPrivateLot({ projectId, onChanged }: { projectId: string; onChanged: () => void }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  const [trades, setTrades] = useState<{ id: string; name_fr: string }[]>([]);
  const [trade, setTrade] = useState(''), [title, setTitle] = useState('');
  const [scope, setScope] = useState(''), [artisan, setArtisan] = useState('');
  const [message, setMessage] = useState(''), [error, setError] = useState('');
  const operation = useRef('');
  useEffect(() => {
    if (!open) return;
    void supabaseBrowser().from('trades').select('id,name_fr').eq('active', true).order('name_fr')
      .then(({ data, error }) => { if (error) setError('Métiers indisponibles.'); else setTrades(data ?? []); });
  }, [open]);
  function close() { setOpen(false); setTrade(''); setTitle(''); setScope(''); setArtisan(''); setError(''); operation.current = ''; }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(''); setMessage(''); operation.current ||= crypto.randomUUID();
    try {
      const { error } = await supabaseBrowser().rpc('add_private_active_lot_v1', {
        p_project_id: projectId, p_operation_id: operation.current, p_trade_id: trade,
        p_title: title.trim(), p_scope: scope.trim(), p_artisan_name: artisan.trim()
      });
      if (error) { setError('Lot non ajouté. Vérifiez le chantier et les informations saisies.'); return; }
      close(); setMessage('Lot privé ajouté. Préparez maintenant l’invitation dans Équipe.'); onChanged();
    } finally { setBusy(false); }
  }
  return <section className="space-y-3 rounded-panel border border-deck-line bg-deck-card p-4 sm:p-6">
    <h2 className="text-xl font-bold text-ink">Travaux complémentaires</h2>
    {!open && <button type="button" className={primaryAction} onClick={() => { setOpen(true); setMessage(''); }}>Ajouter un lot privé</button>}
    {message && <p role="status" className="text-sm text-teal">{message}</p>}
    {open && <form onSubmit={submit} className="space-y-3">
      <Field id="phase3-title" label="Nom du lot"><input id="phase3-title" required maxLength={200} className={controlClass()} value={title} onChange={e => setTitle(e.target.value)} /></Field>
      <Field id="phase3-trade" label="Métier"><select id="phase3-trade" required className={controlClass()} value={trade} onChange={e => setTrade(e.target.value)}>
        <option value="">Choisir un métier</option>{trades.map(t => <option key={t.id} value={t.id}>{t.name_fr}</option>)}
      </select></Field>
      <Field id="phase3-scope" label="Périmètre distinct"><textarea id="phase3-scope" required maxLength={4000} className={controlClass()} value={scope} onChange={e => setScope(e.target.value)} /></Field>
      <Field id="phase3-artisan" label="Nom de l’artisan à inviter"><input id="phase3-artisan" required maxLength={160} className={controlClass()} value={artisan} onChange={e => setArtisan(e.target.value)} /></Field>
      <p className="text-sm text-ink/70">Ce lot reste privé. L’invitation et l’accord seront à confirmer séparément.</p>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2"><button type="submit" className={primaryAction} disabled={busy}>Ajouter le lot</button>
        <button type="button" className={secondaryAction} disabled={busy} onClick={close}>Annuler</button></div>
    </form>}
  </section>;
}
