import { scheduledPush } from "../../push/service.mjs";

export function GET(request) {
  return scheduledPush(request, process.env);
}
