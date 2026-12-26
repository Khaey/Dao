import { Suspense } from 'react';
import PhotoJournal from '../../../../components/site-photos/PhotoJournal';

export default async function SitePhotosPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return <Suspense fallback={null}><PhotoJournal projectId={projectId} /></Suspense>;
}
