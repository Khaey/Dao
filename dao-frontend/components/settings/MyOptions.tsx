'use client';
import { Card } from '../ui';
import { definitionOf, formatSettingValue, settingLabel, type EffectiveSettings } from '../../lib/settings';

// Read-only (A10): no switch, no source, no internal reason.
export default function MyOptions({ settings }: { settings: EffectiveSettings | null }) {
  if (!settings) return null;
  const rows = Object.entries(settings.settings).filter(([key]) => {
    const def = definitionOf(key);
    return def && (def.family === 'capability' || (def.family === 'value' && def.effect !== 'live'));
  });
  if (!rows.length) return null;
  return <Card className="px-4 py-3"><details>
    <summary className="cursor-pointer font-semibold text-ink">Ce que D.A.O. ouvre dans mon espace</summary>
    <p className="mt-1 text-[13px] text-ink/65">Choisi par D.A.O. Une question ? Écrivez à l’assistance.</p>
    <dl className="mt-4 divide-y divide-black/5">
      {rows.map(([key, entry]) => <div key={key} className="flex flex-wrap items-baseline justify-between gap-2 py-2.5 text-sm">
        <dt className="min-w-0 text-ink">{settingLabel(key)}</dt>
        <dd className={entry.state === 'unavailable' ? 'font-semibold text-black/50' : 'font-semibold text-teal'}>
          {definitionOf(key)?.family === 'value' ? formatSettingValue(key, entry.value) : entry.state === 'unavailable' ? 'Non disponible' : key === 'moderation.badge_pieces' ? formatSettingValue(key, entry.value) : 'Disponible'}
        </dd>
      </div>)}
    </dl>
  </details></Card>;
}
