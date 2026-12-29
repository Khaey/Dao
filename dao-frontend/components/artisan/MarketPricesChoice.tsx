'use client';
import { useEffect, useState } from 'react';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { Card } from '../ui';

/** Un professionnel peut refuser que les prix de ses devis servent aux prix indicatifs D.A.O. (#1012). */
export default function MarketPricesChoice() {
  const [value, setValue] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { let active = true;
    void supabaseBrowser().rpc('my_market_prices_choice').then(({ data, error }) => {
      if (!active) return;
      if (error || typeof data !== 'boolean') setError('Préférence indisponible. Réessayez après activation du service.');
      else setValue(data);
    });
    return () => { active = false; };
  }, []);
  async function change(checked: boolean) {
    setBusy(true); setError('');
    const { data, error } = await supabaseBrowser().rpc('set_my_market_prices_choice', { p_allowed: checked });
    if (error || data !== checked) setError('Modification non enregistrée. Réessayez.');
    else setValue(checked);
    setBusy(false);
  }
  return <Card className="space-y-3">
    <h2 className="text-lg font-bold text-ink">Prix indicatifs de D.A.O.</h2>
    <p className="text-sm text-black/60">Les prix de vos devis envoyés à partir du 29 décembre 2026 peuvent aider D.A.O. à tenir ses prix indicatifs à jour, sans montrer votre nom ni votre devis. C’est aussi votre intérêt : les Clients voient des prix plus proches de ceux du terrain.</p>
    <label className="flex min-h-11 items-center gap-3 text-sm font-semibold text-ink">
      <input type="checkbox" checked={value ?? false} disabled={value === null || busy} onChange={e => void change(e.target.checked)} className="h-5 w-5 accent-teal" />
      Autoriser D.A.O. à utiliser les prix de mes devis
    </label>
    {value === null && !error && <p role="status" className="text-xs text-black/50">Chargement de votre préférence…</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </Card>;
}
