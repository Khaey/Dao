import { createSiteVisitsAdminApi } from '../../../../../dao-backend/src/server/runtime';

// Visites et comptes récents : Admin D.A.O. uniquement, revérifié en base.
export async function GET(request: Request) {
  return createSiteVisitsAdminApi(request)(request);
}
