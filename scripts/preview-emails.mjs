// Produce a standalone gallery with example data and inert buttons. No network requests.
import { readFile, writeFile } from "node:fs/promises";
import { emails } from "./auth-emails.mjs";
import { layout } from "../app/api/mail.mjs";
import { invitation } from "../app/api/invitations/send.mjs";
import { languages } from "../app/i18n.mjs";

const logo = await readFile(new URL("../public/rent-tracker-house.png", import.meta.url), "base64");
const site = "https://example.org";
const galleries = [];
for (const code of Object.keys(languages)) {
  const cards = Object.values(emails).map(copy => {
    const [title, body, action, footer] = copy[code];
    return layout(code, title, body.replace("{{ .NewEmail }}", "alex@example.org"), [], action, site, footer);
  });
  cards.push((await invitation("owner@example.org", code, site)).html);
  const content = cards.map(html => html.match(/<body[^>]*>([\s\S]*)<\/body>/)[1]
    .replace(site + "/rent-tracker-house.png", "data:image/png;base64," + logo)
    .replace(/ href="[^"]+"/g, "")).join("");
  galleries.push(`<section lang="${code}" ${code === "en" ? "" : "hidden"}>${content}</section>`);
}

await writeFile(new URL("./email-preview.html", import.meta.url), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Rent Tracker · Email previews</title>
<style>
body{background:#f5f7f7;color:#182e32;font:16px Arial,sans-serif;max-width:1140px;margin:auto}
header{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;padding:24px 16px 0}
header strong{display:block;font-size:22px;margin-bottom:5px}small{color:#506368}
select{background:white;color:#096e5c;font:inherit;padding:10px;border:1px solid #cbd6d4;border-radius:9px}
section:not([hidden]){display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,480px),1fr));align-items:start}
section>table{table-layout:fixed}
</style></head>
<body><header><div><strong>Rent Tracker emails</strong><small>Offline preview · Sample addresses and inactive buttons</small></div>
<select aria-label="Language" onchange="for(const gallery of document.querySelectorAll('section')) gallery.hidden = gallery.lang !== this.value">
${Object.entries(languages).map(([code, value]) => `<option value="${code}">${value.name}</option>`).join("")}
</select></header>${galleries.join("")}</body></html>`);
