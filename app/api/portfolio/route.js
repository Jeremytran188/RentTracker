import { portfolioResponse } from "./service.mjs";

export function GET(request) {
  return portfolioResponse(request, process.env);
}
