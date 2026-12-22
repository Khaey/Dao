import { createLotPaymentsApi } from '../../../../../dao-backend/src/server/runtime';

export async function GET(request: Request) { return createLotPaymentsApi(request)(request); }
export async function POST(request: Request) { return createLotPaymentsApi(request)(request); }
