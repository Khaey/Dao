// #619 E5 — « Modèle de local » : un sous-lot qui contient déjà des ouvrages sert de modèle ; on le reproduit
// sous de nouveaux noms de pièces (Salle de bain 2, Salle de bain 3…). Fonction pure : lecture des noms saisis.
// Aucune quantité ni prix n'est copié (les métrés se renseignent ensuite, pièce par pièce).
export const ROOM_MODEL_MAX_ROOMS = 30;
export type RoomNames = { names: string[]; errors: string[] };

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export function parseRoomNames(text: string, existingTitles: string[]): RoomNames {
  const taken = new Set(existingTitles.map(norm));
  const names: string[] = []; const errors: string[] = [];
  for (const raw of text.split(/\r?\n|;/)) {
    const name = raw.replace(/\s+/g, ' ').trim();
    if (!name) continue;
    if (name.length < 2 || name.length > 120) { errors.push(`« ${name.slice(0, 30)} » : le nom doit avoir entre 2 et 120 caractères.`); continue; }
    if (taken.has(norm(name))) { errors.push(`« ${name} » existe déjà dans ce lot.`); continue; }
    taken.add(norm(name)); names.push(name);
  }
  if (names.length > ROOM_MODEL_MAX_ROOMS) errors.push(`${ROOM_MODEL_MAX_ROOMS} pièces au maximum à la fois.`);
  return { names: names.slice(0, ROOM_MODEL_MAX_ROOMS), errors };
}
