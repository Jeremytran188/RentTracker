import { remindersConfigured } from "./config.mjs";

export function GET() {
  return Response.json({ available: remindersConfigured(process.env) });
}
