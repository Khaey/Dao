import type { Opening } from './planGeometry';

/** Présentation uniquement : ne modifie ni le nom source ni l’identité du document. */
export const planDisplayName = (name: string) => name.replace(/(^|[^a-z0-9])HABS(?=$|[^a-z0-9])/gi, '$1Plan relevé');

/** Numérotation visuelle par type, indépendante des identifiants et de l’ordre des données. */
export function openingLabel(openings: Opening[], index: number) {
  const type = openings[index].type;
  return `${type} ${openings.slice(0, index + 1).filter(o => o.type === type).length}`;
}
