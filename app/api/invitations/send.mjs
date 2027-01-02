import { createClient } from "@supabase/supabase-js";
import { preference, translator } from "../../i18n.mjs";
import { deliver, gmailTransport, layout, mailConfigured } from "../mail.mjs";

export async function invitation(owner, language, url) {
  const code = preference(language);
  const t = await translator(code);
  const title = t("Invitation to manage a portfolio");
  const intro = t("{{owner}} invited you to manage their RentTracker portfolio.", { owner });
  const steps = t("Sign in or register with this email address. In Settings, open Shared with me and choose Accept invitation.");
  const expiry = t("Invitations expire in 7 days.");
  const action = t("Accept invitation");
  const footer = t("If you don’t recognize the sender, ignore this invitation.");
  return {
    subject: `RentTracker · ${title}`,
    text: [intro, steps, expiry, action, url, footer].join("\n\n"),
    html: layout(code, title, intro, [[expiry, [steps]]], action, url, footer, new URL(url).origin),
  };
}

export async function sendInvitation(request, env, http = fetch) {
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return new Response(null, { status: 401 });
  if (!mailConfigured(env)) return new Response(null, { status: 503 });
  try {
    const { id } = await request.json();
    if (typeof id !== "string" || !/^[a-f0-9-]{36}$/i.test(id)) return new Response(null, { status: 400 });
    const cloud = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: http },
    });
    const { data: { user } } = await cloud.auth.getUser(token);
    if (!user?.email_confirmed_at || !user.email) return new Response(null, { status: 403 });
    const { data: address } = await cloud.rpc("claim_invitation_mail", {
      sender_id: user.id, invitation_id: id,
    }).throwOnError();
    if (!address || !/^[^\s@,;<>:"\\()]+@[^\s@,;<>:"\\()]+$/.test(address) ||
        address === user.email.toLowerCase()) return new Response(null, { status: 409 });
    const link = new URL(env.RENTTRACKER_URL);
    link.searchParams.set("invitation", id);
    const message = await invitation(user.email, user.user_metadata?.language, link.href);
    // Resend drops a repeated key for 24 hours, which would swallow a second email. The claim above limits repeats.
    await deliver(env, gmailTransport(env), address, message, `invitation/${id}/${crypto.randomUUID()}`, http);
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 502 });
  }
}
