import { Suspense } from 'react';
import { SupplyAsk } from '../../../../../components/supply/BuyerPages';

export default async function Page({ params }: { params: Promise<{ projectId: string }> }) { return <Suspense fallback={null}><SupplyAsk projectId={(await params).projectId} /></Suspense>; }
