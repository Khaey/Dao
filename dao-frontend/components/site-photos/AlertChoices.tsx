'use client';
import { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Switch } from '../ui';
import { panel } from './parts';
import { cn } from '../../lib/utils';
import { readAlertChoices, saveAlertChoices, type AlertChoices, type AlertFamily } from '../../lib/phone';

const families: [AlertFamily, string, string][] = [
  ['argent', 'Argent et contrats', 'Paiements, conditions, contrats, échéances'],
  ['offres', 'Offres et invitations', 'Offre reçue ou retenue, nouvelle invitation'],
  ['messages', 'Messages et questions', 'Messagerie, questions, assistance'],
  ['chantier', 'Suivi du chantier', 'Décisions, réception, matériaux, contrôles'],
  ['photos', 'Nouvelles photos', 'Regroupées en une seule alerte'],
];
/** Facultatif et replié : sans rien toucher, tout arrive, sauf la nuit. */
export default function AlertChoicesPanel() {
  const [open, setOpen] = useState(false), [choices, setChoices] = useState<AlertChoices | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  useEffect(() => { if (open && !choices) void readAlertChoices().then(setChoices).catch(() => setError('Vos choix ne peuvent pas être affichés pour le moment. Réessayez.')); }, [open, choices]);
  async function save(next: Pick<AlertChoices, 'muted' | 'quiet'>) {
    const before = choices!; setBusy(true); setError(''); setChoices({ ...before, ...next });
    try { setChoices(await saveAlertChoices(next)); } catch { setChoices(before); setError('Choix non enregistré. Réessayez.'); }
    setBusy(false);
  }
  const row = (key: string, title: string, text: string, on: boolean, change: () => void) => <li key={key} className="flex items-center gap-3 border-t border-deck-line py-2.5"><div className="min-w-0 flex-1"><p className="text-[15px] font-semibold leading-snug text-ink">{title}</p><p className="text-[13px] leading-snug text-ink/70">{text}</p></div><Switch checked={on} label={title} disabled={busy} onChange={change} /></li>;
  return <div className={cn(panel, 'px-3.5')}>
    <button type="button" aria-expanded={open} onClick={() => { setOpen(!open); setError(''); }} className="flex min-h-[52px] w-full items-center justify-between gap-3 text-left text-base font-bold text-ink">Choisir mes alertes<ChevronDown size={19} aria-hidden="true" className={cn('shrink-0 text-teal transition', open && 'rotate-180')} /></button>
    {open && !choices && !error && <p aria-busy="true" className="pb-3 text-sm text-ink/70">Chargement…</p>}
    {open && choices && <ul className="pb-1">{families.map(([key, title, text]) => { const on = !choices.muted.includes(key); return row(key, title, text, on, () => void save({ quiet: choices.quiet, muted: on ? [...choices.muted, key] : choices.muted.filter(item => item !== key) })); })}
      {choices.quietFrom !== choices.quietUntil && row('nuit', 'Silence la nuit', `De ${choices.quietFrom} h à ${choices.quietUntil} h, elles attendent le matin`, choices.quiet, () => void save({ muted: choices.muted, quiet: !choices.quiet }))}</ul>}
    {open && error && <p role="alert" className="pb-3 text-sm font-semibold text-red-700">{error}</p>}
  </div>;
}
