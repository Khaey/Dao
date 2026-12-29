import { createPhoneAlertsApi } from '../../../../dao-backend/src/server/runtime';
export async function GET(request: Request) { return createPhoneAlertsApi(request)(request); }
export async function POST(request: Request) { return createPhoneAlertsApi(request)(request); }
export async function DELETE(request: Request) { return createPhoneAlertsApi(request)(request); }
export async function PATCH(request: Request) { return createPhoneAlertsApi(request)(request); }
