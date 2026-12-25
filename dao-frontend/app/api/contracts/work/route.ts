import { createWorkContractsApi } from '../../../../../dao-backend/src/server/runtime';

export async function GET(request: Request) { return createWorkContractsApi(request)(request); }
export async function POST(request: Request) { return createWorkContractsApi(request)(request); }
