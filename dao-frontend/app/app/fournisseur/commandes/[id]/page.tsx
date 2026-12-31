import { SupplierOrder } from '../../../../../components/supplier/SupplierRequests';

export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <SupplierOrder orderId={(await params).id} />; }
