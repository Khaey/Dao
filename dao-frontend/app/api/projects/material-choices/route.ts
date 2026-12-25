import { createMaterialChoicesApi } from '../../../../../dao-backend/src/server/runtime';

export async function GET(request: Request) { return createMaterialChoicesApi(request)(request); }
export async function POST(request: Request) { return createMaterialChoicesApi(request)(request); }
