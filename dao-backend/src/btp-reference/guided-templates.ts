import type { GuidedCatalog, GuidedNature, GuidedUsage } from './guided-selection.js';
import { suggestGuidedWorks } from './guided-selection.js';
import { PROJECT_USAGES, PROJECT_SCALES, type ProjectUsage, type ProjectScale } from '../project-profile/contract.js';

/** Navigation contexts, not construction specifications or selected works. */
export const guidedBuildingTemplates = [
  { id: 'house_construction', usage: 'house', nature: 'construction', label: 'Maison neuve' },
  { id: 'house_renovation', usage: 'house', nature: 'renovation', label: 'Rénovation de maison' },
  { id: 'apartment_construction', usage: 'apartment', nature: 'construction', label: 'Appartement neuf' },
  { id: 'apartment_renovation', usage: 'apartment', nature: 'renovation', label: 'Rénovation d’appartement' },
] as const satisfies readonly { id: string; usage: GuidedUsage; nature: GuidedNature; label: string }[];

export type GuidedBuildingTemplateId = (typeof guidedBuildingTemplates)[number]['id'];
/** #614 S4 ↔ #619 S2: one compatibility adapter to the canonical project profile.
 * The old guided usage is UI context, NOT published applicability evidence.
 * This only returns a proposal; it never writes a project profile.
 */
const GUIDED_USAGE_PROPOSALS: Record<GuidedUsage, ProjectUsage> = {
  house: 'housing_individual', apartment: 'unspecified',
  commercial: 'retail', office: 'office', other: 'other', free: 'unspecified',
};
export function guidedProfileProposal(usage: GuidedUsage) {
  const suggestedUsageCode = GUIDED_USAGE_PROPOSALS[usage];
  if (!PROJECT_USAGES.some(item => item.code === suggestedUsageCode)) throw new RangeError('Usage hors contrat profil');
  const usageCode: ProjectUsage = 'unspecified', scaleCode: ProjectScale = 'unspecified';
  if (!PROJECT_SCALES.some(item => item.code === scaleCode)) throw new RangeError('Échelle hors contrat profil');
  return {
    contract: 'project-profile/v1' as const,
    authority: 'dao-backend/src/project-profile/contract.ts' as const,
    usageCode, scaleCode, suggestedUsageCode,
    evidence: 'template_context_only' as const, confirmation: 'explicit_client_required' as const,
    // Especially: "Appartement" does not prove a collective building.
    // The original catalog has no building-usage applicability evidence.
  };
}

/** Project boundary supplied by the caller, never inferred from 'apartment'. */
export type GuidedBuildingScope = 'whole_building' | 'unit_in_existing_building';

/**
 * Returns a versioned consultation of the existing reference. The catalogue
 * records work applicability by nature, but no house/apartment evidence. A
 * template must therefore never claim that its candidates are required.
 */
export function consultGuidedBuildingTemplate(
  catalog: GuidedCatalog, id: GuidedBuildingTemplateId,
  context?: { scope?: GuidedBuildingScope },
) {
  const template = guidedBuildingTemplates.find(item => item.id === id);
  if (!template) throw new RangeError('Gabarit de consultation inconnu');
  if (context && (typeof context !== 'object' || Array.isArray(context)
    || Object.keys(context).some(key => key !== 'scope')
    || (context.scope !== undefined && !['whole_building', 'unit_in_existing_building'].includes(context.scope))
    || (template.usage === 'house' && context.scope === 'unit_in_existing_building')))
    throw new RangeError('Périmètre du bâtiment invalide');
  const result = suggestGuidedWorks(catalog, { usage: template.usage, nature: template.nature });
  return {
    template: { ...template },
    catalogVersion: result.catalogVersion,
    contractVersion: result.contractVersion,
    state: catalog.state,
    profile: guidedProfileProposal(template.usage),
    qualification: {
      nature: 'covered_only' as const,
      usage: 'not_documented' as const,
      scope: context?.scope ?? 'unspecified' as GuidedBuildingScope | 'unspecified',
      scopeSource: context?.scope ? 'caller_reported' as const : 'not_provided' as const,
      selection: 'explicit_confirmation_required' as const,
      reason: 'Le catalogue documente la nature des travaux, sans prouver la pertinence pour ce type et ce périmètre de bâtiment. Chaque ouvrage et ses conditions restent à confirmer.',
    },
    groups: result.groups,
  };
}
