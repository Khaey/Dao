import { AppWindow, BrickWall, CookingPot, DraftingCompass, Droplet, Hammer, Layers, Paintbrush, Trees, Umbrella, Zap } from 'lucide-react';

/** Icône du lot selon son corps d'état (maquette 5) ; icône générique sinon. */
export const lotIcon = (title: string) => {
  const t = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/electric|courant|eclairage/.test(t)) return [Zap, '#D97706'] as const;
  if (/plomb|sanitaire|eau/.test(t)) return [Droplet, '#2563EB'] as const;
  if (/menuis|alu|fenetre|vitr/.test(t)) return [AppWindow, '#14211F'] as const;
  if (/gros|maconn|structure|beton|fondation/.test(t)) return [BrickWall, '#C1400B'] as const;
  if (/revet|peinture|carrel|enduit|finition/.test(t)) return [Paintbrush, '#7C3AED'] as const;
  if (/etude|conception|plan/.test(t)) return [DraftingCompass, '#0F766E'] as const;
  if (/toiture|etanche|couverture|enveloppe|facade|isolation/.test(t)) return [Umbrella, '#0369A1'] as const;
  if (/cuisine/.test(t)) return [CookingPot, '#B45309'] as const;
  if (/exterieur|jardin|terrasse|piscine/.test(t)) return [Trees, '#2E7D4F'] as const;
  if (/depose|demolition/.test(t)) return [Hammer, '#8A5A44'] as const;
  return [Layers, '#F26B1D'] as const;
};
