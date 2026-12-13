import type { Config } from 'tailwindcss';
// Identité du deck (#612) : sable, encre et orange. Le jeton historique `teal` reste le nom de la couleur
// d'action (texte, boutons) mais vaut l'orange foncé lisible (5,1:1 sur blanc) ; `clay` = orange de marque
// lisible en texte (4,5:1) ; `vif` = orange du deck réservé au décor (barres, points), jamais au texte.
export default { content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'], theme: { extend: {
  colors: { ink:'#101b1a', sand:'#f2ece4', clay:'#c2560f', teal:'#b84e0b', tealdark:'#943e08', night:'#101b1a', vif:'#f26b1d', line:'#e3dace' },
  borderRadius: { control:'6px', card:'8px', panel:'12px', xl:'10px', '2xl':'12px', '3xl':'14px' },
} }, plugins: [] } satisfies Config;
