/** Recherche de lieu et reconnaissance d'une position (#915). Tout se calcule sur l'appareil : aucune position n'est envoyée. */
export type Place = { governorateId: string; governorate: string; delegationId?: string; delegation?: string; localityId?: string; locality?: string; aliases?: string[] };

/** Noms INS en français et en arabe, par code de gouvernorat (2 chiffres) ou de délégation (4 chiffres). */
export type TerritoryNames = Record<string, [string, string]>;

/** Contours simplifiés par code INS de délégation : écarts successifs [x, y] en millièmes de degré. */
export type Outlines = Record<string, number[][]>;

export const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f\u064b-\u065f]/g, '').toLowerCase()
  .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim();

export const placeName = (place: Place) => place.locality ?? place.delegation ?? place.governorate;
export const placeLabel = (place: Place) => [...new Set([place.locality, place.delegation, place.governorate].filter(Boolean))].join(', ');

/** Nom exact, puis début de nom, puis début de mot ; à égalité, le lieu le plus grand d'abord. */
export function searchPlaces(places: readonly Place[], query: string, limit = 6): Place[] {
  const wanted = plain(query);
  if (wanted.length < 2) return [];
  const level = (place: Place) => place.locality ? 2 : place.delegation ? 1 : 0;
  const rank = (place: Place) => Math.min(...[placeName(place), ...(place.aliases ?? [])].map(plain).map(name =>
    name === wanted ? 0 : name.startsWith(wanted) ? 1 : ` ${name}`.includes(` ${wanted}`) ? 2 : 9));
  return places.map(place => ({ place, rank: rank(place) })).filter(entry => entry.rank < 9)
    .sort((a, b) => a.rank - b.rank || level(a.place) - level(b.place) || placeName(a.place).localeCompare(placeName(b.place), 'fr'))
    .slice(0, limit).map(entry => entry.place);
}

/**
 * Délégations absentes de la base, rattachées à leur gouvernorat s'il y est : la position donne toujours un lieu.
 * Sans `delegationId`, seul le gouvernorat est une donnée du référentiel ; le nom de la délégation reste une précision.
 */
export function missingDelegations(names: TerritoryNames, governorates: readonly Place[], known: ReadonlySet<string>): Map<string, Place> {
  const byName = new Map(governorates.map(place => [plain(place.governorate), place]));
  return new Map(Object.entries(names).flatMap(([code, [name, arabic]]): Array<[string, Place]> => {
    const parent = code.length === 4 && !known.has(code) ? byName.get(plain(names[code.slice(0, 2)]?.[0] ?? '')) : undefined;
    return parent ? [[code, { ...parent, delegation: name, aliases: [arabic] }]] : [];
  }));
}

/** Code INS de la délégation qui contient la position. Près d'un bord ou de la côte : la plus proche, à 5 km au plus. */
export function locateDelegation(outlines: Outlines, latitude: number, longitude: number): string | null {
  const x = longitude * 1000, y = latitude * 1000, squash = Math.cos(latitude * Math.PI / 180);
  let nearest: string | null = null, best = 45 ** 2;
  for (const [code, rings] of Object.entries(outlines)) for (const ring of rings) {
    let px = 0, py = 0, inside = false;
    const points: Array<[number, number]> = [];
    for (let i = 0; i < ring.length; i += 2) { px += ring[i]; py += ring[i + 1]; points.push([px, py]); }
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [ax, ay] = points[i], [bx, by] = points[j];
      if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
      const dx = (bx - ax) * squash, dy = by - ay, ox = (x - ax) * squash, oy = y - ay, length = dx * dx + dy * dy;
      const along = length ? Math.max(0, Math.min(1, (ox * dx + oy * dy) / length)) : 0;
      const distance = (ox - along * dx) ** 2 + (oy - along * dy) ** 2;
      if (distance < best) { best = distance; nearest = code; }
    }
    if (inside) return code;
  }
  return nearest;
}
