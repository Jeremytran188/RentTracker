import { lookup } from "./service.mjs";

export function GET(request) {
  return lookup(request, process.env);
}
