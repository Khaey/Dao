import type { MetadataRoute } from 'next';

/** #926 : D.A.O. s'ajoute à l'écran d'accueil du téléphone, sans magasin d'applications. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'D.A.O.', short_name: 'D.A.O.', description: 'Suivi de chantier entre Client et Artisan.', lang: 'fr', id: '/app', start_url: '/app', scope: '/',
    display: 'standalone', background_color: '#f2ece4', theme_color: '#f2ece4',
    icons: [
      { src: '/icone/dao-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icone/dao-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icone/dao-plein-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
