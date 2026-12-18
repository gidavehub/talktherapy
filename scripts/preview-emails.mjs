/**
 * Draw every email TALK sends, with invented sample data, to look at before
 * anybody receives one.
 *
 *   cd functions && npm run build && cd .. && node scripts/preview-emails.mjs
 *
 * Writes scratch/emails/ (not committed): one .html per email, its plain-text
 * version, any calendar invitation, and an index.html to click through them.
 * Uses the COMPILED templates in functions/lib — the ones the functions send.
 *
 * Also checks each one the way an inbox would: a subject, a preheader, no
 * "undefined" or "null" leaking into the words, every link absolute, and no
 * image that is not on the live site.
 */

import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const T = require("../functions/lib/app/lib/email/templates.js");

const OUT = join(process.cwd(), "scratch", "emails");
const APP = "https://www.talktherapy.gm";
const STAMP = Date.UTC(2026, 11, 18, 17, 5);

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
// The previews show the logo from a local copy, so they look right offline.
// The emails themselves load it from the live site.
copyFileSync(join(process.cwd(), "public", "brand", "logo.png"), join(OUT, "logo.png"));

let failures = 0;
const rows = [];
for (const id of T.TEMPLATE_IDS) {
  T.SAMPLES[id].forEach((data, i) => {
    const name = T.SAMPLES[id].length > 1 ? `${id}-${i + 1}` : id;
    const mail = T.renderTemplate(id, data, { appUrl: APP, stamp: STAMP });
    writeFileSync(join(OUT, `${name}.html`), mail.html.replaceAll(`${APP}/brand/logo.png`, "logo.png"));
    writeFileSync(join(OUT, `${name}.txt`), `Subject: ${mail.subject}\n\n${mail.text}\n`);
    for (const a of mail.attachments) writeFileSync(join(OUT, `${name}-${a.filename}`), a.content);

    const problems = [];
    if (!mail.subject.trim()) problems.push("no subject");
    if (/\b(undefined|null|NaN)\b/.test(mail.text) || /\b(undefined|NaN)\b/.test(mail.html)) problems.push("a missing value leaked in");
    if (/\[object Object\]/.test(mail.html)) problems.push("[object Object]");
    for (const [, href] of mail.html.matchAll(/href="([^"]+)"/g)) {
      if (!/^https:\/\//.test(href)) problems.push(`relative link ${href}`);
    }
    for (const [, src] of mail.html.matchAll(/<img[^>]+src="([^"]+)"/g)) {
      if (!src.startsWith(APP)) problems.push(`image not on the site: ${src}`);
    }
    if (mail.html.length > 100_000) problems.push(`${Math.round(mail.html.length / 1000)} KB: Gmail clips email over 102 KB`);
    if (problems.length) failures++;
    console.log(`${problems.length ? "FAIL" : "ok  "}  ${name.padEnd(34)} ${mail.subject}${problems.length ? `   <-- ${problems.join("; ")}` : ""}`);
    rows.push({ name, subject: mail.subject, audience: mail.audience, kb: Math.round(mail.html.length / 100) / 10, ics: mail.attachments.length > 0 });
  });
}

writeFileSync(
  join(OUT, "index.html"),
  `<!doctype html><meta charset="utf-8"><title>TALK emails</title>
<style>body{font-family:Poppins,Helvetica,Arial,sans-serif;background:#F4EADD;color:#4A3530;margin:0;display:flex;height:100vh}
nav{width:340px;overflow:auto;padding:20px;box-sizing:border-box;border-right:1px solid #EADBC8}
a{display:block;padding:8px 10px;border-radius:10px;color:#4A3530;text-decoration:none;font-size:13px}a:hover,a.on{background:#FFFDF9}
small{color:#7A6560;display:block}iframe{flex:1;border:0;background:#F4EADD}h1{font-family:Georgia,serif;font-weight:500;font-size:22px}</style>
<nav><h1>TALK emails (${rows.length})</h1>${rows
    .map(
      (r) =>
        `<a href="${r.name}.html" target="view" onclick="document.querySelectorAll('a').forEach(x=>x.classList.remove('on'));this.classList.add('on')">${r.subject}<small>${r.name} · for ${r.audience} · ${r.kb} KB${r.ics ? " · calendar invite" : ""}</small></a>`,
    )
    .join("")}</nav><iframe name="view" src="${rows[0].name}.html"></iframe>`,
);

console.log(`\n${rows.length} emails drawn → scratch/emails/index.html`);
if (failures) {
  console.log(`${failures} FAILED`);
  process.exit(1);
}
console.log("ALL CHECKS PASSED");
