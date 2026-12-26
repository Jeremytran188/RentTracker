import test from "node:test";
import assert from "node:assert/strict";
import { sendInvitation } from "../app/api/invitations/send.mjs";

test("invitation uses the verified sender and database recipient only", async () => {
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co", SUPABASE_SECRET_KEY: "secret",
    RESEND_API_KEY: "key", REMINDER_FROM: "app@example.org", RENTTRACKER_URL: "https://example.org/",
  };
  const id = "11111111-1111-1111-1111-111111111111";
  const request = () => new Request(env.RENTTRACKER_URL, {
    method: "POST", headers: { Authorization: "Bearer test" },
    body: JSON.stringify({ id, email: "ignored@example.org" }),
  });
  let recipient = "manager@example.org";
  const messages = [];
  const http = async (url, options) => {
    const path = new URL(url).pathname;
    if (path === "/auth/v1/user") return Response.json({
      id: "owner", email: "a&b@example.org", email_confirmed_at: "2026-01-01",
    });
    if (path.endsWith("/claim_invitation_mail")) {
      assert.deepEqual(JSON.parse(options.body), { sender_id: "owner", invitation_id: id });
      return Response.json(recipient);
    }
    messages.push(JSON.parse(options.body));
    return Response.json({ id });
  };
  assert.equal((await sendInvitation(new Request(env.RENTTRACKER_URL), env, http)).status, 401);
  assert.equal((await sendInvitation(request(), env, http)).status, 204);
  recipient = null;
  assert.equal((await sendInvitation(request(), env, http)).status, 409);
  assert.equal(messages.length, 1);
  assert.deepEqual(messages[0].to, ["manager@example.org"]);
  assert.match(messages[0].html, /a&amp;b@example.org/);
  const link = env.RENTTRACKER_URL + "?invitation=" + id;
  assert.ok(messages[0].html.includes('href="' + link + '">Accept invitation'));
  assert.ok(messages[0].text.includes(link));
  assert.match(messages[0].text, /Accept invitation/);
});
