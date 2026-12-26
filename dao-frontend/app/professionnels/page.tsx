import type { Metadata } from 'next';
import WebProfessionals from '../../components/public/WebProfessionals';
import { readWebProfessionals } from '../../lib/web-professionals';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Trouver un professionnel du bâtiment en Tunisie — D.A.O', description: 'Artisans et entreprises vérifiés par D.A.O. : métiers, zones, réalisations et avis de vrais clients.' };
export default async function Page() { return <WebProfessionals initial={await readWebProfessionals() ?? undefined} />; }
