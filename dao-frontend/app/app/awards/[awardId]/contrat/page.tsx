'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import WorkContractPanel from '../../../../../components/contracts/WorkContractPanel';

export default function AwardContractPage() {
  const { awardId } = useParams<{ awardId: string }>();
  return <section className="mx-auto w-full max-w-7xl space-y-3">
    <Link href="/app/contracts" className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-teal"><ArrowLeft aria-hidden="true" size={16} />Mes contrats</Link>
    {awardId && <WorkContractPanel awardId={awardId} />}
  </section>;
}
