'use client';

import { useParams, useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** #619 E1 : l'ancien écran des métrés est intégré à « Ouvrages et quantités » (onglet « Métrés et budget »). */
export default function ProjectTakeoffsPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  useEffect(() => { router.replace(`/app/projects/${id}/ouvrages?vue=metres`); }, [id, router]);
  return <p role="status" className="text-sm text-ink/70">Ouverture des ouvrages et quantités…</p>;
}
