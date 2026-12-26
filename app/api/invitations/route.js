import { sendInvitation } from "./send.mjs";

export function POST(request) {
  return sendInvitation(request, process.env);
}
