import { createSiteProofsApi } from '../../../../../dao-backend/src/server/runtime';

export async function GET(request: Request) {
  return createSiteProofsApi(request)(request);
}
