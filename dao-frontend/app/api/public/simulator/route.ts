import { createSimulatorPublicApi } from '../../../../../dao-backend/src/server/runtime';

export const dynamic = 'force-dynamic';

// Simulateur public (#601) : façade en lecture seule et demande de rapport PDF, sans compte.
export async function GET(request: Request) {
  return createSimulatorPublicApi()(request);
}

export async function POST(request: Request) {
  return createSimulatorPublicApi()(request);
}
