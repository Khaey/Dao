// Lien des e-mails de compte : il part de l'adresse du site, puis rejoint la vérification Supabase, inchangée.
// Un lien vers un autre domaine que celui de l'expéditeur pousse les messageries à classer l'e-mail en indésirable.
const types = new Set(['signup', 'invite', 'recovery', 'magiclink', 'email_change']);

export function verificationUrl(query: URLSearchParams, supabaseUrl: string | undefined): string | null {
  const token = query.get('token_hash') ?? '', type = query.get('type') ?? '', redirectTo = query.get('redirect_to');
  if (!supabaseUrl || !/^[\w-]{16,200}$/.test(token) || !types.has(type)) return null;
  const target = new URL('/auth/v1/verify', supabaseUrl);
  target.searchParams.set('token', token);
  target.searchParams.set('type', type);
  // Supabase refuse lui-même toute adresse de retour absente de sa liste autorisée.
  if (redirectTo) target.searchParams.set('redirect_to', redirectTo);
  return target.href;
}
