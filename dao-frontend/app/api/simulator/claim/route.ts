import { createSimulatorClaimApi } from '../../../../../dao-backend/src/server/runtime';

// Reprise d'une simulation après inscription (#601) : JWT obligatoire.
export async function POST(request: Request) {
  return createSimulatorClaimApi(request)(request);
}
