import { SupplyList } from '../../../../components/supply/BuyerPages';

export default async function Page({ params }: { params: Promise<{ projectId: string }> }) { return <SupplyList projectId={(await params).projectId} />; }
