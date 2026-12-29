import { createSupplyInvitationsApi } from '../../../../../dao-backend/src/server/runtime';
export async function POST(request: Request) { return createSupplyInvitationsApi(request)(request); }
