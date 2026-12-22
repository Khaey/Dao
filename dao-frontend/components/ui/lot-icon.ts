import { AppWindow, BrickWall, Droplet, Layers, Paintbrush, Zap } from 'lucide-react';

/** Icône du lot selon son corps d'état (maquette 5) ; icône générique sinon. */
export const lotIcon = (title: string) => {
  const t = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/electric|courant|eclairage/.test(t)) return [Zap, '#D97706'] as const;
  if (/plomb|sanitaire|eau/.test(t)) return [Droplet, '#2563EB'] as const;
  if (/menuis|alu|fenetre|vitr/.test(t)) return [AppWindow, '#14211F'] as const;
  if (/gros|maconn|structure|beton|fondation/.test(t)) return [BrickWall, '#C1400B'] as const;
  if (/revet|peinture|carrel|enduit|finition/.test(t)) return [Paintbrush, '#7C3AED'] as const;
  return [Layers, '#F26B1D'] as const;
};
