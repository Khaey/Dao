import { SupplyCompare } from '../../../../../../components/supply/BuyerPages';

export default async function Page({ params }: { params: Promise<{ projectId: string; id: string }> }) { const { projectId, id } = await params; return <SupplyCompare projectId={projectId} requestId={id} />; }
