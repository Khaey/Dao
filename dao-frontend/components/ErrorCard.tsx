'use client';

import { useEffect } from 'react';
import { isMissingFile } from '../lib/page-recovery';
import { Button, Card } from './ui';

export type ErrorProps = { error: Error & { digest?: string }; reset: () => void };

// Sans page d'erreur, un incident d'affichage laisse un écran blanc avec un message en anglais.
export default function ErrorCard({ error, reset, homeHref = '/', homeLabel = 'Retour à l’accueil' }: ErrorProps & { homeHref?: string; homeLabel?: string }) {
  // Fichier disparu après une mise en ligne : la page se recharge seule, une fois par version.
  useEffect(() => { console.error(error); if (isMissingFile(error)) window.daoReload?.(); }, [error]);
  return <Card className="mx-auto w-full max-w-md" data-testid="app-error">
    <p className="text-sm font-semibold text-teal">D.A.O</p>
    <h1 className="mt-2 text-3xl font-bold tracking-tight">Cet écran n’a pas pu s’afficher</h1>
    <p role="alert" className="mt-4 text-sm leading-relaxed text-ink/70">Une erreur est survenue. Réessayez. Si elle revient, rechargez la page ou revenez en arrière.</p>
    <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2">
      <Button className="min-h-11 px-5" onClick={() => isMissingFile(error) ? window.location.reload() : reset()}>Réessayer</Button>
      {/* Navigation complète : repart d'un état propre après l'erreur. */}
      <a href={homeHref} className="inline-flex min-h-11 items-center text-sm font-semibold text-teal hover:underline">{homeLabel}</a>
    </div>
  </Card>;
}
