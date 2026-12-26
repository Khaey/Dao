import { createSubscriptionsApi } from '../../../../../dao-backend/src/server/runtime';

export async function GET(request: Request) { return createSubscriptionsApi(request, 'admin')(request); }
export async function POST(request: Request) { return createSubscriptionsApi(request, 'admin')(request); }
