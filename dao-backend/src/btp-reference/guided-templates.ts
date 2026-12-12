import type { GuidedCatalog, GuidedNature, GuidedUsage } from './guided-selection.js';
import { suggestGuidedWorks } from './guided-selection.js';

/** Navigation contexts, not construction specifications or selected works. */
export const guidedBuildingTemplates = [
  { id: 'house_construction', usage: 'house', nature: 'construction', label: 'Maison neuve' },
  { id: 'house_renovation', usage: 'house', nature: 'renovation', label: 'Rénovation de maison' },
  { id: 'apartment_construction', usage: 'apartment', nature: 'construction', label: 'Appartement neuf' },
  { id: 'apartment_renovation', usage: 'apartment', nature: 'renovation', label: 'Rénovation d’appartement' },
] as const satisfies readonly { id: string; usage: GuidedUsage; nature: GuidedNature; label: string }[];

export type GuidedBuildingTemplateId = (typeof guidedBuildingTemplates)[number]['id'];

/**
 * Returns a versioned consultation of the existing reference. The catalogue
 * records work applicability by nature, but no house/apartment evidence. A
 * template must therefore never claim that its candidates are required.
 */
export function consultGuidedBuildingTemplate(catalog: GuidedCatalog, id: GuidedBuildingTemplateId) {
  const template = guidedBuildingTemplates.find(item => item.id === id);
  if (!template) throw new RangeError('Gabarit de consultation inconnu');
  const result = suggestGuidedWorks(catalog, { usage: template.usage, nature: template.nature });
  return {
    template: { ...template },
    catalogVersion: result.catalogVersion,
    contractVersion: result.contractVersion,
    state: catalog.state,
    qualification: {
      nature: 'covered_only' as const,
      usage: 'not_documented' as const,
      selection: 'explicit_confirmation_required' as const,
      reason: 'Le catalogue documente la nature des travaux, sans prouver la pertinence pour ce type de bâtiment. Chaque ouvrage et ses conditions restent à confirmer.',
    },
    groups: result.groups,
  };
}
