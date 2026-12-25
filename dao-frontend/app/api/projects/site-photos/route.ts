import { createSitePhotosApi } from '../../../../../dao-backend/src/server/runtime';
export async function GET(request: Request) { return createSitePhotosApi(request)(request); }
export async function POST(request: Request) { return createSitePhotosApi(request)(request); }
