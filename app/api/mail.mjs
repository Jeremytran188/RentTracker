import nodemailer from "nodemailer";

export function mailConfigured(env) {
  const provider = env.GMAIL_USER || env.GMAIL_APP_PASSWORD
    ? /^[^\s@,;<>]+@gmail\.com$/i.test(env.GMAIL_USER) &&
      env.GMAIL_APP_PASSWORD?.replace(/\s/g, "").length === 16
    : env.RESEND_API_KEY && env.REMINDER_FROM;
  return Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.SUPABASE_SECRET_KEY &&
    provider &&
    URL.canParse(env.RENTTRACKER_URL) && new URL(env.RENTTRACKER_URL).protocol === "https:");
}

export function gmailTransport(env, createTransport = nodemailer.createTransport) {
  return env.GMAIL_USER && createTransport({
    service: "gmail",
    auth: { user: env.GMAIL_USER, pass: env.GMAIL_APP_PASSWORD.replace(/\s/g, "") },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
  });
}

export async function deliver(env, gmail, email, message, key, http = fetch) {
  if (gmail) return gmail.sendMail({
    from: { name: "RentTracker", address: env.GMAIL_USER },
    to: { address: email, name: "" },
    ...message,
  });
  const result = await http("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body: JSON.stringify({ from: env.REMINDER_FROM, to: [email], ...message }),
    signal: AbortSignal.timeout(10000),
  });
  if (!result.ok || !(await result.json()).id) throw Error("Email request failed");
}

const escape = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;").replaceAll('"', "&quot;");

// Two triangles form the roof. The first wrapper advances only 4px so the
// inset triangle cuts out the center without negative margins or positioning.
const house = `<div aria-hidden="true" style="width:30px;font-size:0;line-height:0">
            <div style="height:4px">
              <div style="width:0;height:0;border-left:15px solid transparent;border-right:15px solid transparent;border-bottom:12px solid #52d6bb"></div>
            </div>
            <div style="margin-left:3px;width:0;height:0;border-left:12px solid transparent;border-right:12px solid transparent;border-bottom:8px solid #102f32"></div>
            <div style="border:3px solid #52d6bb;border-top:0;border-radius:0 0 4px 4px;padding:4px 6px 0">
              <div style="height:8px;border:3px solid #52d6bb;border-bottom:0;border-radius:3px 3px 0 0"></div>
            </div>
          </div>`;

// "by Jeremy" is a background so that a blocked picture leaves the plain logo and no broken image.
// The shorthand is the only form that sizes it in every Gmail account.
const signature = site => `background:#102f32 url('${escape(site)}/email-signature.png') 126px 22px/72px 52px no-repeat`;

export function layout(code, title, subtitle, sections, action, url, footer, site) {
  const button = action ? `
    <table role="presentation" cellspacing="0" cellpadding="0" style="margin-top:24px">
      <tr><td bgcolor="#096e5c" style="border-radius:9px">
        <a style="display:block;padding:13px 20px;color:#ffffff;font:bold 16px/22px Arial,sans-serif;text-decoration:none" href="${escape(url)}">${escape(action)}</a>
      </td></tr>
    </table>` : "";
  return `<!doctype html>
<html lang="${escape(code)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escape(title)} · RentTracker</title>
</head>
<body style="margin:0;background:#f5f7f7">
<table role="presentation" cellspacing="0" cellpadding="0" width="100%" bgcolor="#f5f7f7">
<tr><td align="center" style="padding:28px 12px">
  <table role="presentation" cellspacing="0" cellpadding="0" width="100%" bgcolor="#ffffff" style="max-width:540px;border:1px solid #e1e7e6;border-radius:16px;text-align:left;table-layout:fixed">
    <tr><td bgcolor="#102f32" style="${signature(site)};padding:20px 24px 28px;border-radius:15px 15px 0 0;color:#ffffff;font:bold 22px/30px Arial,sans-serif;letter-spacing:-0.8px">
      <table role="presentation" cellspacing="0" cellpadding="0"><tr>
        <td width="30" valign="middle" align="left">${house}</td>
        <td style="padding-left:8px;color:#ffffff;font:bold 22px/30px Arial,sans-serif;letter-spacing:-0.8px">RentTracker</td>
      </tr></table>
    </td></tr>
    <tr><td style="padding:28px 24px;overflow-wrap:anywhere;word-break:break-word;font:16px/25px Arial,sans-serif;color:#40575d">
      <h1 style="margin:0 0 12px;color:#182e32;font:bold 25px/32px Arial,sans-serif;letter-spacing:-0.5px">${escape(title)}</h1>
      <p style="margin:0">${escape(subtitle)}</p>
      ${sections.map(([label, rows]) => `<div style="margin-top:20px;padding:14px 16px;background:#f0f8f6;border-left:3px solid #096e5c;border-radius:6px;font-size:15px;line-height:23px">
        <strong style="color:#096e5c">${escape(label)}</strong>
        ${rows.map(row => `<p style="margin:4px 0 0">${escape(row)}</p>`).join("")}
      </div>`).join("")}${button}
    </td></tr>
    <tr><td style="border-top:1px solid #e1e7e6;padding:18px 24px;font:14px/21px Arial,sans-serif;color:#506368">${escape(footer)}</td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
}
