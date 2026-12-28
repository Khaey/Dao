import { createVisitApi } from '../../../../../dao-backend/src/server/runtime';

export const dynamic = 'force-dynamic';

// Visites anonymes : sans compte, sans cookie ; seuls des totaux par jour sont enregistrés.
export async function POST(request: Request) {
  return createVisitApi()(request);
}
