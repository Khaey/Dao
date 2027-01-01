import { createRequestApi } from '../../../../../dao-backend/src/server/runtime';

export async function GET(request: Request) {
  return createRequestApi(request).existingTeamV2(request);
}

export async function POST(request: Request) {
  return createRequestApi(request).noteExistingTeamV2(request);
}
