// Informations légales affichées sur /mentions-legales, /conditions et /confidentialite (#848).
// Une valeur null s'affiche « à compléter » et la mise en ligne sur dao.tn est refusée (ops/prod/guard-target.mjs).
export const legal: {
  publisher: string | null; legalForm: string | null; registration: string | null; address: string | null;
  phone: string | null; email: string | null;
  inpdpDeclaration: string | null; inpdpTransfer: string | null;
  accountRetention: string | null; simulationRetention: string | null; dataRegion: string | null; court: string | null;
  approvedOn: string | null;
} = {
  publisher: 'LOGIC-LAB SUARL', legalForm: 'Société unipersonnelle à responsabilité limitée (SUARL)',
  registration: '711557/Y', address: 'Chatt Errommen, 4022 Akouda, Sousse, Tunisie',
  phone: '+216 93 290 429', email: 'contact@logiclab.fr',
  // Tenir ces deux lignes exactes : ne jamais annoncer un dépôt ou un accord qui n'a pas eu lieu (#861).
  inpdpDeclaration: 'dossier en préparation, pas encore déposé', inpdpTransfer: 'demande en préparation, pas encore déposée',
  // Aucune suppression automatique n'existe : l'effacement se fait sur demande.
  accountRetention: 'tant que le compte est ouvert, puis effacement sur demande, sauf les éléments d’un chantier partagé qui servent de preuve aux autres participants',
  simulationRetention: 'jusqu’à votre demande d’effacement',
  dataRegion: 'Paris (France)', court: 'celui de Sousse',
  approvedOn: '25 décembre 2026',
};
export const legalComplete = Object.values(legal).every(Boolean);
