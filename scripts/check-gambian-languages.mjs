/**
 * Does Talk's Wolof, Mandinka and Pulaar come out Gambian — English-mixed,
 * with English numbers, Gambian spelling, and nothing French, Senegalese or
 * Malian? Renders everyday sentences — the kind that pull French into Dakar
 * Wolof and Bambara into Mandinka — and sentences full of numbers, times and
 * money, through the same model and rules the live conversation uses, and
 * flags anything that would make her sound foreign to a Gambian.
 *
 *   cd functions && npm run build && cd .. && node scripts/check-gambian-languages.mjs
 *   node scripts/check-gambian-languages.mjs wolof,mandinka     # some languages only
 *   GEMINI_TEXT_MODEL=<model> node scripts/check-gambian-languages.mjs   # try another model
 *
 * People complained Talk sounded Senegalese, then that she said numbers in
 * French, then (2026-12) that her Wolof was spelled the Senegalese way, kept
 * French fillers, and that her Mandinka sounded Malian. Gambians mix ENGLISH
 * into all three languages, never French; say numbers, prices and times in
 * English; write Wolof without the Senegalese accent marks; and speak
 * Gambian Mandinka, not Bambara.
 */
import { renderInLanguage } from "./lib/talk.mjs";

const { englishNumbers } = await import("../functions/lib/functions/src/ai/spokenNumbers.js");

/** French, in any of the three: words, fillers, numbers. */
const FRENCH = [
  /\bkontin\w*/i, /\bkonfirm\w*/i, /\bmerci\b/i, /\bparce que\b/i, /\bmaintenant\b/i, /\bvraiment\b/i,
  /\bd'accord\b/i, /\ben tout cas\b/i, /\bportable\b/i, /\bt[ée]l[ée]phone\b/i, /\btelefon\b/i, /\brendez-vous\b/i,
  /\brandewu\b/i, /\bcarte\b/i, /\bl?opitaan\b/i, /\bdonc\b/i, /\bmais\b/i, /\bça va\b/i, /\bdoktoor\b/i, /\blekool\b/i,
  /\bnim[ée]ro\b/i, /\bpou?r\b/i, /\balors\b/i, /\bvoil[àa]\b/i, /\bquoi\b/i, /\ben fait\b/i, /\bc'est\b/i,
  /\bd[ée]j[àa]\b/i, /\btoujours\b/i, /\btujur\b/i, /\bpardon\b/i, /\bporobleem\b/i, /\bprobl[èe]me\b/i,
  /\bpoliso\b/i, /\bambulanso\b/i,
  // French numbers and hours.
  /\b(deux|trois|quatre|cinq|sept|huit|neuf|dix|onze|douze|quinze|vingt|trente|quarante|cinquante|soixante|cents?|mille|heures?)\b/i,
];

/** Senegalese Wolof a Gambian would not say: words, money, and the accented spelling. */
const SENEGALESE = [
  /\bd[ëe]r[ëe]m\b/i, /\bcfa\b/i, /\bfrancs?\b/i, /\bkontaan\b/i, /\bdiffisil\b/i, /\boto\b/i, /\bbiro\b/i,
  /\bfukki waxtu\b/i,
];
const SENEGALESE_SPELLING = /[àéëó]/i;

/** Bambara (Malian Manding) in what should be Gambian Mandinka. */
const MALIAN = [/\bi ni ce\b/i, /\baw ni ce\b/i, /\bi ni sogoma\b/i, /\ba ka ɲi\b/i, /\bsisan\b/i, /\bwari\b/i, /\bbaara\b/i, /[ɛɔɲ]/];
/** Wolof that has crept into Mandinka. */
const WOLOF_IN_MANDINKA = [/\bwey\b/i, /\bwaaye\b/i, /\bndax\b/i, /\bleegi\b/i, /\brekk\b/i, /\bjerejef\b/i, /\bjërëjëf\b/i];

const ALL = ["wolof", "mandinka", "pulaar"];
const LANGUAGES = process.argv[2] ? process.argv[2].split(",").filter((l) => ALL.includes(l)) : ALL;

/** [English, what must be heard in English] */
const SENTENCES = [
  ["The consultation is D200.", [/two hundred/i]],
  ["If you are in danger, call 117 for the police or 116 for an ambulance.", [/one[- ]one[- ]seven/i, /one[- ]one[- ]six/i]],
  ["Your session is at 10:00 tomorrow.", [/\bten\b/i]],
  ["Your next session is at half past two on Monday.", [/\btwo\b/i]],
  ["A longer session costs D500.", [/five hundred/i]],
  ["The first conversation lasts 8 minutes.", [/\beight\b/i]],
  ["You have 7 days to start it.", [/\bseven\b/i]],
  ["Please confirm your appointment.", []],
  ["Call me on my phone if you need me.", []],
  ["Let us continue when you are ready.", []],
  ["Okay, thank you for telling me.", []],
  ["Go to the hospital if it gets worse.", []],
  ["You can pay with Wave or your card.", []],
  ["I understand. That sounds really difficult.", []],
  ["I am happy that you came to talk today.", []],
  ["Good morning. How are you? Is everything well at home?", []],
];

/** Six at a time: fast enough, and well inside the model's rate limit. */
async function mapLimited(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: limit }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

const jobs = LANGUAGES.flatMap((language) => SENTENCES.map(([en, heard]) => ({ language, en, heard })));
const results = await mapLimited(jobs, 6, async ({ language, en, heard }) => {
  const started = Date.now();
  try {
    const said = await renderInLanguage(language, en);
    return { said, ms: Date.now() - started };
  } catch (error) {
    return { said: `(failed: ${error.message.slice(0, 120)})`, ms: Date.now() - started, failed: true };
  }
});

let flagged = 0;
let digits = 0;
let lastLanguage = "";
const times = [];
jobs.forEach(({ language, en, heard }, i) => {
  const { said, ms, failed } = results[i];
  times.push(ms);
  if (language !== lastLanguage) console.log(`\n== ${language}`);
  lastLanguage = language;
  const hits = (list) => list.filter((re) => re.test(said)).map((re) => said.match(re)[0]);
  const french = hits(FRENCH);
  const senegalese = language === "wolof" ? hits(SENEGALESE) : [];
  const spelling = language === "wolof" && SENEGALESE_SPELLING.test(said) ? said.match(/\S*[àéëó]\S*/gi) : [];
  const malian = language === "mandinka" ? hits(MALIAN) : [];
  const wolofy = language === "mandinka" ? hits(WOLOF_IN_MANDINKA) : [];
  const missing = heard.filter((re) => !re.test(said)).map((re) => re.source);
  const notes = [
    failed ? "the call failed" : "",
    french.length ? `French: ${french.join(", ")}` : "",
    senegalese.length ? `Senegalese: ${senegalese.join(", ")}` : "",
    spelling.length ? `Senegalese spelling: ${spelling.join(", ")}` : "",
    malian.length ? `Bambara/Malian: ${malian.join(", ")}` : "",
    wolofy.length ? `Wolof in Mandinka: ${wolofy.join(", ")}` : "",
    missing.length ? `no English number: ${missing.join(", ")}` : "",
  ].filter(Boolean);
  if (notes.length) flagged++;
  console.log(`${notes.length ? "FAIL" : "ok  "}  ${en}  (${(ms / 1000).toFixed(1)}s)\n      ${said}${notes.length ? `   <-- ${notes.join("; ")}` : ""}`);
  // Digits are against the rules, but never reach the voice: speak() turns
  // them into English words first. Shown so a drift is visible.
  if (/\d/.test(said)) {
    digits++;
    console.log(`      (digits — the voice hears: ${englishNumbers(said)})`);
  }
});

const total = jobs.length;
times.sort((a, b) => a - b);
const median = times[Math.floor(times.length / 2)] ?? 0;
console.log(`\nModel: ${process.env.GEMINI_TEXT_MODEL}. Median ${(median / 1000).toFixed(1)}s, slowest ${((times.at(-1) ?? 0) / 1000).toFixed(1)}s.`);
console.log(
  flagged
    ? `${flagged} of ${total} replies were not Gambian (French, Senegalese, Malian, mixed up, or a number not in English).`
    : `All ${total} replies Gambian: English numbers, Gambian spelling, nothing French, Senegalese or Malian.`,
);
if (digits) console.log(`${digits} kept digits; the voice still says them in English.`);
process.exitCode = flagged ? 1 : 0;
