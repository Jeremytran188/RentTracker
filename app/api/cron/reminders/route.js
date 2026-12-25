import { runReminders } from "./send.mjs";

export const maxDuration = 300;

export function GET(request) {
  return runReminders(request, process.env);
}
