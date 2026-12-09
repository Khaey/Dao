import { createSimulatorAdminApi } from '../../../../../dao-backend/src/server/runtime';

// Barème du simulateur (#601) : Admin D.A.O. uniquement, revérifié en base.
export async function GET(request: Request) {
  return createSimulatorAdminApi(request)(request);
}

export async function POST(request: Request) {
  return createSimulatorAdminApi(request)(request);
}
