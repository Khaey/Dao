'use client';
import { useParams } from 'next/navigation';
import WorkContractPanel from '../../../../../components/contracts/WorkContractPanel';

export default function AwardContractPage() {
  const { awardId } = useParams<{ awardId: string }>();
  return awardId ? <WorkContractPanel awardId={awardId} /> : null;
}
