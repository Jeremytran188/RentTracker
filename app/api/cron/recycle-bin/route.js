import { purge } from "./purge.mjs";

export function GET(request) {
  return purge(request, process.env);
}
