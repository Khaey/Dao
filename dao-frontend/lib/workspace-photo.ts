// Photos par défaut des DAO (aucune photo propre au chantier aujourd'hui) : plusieurs vues par type de travaux,
// choisies d'après l'identifiant pour qu'un même DAO garde toujours la même image.
const PHOTOS: Record<string, readonly string[]> = {
  construction: ['r1loc', 'construire', 'terrasse', 'plainpied', 'hero'],
  renovation: ['renover', 'cuisine', 'sejour', 'maison'],
  extension: ['agrandir', 'etage', 'veranda'],
  repair: ['sdb', 'moderniser'],
  other: ['chantier', 'analyse', 'construire', 'renover', 'agrandir'],
};

export function workspacePhoto(projectType: string | null | undefined, id: string): string {
  const photos = PHOTOS[projectType ?? ''] ?? PHOTOS.other;
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return `/simulateur/${photos[hash % photos.length]}.webp`;
}
