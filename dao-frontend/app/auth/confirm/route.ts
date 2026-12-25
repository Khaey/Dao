import { verificationUrl } from '../../../lib/email-link';

export function GET(request: Request) {
  const target = verificationUrl(new URL(request.url).searchParams, process.env.NEXT_PUBLIC_SUPABASE_URL);
  // Le jeton est à usage unique : ni cache, ni adresse transmise à la page suivante.
  return new Response(null, { status: 302, headers: { Location: target ?? '/auth/login', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
}
