/**
 * Écrans de droite à gauche (arabe, #922) : « gauche / droite » devient « début / fin de ligne ».
 * En français, début = gauche : rendu, ordre et poids des règles restent les mêmes. En arabe, le navigateur retourne tout seul.
 * `postcss-rtlcss`, placé après, ne traite plus que ce qui n'a pas d'équivalent logique (dégradés, ombres) et `text-align`, dont la valeur `start` recentrerait les en-têtes de tableau.
 */
const names = {
  left: 'inset-inline-start', right: 'inset-inline-end',
  'border-top-left-radius': 'border-start-start-radius', 'border-top-right-radius': 'border-start-end-radius',
  'border-bottom-left-radius': 'border-end-start-radius', 'border-bottom-right-radius': 'border-end-end-radius',
};
for (const [side, logical] of [['left', 'start'], ['right', 'end']]) {
  for (const box of ['margin', 'padding']) names[`${box}-${side}`] = `${box}-inline-${logical}`;
  for (const part of ['', '-width', '-color', '-style']) names[`border-${side}${part}`] = `border-inline-${logical}${part}`;
}
const plugin = () => ({
  postcssPlugin: 'logical-sides',
  Once(root) {
    root.walkDecls(decl => {
      const name = names[decl.prop];
      if (!name) return;
      // `left: 50%` accompagne un recentrage par translation : il reste au milieu dans les deux sens.
      if ((decl.prop === 'left' || decl.prop === 'right') && decl.value === '50%') return;
      decl.prop = name;
    });
  },
});
plugin.postcss = true;
module.exports = plugin;
