import { createProjectReportShareApi } from '../../../../../dao-backend/src/server/runtime';

export async function POST(request: Request) { return createProjectReportShareApi(request)(request); }
