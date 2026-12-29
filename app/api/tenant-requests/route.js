import { tenantResponse } from "./service.mjs";

export function POST(request) {
  return tenantResponse(request, process.env);
}
