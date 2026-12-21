'use client';

import { Badge } from '../ui';
import { PROJECT_SCALES, PROJECT_USAGES, projectScaleLabel, projectUsageLabel } from '../../../dao-backend/src/project-profile/contract';

const control = 'block w-full rounded-control border border-black/15 bg-white px-3 py-2.5 text-sm text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal disabled:opacity-60';

/**
 * #619 S2 — usage et échelle du chantier. Deux listes fermées, sans mode : l'échelle ne masque aucune
 * fonction. « Non précisé » reste un choix valide.
 */
export function ProjectProfileFields({ usage, scale, onChange, disabled, idPrefix = 'project' }: {
  usage: string; scale: string; disabled?: boolean; idPrefix?: string;
  onChange: (next: { usageCode: string; scaleCode: string }) => void;
}) {
  return <div className="grid gap-5 sm:grid-cols-2">
    <div>
      <label htmlFor={`${idPrefix}-usage`} className="block text-sm font-semibold text-ink">Usage du bâtiment<span className="ml-1.5 text-xs font-medium text-ink/65">facultatif</span></label>
      <select id={`${idPrefix}-usage`} aria-label="Usage du bâtiment" className={`${control} mt-2`} disabled={disabled} value={usage} onChange={event => onChange({ usageCode: event.target.value, scaleCode: scale })}>
        {PROJECT_USAGES.map(item => <option key={item.code} value={item.code}>{item.label}</option>)}
      </select>
    </div>
    <div>
      <label htmlFor={`${idPrefix}-scale`} className="block text-sm font-semibold text-ink">Échelle du chantier<span className="ml-1.5 text-xs font-medium text-ink/65">facultatif</span></label>
      <select id={`${idPrefix}-scale`} aria-label="Échelle du chantier" className={`${control} mt-2`} disabled={disabled} value={scale} onChange={event => onChange({ usageCode: usage, scaleCode: event.target.value })}>
        {PROJECT_SCALES.map(item => <option key={item.code} value={item.code}>{item.label}</option>)}
      </select>
      <p className="mt-1.5 text-xs leading-relaxed text-ink/65">Ces précisions n’enlèvent aucune fonction : elles aident seulement à présenter le chantier.</p>
    </div>
  </div>;
}

/** Badge de lecture (fiche et listes) : rien n'est affiché tant que ni l'usage ni l'échelle ne sont précisés. */
export function ProjectProfileBadge({ usage, scale }: { usage?: string | null; scale?: string | null }) {
  const parts = [usage && usage !== 'unspecified' ? projectUsageLabel(usage) : '', scale && scale !== 'unspecified' ? projectScaleLabel(scale) : ''].filter(Boolean);
  if (!parts.length) return null;
  return <Badge tone="neutral"><span data-testid="project-profile-badge">{parts.join(' · ')}</span></Badge>;
}
