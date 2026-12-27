import { dailyRates } from "../../rates/service.mjs";

export function GET(request) {
  return dailyRates(request, process.env);
}
