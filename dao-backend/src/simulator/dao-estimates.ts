/**
 * Compléments aux estimations indicatives D.A.O. du simulateur (#836).
 *
 * Coûts HT en dinars, hypothèses D.A.O. à ajuster par un professionnel (ni devis, ni relevé de marché).
 * Ils ne s'appliquent qu'aux repères de source « estimation-dao » : un prix sourcé et vérifié n'est jamais modifié.
 * Même méthode que scripts/btp_indicative_estimates.py : coût par poste, petits travaux +10 à 20 %, TVA de 19 %, fourchette.
 */
import type { BuildingUse, Condition, HouseModel, Room, Wish } from './contract.js';

const VAT = 1.19;
const range = (cost: number, step: number, margin: number): [number, number] =>
  [1 - margin, 1 + margin].map(f => Math.round(cost * VAT * f / step) * step * 1000) as [number, number];

/** Prix d'une pièce : part fixe (dépose, plomberie, électricité, appareils) et part au m² (sols, murs, meubles). */
const FIXED_ROOMS: Record<'kitchen' | 'bathroom', { reference: number } & Record<Condition, { fixed: number; perM2: number }>> = {
  kitchen: {
    reference: 10,
    refresh: { fixed: 950, perM2: 135 }, // robinetterie, électricité, réparations ; peinture, crédence, façades de meubles
    full: { fixed: 4000, perM2: 410 }, // dépose, réseaux, base de mobilier ; meubles, carrelage, peinture. Hors électroménager
  },
  bathroom: {
    reference: 5,
    refresh: { fixed: 1200, perM2: 210 }, // robinetterie, meuble vasque, joints ; peinture et carrelage partiel
    full: { fixed: 4400, perM2: 595 }, // dépose, plomberie, appareils, porte ; étanchéité, faïence, plafond
  },
};
/** Prix au m² propres aux pièces sèches et à la façade : ni cuisine ni sanitaires, contrairement au logement entier. */
const M2_ROOMS: Record<'living' | 'bedrooms' | 'facade', Record<Condition, [cost: number, step: number, margin: number]>> = {
  living: { refresh: [191 * 1.15, 10, .15], full: [511 * 1.2, 10, .15] },
  bedrooms: { refresh: [161 * 1.15, 10, .15], full: [471 * 1.2, 5, .15] },
  facade: { refresh: [31 * 1.1, 5, .2], full: [66 * 1.1, 5, .2] }, // nettoyage et peinture ; piquage, enduit et peinture
};

export function roomEstimate(room: Room, condition: Condition | null | undefined, size: number | undefined): { basis: 'unit' | 'm2'; min: number; max: number; detail: string } | null {
  if (!condition || room === 'whole') return null;
  if (room === 'kitchen' || room === 'bathroom') {
    const model = FIXED_ROOMS[room], area = size || model.reference, { fixed, perM2 } = model[condition];
    const [min, max] = range((fixed + perM2 * area) * 1.1, 250, .25);
    return { basis: 'unit', min, max, detail: `${size ? '' : 'pour environ '}${area} m²` };
  }
  const [min, max] = range(...M2_ROOMS[room][condition]);
  return { basis: 'm2', min, max, detail: '' };
}

/** Options d'une maison neuve, au forfait. La piscine utilise le prix au m² de bassin du barème. */
export const WISH_ESTIMATES: Record<Exclude<Wish, 'pool'>, { label: string; basis: string; min: number; max: number }> = (() => {
  const wish = (label: string, basis: string, cost: number) => { const [min, max] = range(cost, 250, .2); return { label, basis, min, max }; };
  return {
    garage: wish('Garage', 'garage fermé d’environ 20 m²', 20 * 650 * 1.07),
    terrace: wish('Terrasse', 'terrasse carrelée d’environ 25 m²', 25 * 135 * 1.07),
    garden: wish('Jardin', 'environ 100 m² : terre, gazon, arrosage, plantations', (100 * 35 + 800) * 1.07),
    kitchen: wish('Cuisine équipée', 'environ 10 m², hors électroménager', 5800 * 1.1),
  };
})();

/** Plain-pied : plus de fondations et de toiture par m². Deux logements : escalier, compteurs et sanitaires en plus. */
export const HOUSE_MODEL_FACTOR: Record<HouseModel, number> = { single_storey: 1.055, r1: 1, r1_flat: 1.05 };

/** À partir de 7 niveaux : structure, ascenseur et moyens de levage renforcés. Mixte : accès et sécurité séparés. */
export function buildingFactor(use: BuildingUse | null | undefined, levels: number | null | undefined) {
  const tall = (levels ?? 1) >= 7, mixed = use === 'mixed';
  const reasons = [tall ? '7 niveaux et plus' : '', mixed ? 'usages séparés' : ''].filter(Boolean);
  return { factor: (tall ? 1.08 : 1) * (mixed ? 1.03 : 1), detail: reasons.length ? `, majoré pour ${reasons.join(' et ')}` : '' };
}
/** Arrondi d'un prix unitaire à 5 dinars. */
export const unitPrice = (millimes: number, factor: number) => factor === 1 ? millimes : Math.round(millimes * factor / 5000) * 5000;
