'use client';

import ErrorCard, { type ErrorProps } from '../../components/ErrorCard';

// Dans l'espace connecté, le menu reste utilisable : seule la zone de contenu est remplacée.
export default function WorkspaceError(props: ErrorProps) {
  return <div className="py-10"><ErrorCard {...props} homeHref="/app" homeLabel="Tableau de bord" /></div>;
}
