import test from "node:test";
import assert from "node:assert/strict";
import { sendInvitation } from "../app/api/invitations/send.mjs";
import { deliver, gmailTransport, mailConfigured } from "../app/api/mail.mjs";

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
  const messages = [], keys = [];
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
    keys.push(new Headers(options.headers).get("Idempotency-Key"));
    return Response.json({ id });
  };
  assert.equal((await sendInvitation(new Request(env.RENTTRACKER_URL), env, http)).status, 401);
  assert.equal((await sendInvitation(request(), { ...env, RESEND_API_KEY: "" }, () => assert.fail("Unexpected network request"))).status, 503);
  assert.equal((await sendInvitation(request(), env, http)).status, 204);
  assert.equal((await sendInvitation(request(), env, http)).status, 204);
  assert.notEqual(keys[0], keys[1]); // Resend ignores a repeated key.
  recipient = null;
  assert.equal((await sendInvitation(request(), env, http)).status, 409);
  assert.equal(messages.length, 2);
  assert.deepEqual(messages[0].to, ["manager@example.org"]);
  assert.match(messages[0].html, /a&amp;b@example.org/);
  const link = env.RENTTRACKER_URL + "?invitation=" + id;
  assert.ok(messages[0].html.includes('href="' + link + '">Accept invitation'));
  assert.ok(messages[0].text.includes(link));
  assert.match(messages[0].text, /Accept invitation/);
});

test("Gmail sends from its own address and needs a complete app password", async () => {
  const env = { NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co", SUPABASE_SECRET_KEY: "secret",
    RENTTRACKER_URL: "https://example.org/", GMAIL_USER: "sender@gmail.com", GMAIL_APP_PASSWORD: "abcd efgh ijkl mnop" };
  assert.equal(mailConfigured(env), true);
  assert.equal(mailConfigured({ ...env, GMAIL_APP_PASSWORD: "abcd" }), false);
  const sent = [];
  const gmail = gmailTransport(env, options => {
    assert.deepEqual([options.service, options.auth.pass], ["gmail", "abcdefghijklmnop"]);
    return { sendMail: async message => sent.push(message) };
  });
  await deliver(env, gmail, "manager@example.org", { subject: "Invitation" }, "key", () => assert.fail("Gmail doesn't use Resend"));
  assert.deepEqual([sent[0].from.address, sent[0].to.address, sent[0].subject], [env.GMAIL_USER, "manager@example.org", "Invitation"]);
});
