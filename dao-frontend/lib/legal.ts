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
  inpdpDeclaration: null, inpdpTransfer: null,
  accountRetention: null, simulationRetention: null, dataRegion: 'Paris (France)', court: null,
  approvedOn: null,
};
export const legalComplete = Object.values(legal).every(Boolean);
