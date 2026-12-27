/** Page comptée dans « Visites » ; null = jamais comptée (équipe D.A.O., liens privés, cadre de la démonstration). */
export function visitPage(pathname: string): string | null {
  if (/^\/(app\/dao|invite|rapport|demo\/runtime)(\/|$)/.test(pathname)) return null;
  if (pathname === '/') return 'accueil';
  if (/^\/app(\/|$)/.test(pathname)) return 'espace';
  if (pathname.startsWith('/simulateur')) return 'simulateur';
  if (pathname.startsWith('/demo')) return 'demonstration';
  if (pathname.startsWith('/professionnels')) return 'professionnels';
  if (pathname === '/auth/register') return 'inscription';
  if (pathname === '/auth/login') return 'connexion';
  return 'autres';
}
