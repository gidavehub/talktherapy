/**
 * TALK's emails: one layout, built from a handful of blocks.
 *
 * Every email TALK sends — a welcome, a receipt, a decision on an
 * application — is a list of blocks poured into the same frame, so they all
 * look like the site: cream paper, the TALK logo, the arch from its "A",
 * Fraunces headlines with the last line in italic sage, Poppins text and a
 * terracotta pill for the one thing to do next.
 *
 * Written for email clients, not browsers: tables for layout, every style
 * inline, widths in pixels, nothing that needs a script or an external
 * stylesheet. Fraunces and Poppins load where a client allows web fonts
 * (Apple Mail, iOS); everywhere else falls back to Georgia and Helvetica,
 * chosen to keep the same feel. Outlook on Windows ignores rounded corners
 * and shows square ones, which is fine.
 *
 * Each email is also rendered as plain text from the same blocks, for the
 * clients and people that read that, and so spam filters see a real
 * alternative.
 *
 * Pure: no Node, no Firebase. The Cloud Functions render with it, and so does
 * scripts/preview-emails.mjs.
 *
 * Not called layout.ts: under app/, Next takes any file of that name for a
 * page layout.
 */

export const BRAND = {
  page: "#F4EADD",
  paper: "#FFFDF9",
  panel: "#FAF3EA",
  line: "#EADBC8",
  ink: "#4A3530",
  muted: "#7A6560",
  terracotta: "#C8754E",
  terracottaPale: "#F6E3D8",
  sage: "#6E8763",
  sagePale: "#E3E9DD",
  stage: "#2E221E",
} as const;

const SERIF = "'Fraunces', Georgia, 'Times New Roman', serif";
const SANS = "'Poppins', 'Helvetica Neue', Helvetica, Arial, sans-serif";

/** The colour of the arch at the top: how the news feels, at a glance. */
export type Tone = "warm" | "good" | "action" | "quiet";

const ARCH: Record<Tone, { arch: string; dot: string }> = {
  warm: { arch: BRAND.sage, dot: BRAND.terracotta },
  good: { arch: BRAND.sage, dot: BRAND.sage },
  action: { arch: BRAND.terracotta, dot: BRAND.terracotta },
  quiet: { arch: BRAND.muted, dot: BRAND.muted },
};

export type Block =
  | { kind: "text"; text: string }
  /** Label and value rows on a panel: a receipt, a session, a payout. */
  | { kind: "details"; title?: string; rows: Array<{ label: string; value: string; strong?: boolean }> }
  /** Numbered next steps. */
  | { kind: "steps"; title?: string; items: Array<{ title: string; text: string }> }
  /** Somebody's own words, quoted: what a reviewer wrote to an applicant. */
  | { kind: "quote"; from: string; text: string }
  /** A quieter aside, on a tinted panel. */
  | { kind: "note"; text: string; tone?: "sage" | "terracotta" }
  | { kind: "button"; label: string; href: string }
  /** A plain link under the button, for when the button is not shown. */
  | { kind: "link"; label: string; href: string };

/** Who it is for: it decides the footer. "former" is somebody whose account has just been deleted. */
export type Audience = "patient" | "provider" | "staff" | "anyone" | "former";

export type EmailContent = {
  subject: string;
  /** The grey line an inbox shows after the subject. */
  preheader: string;
  eyebrow: string;
  /** The headline. The last line is set in italic sage, as on the site. */
  title: string;
  accent?: string;
  tone: Tone;
  greeting?: string;
  blocks: Block[];
  /** Shown above the sign-off. Defaults to the team. */
  signOff?: string | null;
  audience: Audience;
};

export type Rendered = { subject: string; html: string; text: string };

/** Escape for HTML text and attribute values. */
export function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Text with line breaks kept, escaped. */
function paragraphs(value: string): string {
  return esc(value).replace(/\r?\n/g, "<br>");
}

// ------------------------------------------------------------------ blocks

function arch(tone: Tone): string {
  const { arch: colour, dot } = ARCH[tone];
  // The "A" of the logo: a thick arch with a dot under it. An outer cell in
  // the arch colour, an inner one in the paper colour, rounded on top.
  return `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;">
  <tr>
    <td width="64" height="74" valign="bottom" bgcolor="${colour}" style="width:64px;height:74px;padding:12px 12px 0 12px;background:${colour};border-radius:32px 32px 0 0;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="40" style="width:40px;">
        <tr>
          <td width="40" height="62" align="center" valign="bottom" bgcolor="${BRAND.paper}" style="width:40px;height:62px;background:${BRAND.paper};border-radius:20px 20px 0 0;">
            <div style="width:12px;height:12px;line-height:12px;font-size:0;border-radius:6px;background:${dot};margin:0 auto 18px auto;">&nbsp;</div>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>`;
}

function textBlock(text: string): string {
  return `<p style="margin:0 0 18px 0;font-family:${SANS};font-size:15px;line-height:1.65;color:${BRAND.ink};">${paragraphs(text)}</p>`;
}

function detailsBlock(block: Extract<Block, { kind: "details" }>): string {
  const rows = block.rows
    .map(
      (row, i) => `
    <tr>
      <td valign="top" style="padding:12px 0;${i ? `border-top:1px solid ${BRAND.line};` : ""}font-family:${SANS};font-size:13px;line-height:1.5;color:${BRAND.muted};width:42%;">${esc(row.label)}</td>
      <td valign="top" align="right" style="padding:12px 0;${i ? `border-top:1px solid ${BRAND.line};` : ""}font-family:${SANS};font-size:${row.strong ? "16px" : "14px"};line-height:1.5;color:${BRAND.ink};font-weight:${row.strong ? 600 : 500};word-break:break-word;">${paragraphs(row.value)}</td>
    </tr>`,
    )
    .join("");
  return `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:4px 0 22px 0;">
  <tr>
    <td bgcolor="${BRAND.panel}" style="background:${BRAND.panel};border-radius:20px;padding:8px 22px;">
      ${block.title ? `<p style="margin:14px 0 2px 0;font-family:${SANS};font-size:11px;letter-spacing:1.6px;text-transform:uppercase;color:${BRAND.terracotta};font-weight:600;">${esc(block.title)}</p>` : ""}
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">${rows}
      </table>
    </td>
  </tr>
</table>`;
}

function stepsBlock(block: Extract<Block, { kind: "steps" }>): string {
  const items = block.items
    .map(
      (item, i) => `
  <tr>
    <td valign="top" width="40" style="width:40px;padding:0 0 16px 0;">
      <div style="width:28px;height:28px;line-height:28px;border-radius:14px;background:${BRAND.sagePale};color:${BRAND.sage};font-family:${SANS};font-size:13px;font-weight:600;text-align:center;">${i + 1}</div>
    </td>
    <td valign="top" style="padding:3px 0 16px 0;font-family:${SANS};font-size:15px;line-height:1.6;color:${BRAND.ink};">
      <strong style="font-weight:600;">${esc(item.title)}</strong><br>
      <span style="color:${BRAND.muted};">${paragraphs(item.text)}</span>
    </td>
  </tr>`,
    )
    .join("");
  return `
${block.title ? `<p style="margin:6px 0 14px 0;font-family:${SANS};font-size:11px;letter-spacing:1.6px;text-transform:uppercase;color:${BRAND.terracotta};font-weight:600;">${esc(block.title)}</p>` : ""}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 8px 0;">${items}
</table>`;
}

function quoteBlock(block: Extract<Block, { kind: "quote" }>): string {
  return `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:4px 0 22px 0;">
  <tr>
    <td width="4" bgcolor="${BRAND.terracotta}" style="width:4px;background:${BRAND.terracotta};border-radius:2px;font-size:0;line-height:0;">&nbsp;</td>
    <td bgcolor="${BRAND.panel}" style="background:${BRAND.panel};padding:16px 20px;border-radius:0 16px 16px 0;">
      <p style="margin:0 0 6px 0;font-family:${SANS};font-size:11px;letter-spacing:1.6px;text-transform:uppercase;color:${BRAND.terracotta};font-weight:600;">${esc(block.from)}</p>
      <p style="margin:0;font-family:${SANS};font-size:15px;line-height:1.65;color:${BRAND.ink};">${paragraphs(block.text)}</p>
    </td>
  </tr>
</table>`;
}

function noteBlock(block: Extract<Block, { kind: "note" }>): string {
  const terracotta = block.tone === "terracotta";
  const bg = terracotta ? BRAND.terracottaPale : BRAND.sagePale;
  return `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:4px 0 22px 0;">
  <tr>
    <td bgcolor="${bg}" style="background:${bg};border-radius:16px;padding:14px 18px;font-family:${SANS};font-size:14px;line-height:1.6;color:${BRAND.ink};">${paragraphs(block.text)}</td>
  </tr>
</table>`;
}

function buttonBlock(block: Extract<Block, { kind: "button" }>): string {
  return `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:10px auto 26px auto;">
  <tr>
    <td align="center" bgcolor="${BRAND.terracotta}" style="background:${BRAND.terracotta};border-radius:999px;">
      <a href="${esc(block.href)}" target="_blank" style="display:inline-block;padding:15px 32px;font-family:${SANS};font-size:15px;font-weight:600;line-height:1;color:#FFFFFF;text-decoration:none;border-radius:999px;">${esc(block.label)}</a>
    </td>
  </tr>
</table>`;
}

function linkBlock(block: Extract<Block, { kind: "link" }>): string {
  return `<p style="margin:-14px 0 22px 0;text-align:center;font-family:${SANS};font-size:13px;line-height:1.6;color:${BRAND.muted};">${esc(block.label)}<br><a href="${esc(block.href)}" style="color:${BRAND.terracotta};word-break:break-all;">${esc(block.href)}</a></p>`;
}

function blockHtml(block: Block): string {
  switch (block.kind) {
    case "text":
      return textBlock(block.text);
    case "details":
      return detailsBlock(block);
    case "steps":
      return stepsBlock(block);
    case "quote":
      return quoteBlock(block);
    case "note":
      return noteBlock(block);
    case "button":
      return buttonBlock(block);
    case "link":
      return linkBlock(block);
  }
}

function blockText(block: Block): string {
  switch (block.kind) {
    case "text":
      return block.text;
    case "details":
      return [block.title?.toUpperCase(), ...block.rows.map((r) => `${r.label}: ${r.value.replace(/\n/g, ", ")}`)]
        .filter(Boolean)
        .join("\n");
    case "steps":
      return [block.title?.toUpperCase(), ...block.items.map((s, i) => `${i + 1}. ${s.title}: ${s.text}`)]
        .filter(Boolean)
        .join("\n");
    case "quote":
      return `${block.from}:\n"${block.text}"`;
    case "note":
      return block.text;
    case "button":
      return `${block.label}: ${block.href}`;
    case "link":
      return `${block.label}: ${block.href}`;
  }
}

// ------------------------------------------------------------------ frame

/** Who it is for decides the footer: why they got it, and the crisis line. */
function footer(audience: Audience, appUrl: string): { html: string; text: string } {
  const why =
    audience === "staff"
      ? "You are getting this because you are on the TALK staff."
      : audience === "anyone"
        ? "You are getting this because somebody asked for it with this email address. If it was not you, you can ignore it."
        : audience === "former"
          ? "You are getting this because your TALK account was deleted. We will not email you again."
          : "You are getting this because you have a TALK account.";
  // Anyone who may be getting help from TALK hears the numbers in every
  // email, as they do from TALK itself. Staff and providers know them.
  const crisis = audience === "patient" || audience === "anyone" || audience === "former";
  const crisisLine = "If you are in danger right now, call 117 for the police or 116 for an ambulance.";
  const links = [
    { label: "Help", href: `${appUrl}/support` },
    { label: "Privacy", href: `${appUrl}/privacy` },
    ...(audience === "anyone" || audience === "former"
      ? []
      : [{ label: "Notifications", href: `${appUrl}/settings/notifications` }]),
  ];
  const html = `
<tr>
  <td align="center" style="padding:28px 24px 8px 24px;">
    <p style="margin:0 0 14px 0;font-family:${SANS};font-size:10px;letter-spacing:2.4px;text-transform:uppercase;color:${BRAND.sage};font-weight:600;">Listen &bull; Support &bull; Heal &bull; Grow</p>
    ${crisis ? `<p style="margin:0 0 14px 0;font-family:${SANS};font-size:13px;line-height:1.6;color:${BRAND.ink};font-weight:500;">${esc(crisisLine)}</p>` : ""}
    <p style="margin:0 0 10px 0;font-family:${SANS};font-size:12px;line-height:1.6;color:${BRAND.muted};">${esc(why)} Reply to this email if you need us.</p>
    <p style="margin:0 0 6px 0;font-family:${SANS};font-size:12px;line-height:1.6;color:${BRAND.muted};">${links
      .map((l) => `<a href="${esc(l.href)}" style="color:${BRAND.muted};text-decoration:underline;">${esc(l.label)}</a>`)
      .join(" &nbsp;&middot;&nbsp; ")}</p>
    <p style="margin:0;font-family:${SANS};font-size:12px;line-height:1.6;color:${BRAND.muted};">TALK &middot; The Gambia &middot; <a href="${esc(appUrl)}" style="color:${BRAND.muted};text-decoration:none;">talktherapy.gm</a></p>
  </td>
</tr>`;
  const text = [
    "LISTEN • SUPPORT • HEAL • GROW",
    crisis ? crisisLine : null,
    `${why} Reply to this email if you need us.`,
    links.map((l) => `${l.label}: ${l.href}`).join("\n"),
    "TALK · The Gambia · talktherapy.gm",
  ]
    .filter(Boolean)
    .join("\n\n");
  return { html, text };
}

/** Invisible padding after the preheader, so an inbox does not run on into the body. */
const PREHEADER_PAD = "&#847;&zwnj;&nbsp;".repeat(60);

export function renderEmail(content: EmailContent, appUrl: string): Rendered {
  const base = appUrl.replace(/\/+$/, "");
  const signOff = content.signOff === undefined ? "With care,\nThe TALK team" : content.signOff;
  const foot = footer(content.audience, base);

  const html = `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light">
<title>${esc(content.subject)}</title>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,500;1,9..144,500&amp;family=Poppins:wght@400;500;600&amp;display=swap" rel="stylesheet">
<style>
  body { margin:0; padding:0; background:${BRAND.page}; -webkit-text-size-adjust:100%; }
  table { border-collapse:collapse; }
  img { border:0; outline:none; text-decoration:none; display:block; }
  a { color:${BRAND.terracotta}; }
  @media (max-width: 620px) {
    .card { border-radius:22px !important; }
    .pad { padding-left:24px !important; padding-right:24px !important; }
    .title { font-size:29px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:${BRAND.page};">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:${BRAND.page};">${esc(content.preheader)}${PREHEADER_PAD}</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="${BRAND.page}" style="background:${BRAND.page};">
  <tr>
    <td align="center" style="padding:28px 10px 36px 10px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" style="width:100%;max-width:600px;">
        <tr>
          <td align="center" style="padding:6px 0 22px 0;">
            <a href="${esc(base)}" target="_blank" style="text-decoration:none;"><img src="${esc(base)}/brand/logo.png" width="132" height="55" alt="TALK" style="width:132px;height:55px;margin:0 auto;font-family:${SERIF};font-size:28px;color:${BRAND.ink};"></a>
          </td>
        </tr>
        <tr>
          <td class="card" bgcolor="${BRAND.paper}" style="background:${BRAND.paper};border-radius:28px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
              <tr>
                <td class="pad" align="center" style="padding:40px 48px 6px 48px;">
                  ${arch(content.tone)}
                  <p style="margin:24px 0 10px 0;font-family:${SANS};font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${BRAND.terracotta};font-weight:600;">${esc(content.eyebrow)}</p>
                  <h1 class="title" style="margin:0 0 26px 0;font-family:${SERIF};font-size:34px;line-height:1.15;font-weight:500;color:${BRAND.ink};letter-spacing:-0.3px;">${esc(content.title)}${
                    content.accent
                      ? `<br><em style="font-style:italic;color:${BRAND.sage};font-weight:500;">${esc(content.accent)}</em>`
                      : ""
                  }</h1>
                </td>
              </tr>
              <tr>
                <td class="pad" style="padding:0 48px 22px 48px;">
                  ${content.greeting ? textBlock(content.greeting) : ""}
                  ${content.blocks.map(blockHtml).join("\n")}
                  ${
                    signOff
                      ? `<p style="margin:8px 0 18px 0;font-family:${SANS};font-size:15px;line-height:1.65;color:${BRAND.ink};">${paragraphs(signOff)}</p>`
                      : ""
                  }
                </td>
              </tr>
            </table>
          </td>
        </tr>${foot.html}
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;

  const text = [
    content.eyebrow.toUpperCase(),
    [content.title, content.accent].filter(Boolean).join(" "),
    content.greeting,
    ...content.blocks.map(blockText),
    signOff,
    "—",
    foot.text,
  ]
    .filter((part): part is string => Boolean(part))
    .join("\n\n");

  return { subject: content.subject, html, text };
}
