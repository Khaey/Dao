import { createTechnicalControlsApi } from '../../../../../dao-backend/src/server/runtime';
export async function GET(request: Request) { return createTechnicalControlsApi(request)(request); }
export async function POST(request: Request) { return createTechnicalControlsApi(request)(request); }
