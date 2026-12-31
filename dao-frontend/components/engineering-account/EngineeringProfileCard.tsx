'use client';

import { FormEvent, useEffect, useState } from 'react';
import { StaffButton } from '../backoffice/PageChrome';
import { Card, Input } from '../ui';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { ENGINEERING_ACTIVITIES, toggleActivity, type EngineeringActivity } from '../../lib/engineering-work';

/** Cabinet et activités du compte Architecte / Bureau d'études. Rien ne s'affiche pour les autres comptes. */
export default function EngineeringProfileCard({ onSaved }: { onSaved: () => void | Promise<void> }) {
  const [ready, setReady] = useState(false);
  const [name, setName] = useState('');
  const [activities, setActivities] = useState<EngineeringActivity[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    let active = true;
    const db = supabaseBrowser();
    void db.auth.getUser().then(async ({ data }) => {
      if (!data.user) return;
      const [roles, professional] = await Promise.all([
        db.from('user_roles').select('role').eq('user_id', data.user.id).eq('role', 'engineering'),
        db.from('engineering_professionals').select('practice_name,activities').eq('user_id', data.user.id).maybeSingle(),
      ]);
      if (!active || roles.error || professional.error || !roles.data?.length) return;
      setName(professional.data?.practice_name ?? ''); setActivities((professional.data?.activities ?? []) as EngineeringActivity[]); setReady(true);
    });
    return () => { active = false; };
  }, []);
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage(null);
    const { error } = await supabaseBrowser().rpc('update_my_engineering_profile', { p_practice_name: name.trim() || null, p_activities: activities });
    setMessage(error ? { ok: false, text: 'Enregistrement impossible. Réessayez.' } : { ok: true, text: 'Dossier mis à jour.' });
    if (!error) await onSaved();
    setBusy(false);
  }
  if (!ready) return null;
  return <Card className="p-4 lg:p-5"><form onSubmit={save} className="space-y-3">
    <div><h2 className="text-lg font-bold tracking-tight text-ink">Votre activité</h2><p className="text-[13px] leading-snug text-[#5E584F]">Cochez ce que vous faites. Le Client choisit ensuite les missions qu’il vous confie.</p></div>
    <label className="block max-w-xl text-sm font-semibold">Cabinet ou bureau <span className="font-normal text-ink/55">(facultatif)</span><Input className="mt-1.5 font-normal" value={name} maxLength={160} autoComplete="organization" onChange={event => setName(event.target.value)} /></label>
    <fieldset className="flex flex-wrap gap-x-6"><legend className="sr-only">Vos activités</legend>{ENGINEERING_ACTIVITIES.map(item => <label key={item.id} className="inline-flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold"><input type="checkbox" checked={activities.includes(item.id)} onChange={() => setActivities(now => toggleActivity(now, item.id))} className="h-5 w-5 accent-vif" />{item.label}</label>)}</fieldset>
    <div className="flex flex-wrap items-center gap-3"><StaffButton disabled={busy || !activities.length}>Enregistrer</StaffButton>{message && <p role={message.ok ? 'status' : 'alert'} className={`text-sm font-semibold ${message.ok ? 'text-emerald-800' : 'text-red-700'}`}>{message.text}</p>}</div>
  </form></Card>;
}
