import Link from 'next/link';
import { Card } from '../components/ui';

export const metadata = { title: 'Page introuvable — D.A.O' };

// Remplace la page 404 de Next.js, en anglais et hors du thème.
export default function NotFound() {
  return <main className="flex min-h-screen items-center justify-center px-5 py-8">
    <Card className="w-full max-w-md">
      <p className="text-sm font-semibold text-teal">D.A.O</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight">Page introuvable</h1>
      <p className="mt-4 text-sm leading-relaxed text-ink/70">Cette adresse n’existe pas ou n’est plus disponible.</p>
      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2">
        <Link href="/" className="inline-flex min-h-11 items-center rounded-control bg-teal px-5 text-sm font-semibold text-white transition hover:bg-tealdark">Retour à l’accueil</Link>
        <Link href="/app" className="inline-flex min-h-11 items-center text-sm font-semibold text-teal hover:underline">Mon espace</Link>
      </div>
    </Card>
  </main>;
}
