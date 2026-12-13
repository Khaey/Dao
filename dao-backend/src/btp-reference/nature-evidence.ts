import type { BtpProjectType } from './contract.js';

// #614: one interpretation of the *published* nature evidence across guided,
// assistant and public simulator. This is a conservative intersection of the
// catalogue lot/sub-lot/work scopes, NOT a house/apartment usage classifier.
const NATURES: readonly BtpProjectType[] = ['construction','renovation','extension','repair','other'];

export function publishedNatureCovered(nature: BtpProjectType, ...levels: readonly BtpProjectType[][]): boolean {
  return NATURES.includes(nature) && levels.length === 3 &&
    levels.every(types => Array.isArray(types) && types.includes(nature));
}

/** A work cannot inherit a project nature missing at any published ancestor. */
export function publishedNatureIntersection(...levels: readonly BtpProjectType[][]): BtpProjectType[] {
  return NATURES.filter(nature => publishedNatureCovered(nature, ...levels));
}
