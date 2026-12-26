import nodemailer from "nodemailer";

export function gmailTransport(env, createTransport = nodemailer.createTransport) {
  return env.GMAIL_USER && createTransport({
    service: "gmail",
    auth: { user: env.GMAIL_USER, pass: env.GMAIL_APP_PASSWORD.replace(/\s/g, "") },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
  });
}

export async function deliver(env, gmail, email, message, key, http = fetch) {
  if (gmail) return gmail.sendMail({
    from: { name: "Rent Tracker", address: env.GMAIL_USER },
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

export function layout(code, title, subtitle, sections, action, url, footer) {
  return `<!doctype html><html lang="${code}"><body style="margin:0;background:#f5f7f7;color:#182e32;font:16px/1.5 Arial,sans-serif">
  <div style="max-width:540px;margin:20px auto;background:white;border:1px solid #e1e7e6;border-radius:16px;padding:24px">
  <strong style="color:#096e5c">Rent Tracker</strong>
  <h1 style="font-size:25px;margin:14px 0 0">${escape(title)}</h1>
  <p style="margin:4px 0 20px;color:#506368">${escape(subtitle)}</p>
  ${sections.map(([label, rows, color = "#096e5c"]) => `
    <div style="border-left:4px solid ${color};padding:12px 16px;background:#f5f7f7;margin-bottom:12px">
    <strong style="color:${color}">${escape(label)}</strong>
    ${rows.map(row => `<div>${escape(row)}</div>`).join("")}</div>`).join("")}
  <a style="display:inline-block;background:#096e5c;color:white;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:8px;margin:10px 0" href="${escape(url)}">${escape(action)} →</a>
  <p style="font-size:13px;color:#506368">${escape(footer)}</p></div></body></html>`;
}
