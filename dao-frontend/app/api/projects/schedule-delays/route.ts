import { createScheduleDelaysApi } from '../../../../../dao-backend/src/server/runtime';

export async function GET(request: Request) { return createScheduleDelaysApi(request)(request); }
export async function POST(request: Request) { return createScheduleDelaysApi(request)(request); }
