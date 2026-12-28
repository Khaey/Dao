import { createCommissionApi } from '../../../../../dao-backend/src/server/runtime';

export async function GET(request: Request) { return createCommissionApi(request)(request); }
export async function POST(request: Request) { return createCommissionApi(request)(request); }
