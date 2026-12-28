import { configured, manage } from "./service.mjs";

export function GET() {
  return Response.json({ publicKey: configured(process.env) ? process.env.VAPID_PUBLIC_KEY : null },
    { headers: { "Cache-Control": "no-store" } });
}

export function POST(request) {
  return manage(request, process.env);
}
