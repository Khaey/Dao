import { SupplierRequestPage } from '../../../../../components/supplier/SupplierRequests';

export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <SupplierRequestPage requestId={(await params).id} />; }
