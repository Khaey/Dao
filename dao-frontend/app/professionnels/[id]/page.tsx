import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import WebProfessional from '../../../components/public/WebProfessional';
import { readWebProfessional } from '../../../lib/web-professionals';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ id: string }> };
const load = cache(readWebProfessional);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = await load((await params).id);
  if (!page) return { title: 'Professionnel — D.A.O', robots: { index: false } };
  const trades = page.trades.slice(0, 3).join(', ');
  return { title: `${page.name}${page.city ? `, ${page.city}` : ''} — D.A.O`, description: `${page.name}${trades ? ` : ${trades}` : ''}. Professionnel vérifié par D.A.O.` };
}
export default async function Page({ params }: Props) {
  const { id } = await params, page = await load(id);
  if (page === null) notFound();
  return <WebProfessional id={id} initial={page} />;
}
