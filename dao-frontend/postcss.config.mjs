// Affichage de droite à gauche (arabe) : voir postcss-logical-sides.cjs. Les règles françaises ne changent pas de rendu.
export default { plugins: { tailwindcss: {}, './postcss-logical-sides.cjs': {}, 'postcss-rtlcss': { mode: 'override', processUrls: false }, autoprefixer: {} } };
