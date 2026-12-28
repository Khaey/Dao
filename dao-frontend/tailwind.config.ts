import type { Config } from 'tailwindcss';
import plugin from 'tailwindcss/plugin';
// Identité du deck (#612) : sable, encre et orange. Le jeton historique `teal` reste le nom de la couleur
// d'action (texte, boutons) mais vaut l'orange foncé lisible (5,1:1 sur blanc) ; `clay` = orange de marque
// lisible en texte (4,5:1) ; `vif` = orange du deck réservé au décor (barres, points), jamais au texte.
export default { content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'], theme: { extend: {
  colors: { ink:'#101b1a', sand:'#f2ece4', clay:'#c2560f', teal:'#b84e0b', tealdark:'#943e08', night:'#101b1a', vif:'#f26b1d', line:'#e3dace',
    // Thème « Deck » (maquette 5, #619) : valeurs mesurées, à utiliser partout au lieu de couleurs en dur.
    deck: { card:'#fbf8f4', line:'#e7ded2', open:'#FFE9D6', closed:'#F6ECE0', arc:'#D9731F', amber:'#E8A317', green:'#2E9E6B', brick:'#C1400B', bolt:'#D97706', water:'#2563EB', paint:'#7C3AED' } },
  borderRadius: { control:'6px', card:'8px', panel:'12px', xl:'10px', '2xl':'12px', '3xl':'14px', chip:'8px', field:'10px', pill:'7px', tile:'14px' },
  // Arrivée d'une carte et barre qui se remplit ; à employer avec `motion-safe:`.
  keyframes: { rise: { from: { opacity:'0', transform:'translateY(14px)' } }, drop: { from: { opacity:'0', transform:'translateY(-10px)' } }, fill: { from: { width:'0' } } },
  animation: { rise:'rise .45s ease-out backwards', drop:'drop .45s ease-out backwards', fill:'fill .9s cubic-bezier(.2,.8,.2,1) .15s backwards' },
} }, plugins: [
  // Écran peu haut (portable 768 px, zoom Windows) : resserrer sans changer la mise en page.
  plugin(({ addVariant }) => addVariant('short', '@media (max-height: 700px)')),
] } satisfies Config;
