import { createLotReceptionsApi } from '../../../../../dao-backend/src/server/runtime';

export async function GET(request: Request) { return createLotReceptionsApi(request)(request); }
export async function POST(request: Request) { return createLotReceptionsApi(request)(request); }
