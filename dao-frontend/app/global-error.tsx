'use client';

import './globals.css';
import ErrorPage from './error';

// Dernier recours, quand la mise en page racine elle-même échoue.
export default function GlobalError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <html lang="fr"><body><ErrorPage {...props} /></body></html>;
}
