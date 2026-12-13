import { createSiteQuantityEvidenceApi } from '../../../../../../dao-backend/src/server/runtime';

export async function GET(request: Request) {
  return createSiteQuantityEvidenceApi(request)(request);
}

export async function POST(request: Request) {
  return createSiteQuantityEvidenceApi(request)(request);
}
