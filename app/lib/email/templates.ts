/**
 * Every email TALK sends, and the words in it.
 *
 * Each template takes the facts of one event (a name, an amount, a time) and
 * returns the content the layout draws. Nothing here reads a database or
 * sends anything: functions/src/email.ts decides when an email is due and
 * sends it, and scripts/preview-emails.mjs draws every one with SAMPLES so
 * they can be looked at before anybody receives them.
 *
 * What an email may carry. An inbox is less private than the app: it is
 * shared, forwarded, read over a shoulder, kept for years. So no email ever
 * carries anything somebody told TALK or a provider, and a provider's email
 * names the person who booked by first name only. Subjects say what the
 * email is about without saying more than they need to.
 *
 * Times are The Gambia's (Africa/Banjul, GMT all year), written out the way
 * the app writes them, never left to the reader's own time zone.
 */

import { AI_ENTITLEMENT_VALID_MS, AI_TIERS, type AiTierId } from "../models";
import { PLATFORM_FEE_RATE, formatDalasi, providerPayoutMinor } from "../money";
import { renderEmail, type Block, type EmailContent, type Rendered } from "./frame";

export const TIME_ZONE = "Africa/Banjul";

// ------------------------------------------------------------------ the data

export type Role = "patient" | "provider";

export type MailData = {
  welcome_patient: { name: string | null };
  welcome_provider: { name: string | null };
  application_received: { name: string | null };
  application_resubmitted: { name: string | null };
  application_in_review: { name: string | null };
  application_changes_requested: { name: string | null; message: string };
  application_approved: { name: string | null };
  application_rejected: { name: string | null; message: string };
  provider_suspended: { name: string | null; message: string };
  provider_reinstated: { name: string | null };
  staff_new_application: { applicant: string; uid: string; resubmitted: boolean };
  receipt_talk: { name: string | null; tier: AiTierId; amountMinor: number; paidAt: number; reference: string };
  session_confirmed: {
    name: string | null;
    providerName: string;
    providerId: string;
    bookingId: string;
    startsAt: number;
    endsAt: number;
    amountMinor: number;
    reference: string | null;
  };
  session_booked_provider: {
    name: string | null;
    patientName: string | null;
    bookingId: string;
    startsAt: number;
    endsAt: number;
    amountMinor: number;
  };
  session_reminder: {
    name: string | null;
    role: Role;
    withName: string | null;
    bookingId: string;
    startsAt: number;
    endsAt: number;
    lead: "day" | "hour";
  };
  session_cancelled: {
    name: string | null;
    role: Role;
    withName: string | null;
    providerId: string;
    startsAt: number;
    endsAt: number;
    /** Who cancelled it, from where this email's reader stands. */
    cancelledBy: "you" | "them" | "staff";
    paidMinor: number;
  };
  staff_paid_cancellation: { bookingId: string; startsAt: number; amountMinor: number; cancelledBy: Role | "staff" };
  payout_sent: {
    name: string | null;
    amountMinor: number;
    network: string;
    accountHint: string;
    sessions: number;
    sentAt: number;
    reference: string;
  };
  payout_failed: { name: string | null; amountMinor: number; reason: string | null };
  payout_reversed: { name: string | null; amountMinor: number };
  password_reset: { link: string };
  account_deleted: { name: string | null };
};

export type TemplateId = keyof MailData;

export const TEMPLATE_IDS = [
  "welcome_patient",
  "welcome_provider",
  "application_received",
  "application_resubmitted",
  "application_in_review",
  "application_changes_requested",
  "application_approved",
  "application_rejected",
  "provider_suspended",
  "provider_reinstated",
  "staff_new_application",
  "receipt_talk",
  "session_confirmed",
  "session_booked_provider",
  "session_reminder",
  "session_cancelled",
  "staff_paid_cancellation",
  "payout_sent",
  "payout_failed",
  "payout_reversed",
  "password_reset",
  "account_deleted",
] as const satisfies readonly TemplateId[];

export function isTemplateId(value: unknown): value is TemplateId {
  return typeof value === "string" && (TEMPLATE_IDS as readonly string[]).includes(value);
}

// ------------------------------------------------------------------ wording

/** "Fatou" from "Fatou Jallow"; null from nothing. */
export function firstName(name: string | null | undefined): string | null {
  const first = (name ?? "").trim().split(/\s+/)[0];
  return first ? first.slice(0, 40) : null;
}

const hello = (name: string | null) => (firstName(name) ? `Hello ${firstName(name)},` : "Hello,");

function format(ms: number, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, ...options }).format(new Date(ms));
}

/** "10:00" */
export const timeOf = (ms: number) => format(ms, { hour: "2-digit", minute: "2-digit", hour12: false });
/** "Tuesday 22 December" */
export const dayOf = (ms: number) => format(ms, { weekday: "long", day: "numeric", month: "long" });
/** "Tue 22 Dec" */
export const shortDayOf = (ms: number) => format(ms, { weekday: "short", day: "numeric", month: "short" });
/** "18 December 2026" */
export const dateOf = (ms: number) => format(ms, { day: "numeric", month: "long", year: "numeric" });
/** "18 December 2026, 17:05" */
export const dateTimeOf = (ms: number) => `${dateOf(ms)}, ${timeOf(ms)}`;

/** "Tuesday 22 December\n10:00 to 10:30 GMT" — The Gambia keeps GMT all year. */
export function slotOf(startsAt: number, endsAt: number): string {
  return `${dayOf(startsAt)}\n${timeOf(startsAt)} to ${timeOf(endsAt)} GMT`;
}

const feePercent = `${Math.round(PLATFORM_FEE_RATE * 100)}%`;

// ----------------------------------------------------------------- templates

type Ctx = { appUrl: string };
type Template<K extends TemplateId> = (data: MailData[K], ctx: Ctx) => EmailContent;

const APPLICATION_STEPS: Block = {
  kind: "steps",
  title: "What happens next",
  items: [
    { title: "We review it", text: "We read your application and check your documents." },
    {
      title: "We may ask for changes",
      text: "If anything is missing or unclear, we tell you exactly what, and you can fix it and send it back.",
    },
    { title: "You hear from us", text: "As soon as we decide, you get an email and a notification in TALK." },
  ],
};

const TEMPLATES: { [K in TemplateId]: Template<K> } = {
  welcome_patient: (d, { appUrl }) => {
    const first = AI_TIERS.initial;
    return {
      audience: "patient",
      subject: "Welcome to TALK",
      preheader: "Choose a provider yourself, or talk it through with TALK first. It is up to you.",
      eyebrow: "Welcome",
      title: firstName(d.name) ? `Welcome, ${firstName(d.name)}.` : "Welcome to TALK.",
      accent: "We are glad you are here.",
      tone: "warm",
      blocks: [
        {
          kind: "text",
          text: "TALK is a safe place to say what is on your mind, and to find the right person to help you, in English, Wolof, Mandinka or Pulaar.",
        },
        {
          kind: "steps",
          title: "Two ways to begin",
          items: [
            {
              title: "Choose a provider yourself",
              text: "Every provider on TALK has been checked by our team. Read about them, send a message, or book a session straight away.",
            },
            {
              title: "Or talk to TALK first",
              text: `A conversation of up to ${first.durationSec / 60} minutes, for ${formatDalasi(first.amountMinor)}. Say what is going on, in your own words and your own language, and TALK suggests who fits you.`,
            },
            {
              title: "Book a session",
              text: "Pick a time that suits you, and pay for it in TALK with Wave or your card.",
            },
          ],
        },
        { kind: "button", label: "Find a provider", href: `${appUrl}/providers` },
        { kind: "link", label: "Or begin with TALK:", href: `${appUrl}/talk` },
        {
          kind: "note",
          text: "If you talk to TALK, she asks first whether she may keep what you say. The provider you choose sees only a short summary of it, never the whole conversation.",
        },
      ],
    };
  },

  welcome_provider: (d, { appUrl }) => ({
    audience: "provider",
    subject: "Welcome to TALK: your application starts here",
    preheader: "Fill in your application, add your documents, and we will review it.",
    eyebrow: "For providers",
    title: firstName(d.name) ? `Welcome, ${firstName(d.name)}.` : "Welcome to TALK.",
    accent: "Thank you for joining us.",
    tone: "warm",
    blocks: [
      {
        kind: "text",
        text: "TALK connects people in The Gambia with providers who can help them. Before a profile goes live we check every provider's training and documents, so the people who find you can trust you.",
      },
      {
        kind: "steps",
        title: "Your application",
        items: [
          {
            title: "Fill in each step",
            text: "About you, your training, your practice, your hours and your fee. Your progress is saved as you go.",
          },
          { title: "Add your documents", text: "Your ID, your certificates and licence, and a clear photo of you." },
          { title: "Send it to us", text: "We review every application, usually within three working days." },
        ],
      },
      { kind: "button", label: "Continue your application", href: `${appUrl}/apply` },
      {
        kind: "note",
        text: `You set your own fee. TALK keeps ${feePercent} of each session to run the platform, and the rest is yours, sent to your mobile money wallet.`,
      },
    ],
  }),

  application_received: (d, { appUrl }) => ({
    audience: "provider",
    subject: "We have received your application",
    preheader: "A member of our team will review it, usually within three working days.",
    eyebrow: "Application received",
    title: firstName(d.name) ? `Thank you, ${firstName(d.name)}.` : "Thank you.",
    accent: "Your application is with us.",
    tone: "good",
    blocks: [
      {
        kind: "text",
        text: "We have received your application to join TALK as a provider. A member of our team will now check it, usually within three working days. There is nothing more you need to do for now.",
      },
      APPLICATION_STEPS,
      { kind: "button", label: "See your application", href: `${appUrl}/apply/status` },
      {
        kind: "note",
        text: "Turn on notifications in TALK, under Settings, to hear the moment anything changes.",
      },
    ],
  }),

  application_resubmitted: (d, { appUrl }) => ({
    audience: "provider",
    subject: "We have received your changes",
    preheader: "We will look at your application again, usually within three working days.",
    eyebrow: "Changes received",
    title: firstName(d.name) ? `Thank you, ${firstName(d.name)}.` : "Thank you.",
    accent: "Your changes are with us.",
    tone: "good",
    blocks: [
      {
        kind: "text",
        text: "You have sent your application back with the changes we asked for. We will look at it again, usually within three working days, and tell you as soon as we decide.",
      },
      { kind: "button", label: "See your application", href: `${appUrl}/apply/status` },
    ],
  }),

  application_in_review: (d, { appUrl }) => ({
    audience: "provider",
    subject: "Your application is being reviewed",
    preheader: "A member of our team has started checking it.",
    eyebrow: "In review",
    title: "Your application",
    accent: "is being reviewed.",
    tone: "warm",
    greeting: hello(d.name),
    blocks: [
      {
        kind: "text",
        text: "A member of our team has started checking your application and your documents. There is nothing you need to do. We will email you as soon as we decide.",
      },
      { kind: "button", label: "See your application", href: `${appUrl}/apply/status` },
    ],
  }),

  application_changes_requested: (d, { appUrl }) => ({
    audience: "provider",
    subject: "Your application needs a few changes",
    preheader: "Make the changes and send it back, and we will look at it again.",
    eyebrow: "Changes requested",
    title: "A few changes, please,",
    accent: "and you are nearly there.",
    tone: "action",
    greeting: hello(d.name),
    blocks: [
      {
        kind: "text",
        text: "Thank you for your application. Before we can approve it, we need you to change a few things. This is what our reviewer wrote:",
      },
      { kind: "quote", from: "From our review team", text: d.message },
      {
        kind: "text",
        text: "Open your application, make the changes, and send it back. We will look at it again as soon as you do.",
      },
      { kind: "button", label: "Make the changes", href: `${appUrl}/apply` },
    ],
  }),

  application_approved: (d, { appUrl }) => ({
    audience: "provider",
    subject: "You are approved: welcome to TALK",
    preheader: "Your profile is live, and people can book the hours you gave us.",
    eyebrow: "Approved",
    title: firstName(d.name) ? `Congratulations, ${firstName(d.name)}.` : "Congratulations.",
    accent: "You are a TALK provider.",
    tone: "good",
    blocks: [
      {
        kind: "text",
        text: "Your application has been approved. Your profile is now live, so people looking for help can find you and book the hours you gave us.",
      },
      {
        kind: "steps",
        title: "Before your first session",
        items: [
          { title: "Check your hours", text: "Make sure the times people can book over the next two weeks are right for you." },
          {
            title: "Check where your money goes",
            text: `People pay for sessions in TALK. Your share, after TALK's ${feePercent}, goes to the wallet you gave us.`,
          },
          { title: "Turn on notifications", text: "So you know the moment somebody books you." },
        ],
      },
      { kind: "button", label: "Check your hours", href: `${appUrl}/pro/availability` },
      { kind: "note", text: "Thank you for helping people in The Gambia get support. We are glad to have you." },
    ],
  }),

  application_rejected: (d, { appUrl }) => ({
    audience: "provider",
    subject: "About your application to TALK",
    preheader: "Our decision on your application.",
    eyebrow: "Your application",
    title: "About your application",
    tone: "quiet",
    greeting: hello(d.name),
    blocks: [
      {
        kind: "text",
        text: "Thank you for applying to join TALK as a provider, and for the time you gave it. We are sorry, but we cannot approve your application. This is what our reviewer wrote:",
      },
      { kind: "quote", from: "From our review team", text: d.message },
      {
        kind: "text",
        text: "If you have a question about this decision, reply to this email and a member of our team will answer you.",
      },
      { kind: "link", label: "Your application:", href: `${appUrl}/apply/status` },
    ],
  }),

  provider_suspended: (d, { appUrl }) => ({
    audience: "provider",
    subject: "Your TALK profile has been paused",
    preheader: "People cannot find or book you for now.",
    eyebrow: "Profile paused",
    title: "Your profile",
    accent: "has been paused.",
    tone: "quiet",
    greeting: hello(d.name),
    blocks: [
      {
        kind: "text",
        text: "We have paused your profile on TALK, so people cannot find or book you for now. This is what our team wrote:",
      },
      { kind: "quote", from: "From the TALK team", text: d.message },
      { kind: "text", text: "Reply to this email if you have a question, or would like to talk about it." },
      { kind: "link", label: "Your account:", href: `${appUrl}/apply/status` },
    ],
  }),

  provider_reinstated: (d, { appUrl }) => ({
    audience: "provider",
    subject: "Your TALK profile is live again",
    preheader: "People can find and book you again.",
    eyebrow: "Live again",
    title: firstName(d.name) ? `Welcome back, ${firstName(d.name)}.` : "Welcome back.",
    accent: "Your profile is live again.",
    tone: "good",
    blocks: [
      {
        kind: "text",
        text: "People can find and book you on TALK again. Take a moment to check that your hours are still right.",
      },
      { kind: "button", label: "Check your hours", href: `${appUrl}/pro/availability` },
    ],
  }),

  staff_new_application: (d, { appUrl }) => ({
    audience: "staff",
    subject: d.resubmitted
      ? `Application sent back with changes: ${d.applicant}`
      : `New provider application: ${d.applicant}`,
    preheader: d.resubmitted ? `${d.applicant} has made the changes asked for.` : `${d.applicant} has applied to join TALK.`,
    eyebrow: "For staff",
    title: d.resubmitted ? "An application" : "A new application",
    accent: d.resubmitted ? "is back with changes." : "is waiting for review.",
    tone: "action",
    blocks: [
      {
        kind: "text",
        text: d.resubmitted
          ? `${d.applicant} has made the changes we asked for and sent their application back.`
          : `${d.applicant} has applied to join TALK as a provider.`,
      },
      { kind: "text", text: "Applicants are told we usually decide within three working days." },
      { kind: "button", label: "Review it", href: `${appUrl}/admin/providers/${encodeURIComponent(d.uid)}` },
    ],
    signOff: null,
  }),

  receipt_talk: (d, { appUrl }) => {
    const tier = AI_TIERS[d.tier];
    return {
      audience: "patient",
      subject: "Your TALK receipt",
      preheader: `${formatDalasi(d.amountMinor)} paid. Your conversation is ready whenever you are.`,
      eyebrow: "Receipt",
      title: firstName(d.name) ? `Thank you, ${firstName(d.name)}.` : "Thank you.",
      accent: "Your payment went through.",
      tone: "good",
      blocks: [
        {
          kind: "details",
          title: "Receipt",
          rows: [
            { label: "For", value: tier.label },
            { label: "Length", value: `Up to ${tier.durationSec / 60} minutes` },
            { label: "Paid on", value: dateTimeOf(d.paidAt) },
            { label: "Paid through", value: "Modem Pay" },
            { label: "Reference", value: d.reference },
            { label: "Amount paid", value: formatDalasi(d.amountMinor), strong: true },
          ],
        },
        {
          kind: "text",
          text: `Your conversation is ready whenever you are. Start it by ${dateOf(d.paidAt + AI_ENTITLEMENT_VALID_MS)}; the minutes only begin when you do.`,
        },
        { kind: "button", label: "Start your conversation", href: `${appUrl}/talk` },
        {
          kind: "note",
          text: "Find a quiet place where you can talk freely. You can speak in English, Wolof, Mandinka or Pulaar.",
        },
      ],
    };
  },

  session_confirmed: (d, { appUrl }) => ({
    audience: "patient",
    subject: `Your session with ${d.providerName} is booked`,
    preheader: `${dayOf(d.startsAt)} at ${timeOf(d.startsAt)}. We have added a calendar invitation.`,
    eyebrow: "Session booked",
    title: firstName(d.name) ? `You are booked in, ${firstName(d.name)}.` : "You are booked in.",
    accent: `See you ${shortDayOf(d.startsAt)}.`,
    tone: "good",
    blocks: [
      {
        kind: "details",
        title: "Your session",
        rows: [
          { label: "With", value: d.providerName },
          { label: "When", value: slotOf(d.startsAt, d.endsAt) },
          ...(d.reference ? [{ label: "Reference", value: d.reference }] : []),
          ...(d.amountMinor > 0 ? [{ label: "Amount paid", value: formatDalasi(d.amountMinor), strong: true }] : []),
        ],
      },
      {
        kind: "text",
        text: `When it is time, open TALK and join from your sessions. You can message ${d.providerName} before then if there is anything they should know.`,
      },
      { kind: "button", label: "See your session", href: `${appUrl}/sessions` },
      { kind: "note", text: "A calendar invitation is attached, so you can add the session to your phone's calendar." },
    ],
  }),

  session_booked_provider: (d, { appUrl }) => ({
    audience: "provider",
    subject: `New session booked: ${shortDayOf(d.startsAt)}, ${timeOf(d.startsAt)}`,
    preheader: `${firstName(d.patientName) ?? "Somebody"} has booked and paid for a session with you.`,
    eyebrow: "New booking",
    title: "A new session",
    accent: "is booked with you.",
    tone: "good",
    greeting: hello(d.name),
    blocks: [
      {
        kind: "details",
        title: "The session",
        rows: [
          { label: "With", value: firstName(d.patientName) ?? "A TALK member" },
          { label: "When", value: slotOf(d.startsAt, d.endsAt) },
          ...(d.amountMinor > 0
            ? [
                { label: "Session fee", value: formatDalasi(d.amountMinor) },
                { label: "Your share", value: formatDalasi(providerPayoutMinor(d.amountMinor)), strong: true },
              ]
            : []),
        ],
      },
      {
        kind: "text",
        text: "It has been paid for. You will find it in your sessions, where you can message them before you meet.",
      },
      { kind: "button", label: "See your sessions", href: `${appUrl}/sessions` },
      { kind: "note", text: "A calendar invitation is attached, so you can add the session to your calendar." },
    ],
  }),

  session_reminder: (d, { appUrl }) => {
    const soon = d.lead === "hour";
    const withName = d.role === "patient" ? d.withName : firstName(d.withName);
    return {
      audience: d.role,
      subject: soon
        ? `Your TALK session starts at ${timeOf(d.startsAt)}`
        : `Reminder: your TALK session tomorrow at ${timeOf(d.startsAt)}`,
      preheader: `${withName ? `With ${withName}, ` : ""}${dayOf(d.startsAt)} at ${timeOf(d.startsAt)}.`,
      eyebrow: "Reminder",
      title: soon ? "Your session starts soon," : "Your session is tomorrow,",
      accent: `at ${timeOf(d.startsAt)}.`,
      tone: "warm",
      greeting: hello(d.name),
      blocks: [
        {
          kind: "details",
          rows: [
            ...(withName ? [{ label: "With", value: withName }] : []),
            { label: "When", value: slotOf(d.startsAt, d.endsAt) },
          ],
        },
        {
          kind: "text",
          text: soon
            ? "Open TALK a few minutes early and join from your sessions."
            : d.role === "patient"
              ? "Find a quiet, private place where you can talk freely, and make sure your phone is charged."
              : "The person you are seeing is expecting you. If anything changes, message them in TALK.",
        },
        { kind: "button", label: soon ? "Open your sessions" : "See your session", href: `${appUrl}/sessions` },
      ],
    };
  },

  session_cancelled: (d, { appUrl }) => {
    const withName = d.role === "patient" ? d.withName : firstName(d.withName);
    const who = withName ?? (d.role === "patient" ? "Your provider" : "The person who booked");
    const intro =
      d.cancelledBy === "you"
        ? "You cancelled your session. This is to confirm it."
        : d.cancelledBy === "staff"
          ? "Our team has cancelled this session. We are sorry for the change; reply to this email if you would like to know more."
          : d.role === "patient"
            ? `${who} has cancelled your session. We are sorry for the change.`
            : `${who} has cancelled their session with you. The time is open for booking again.`;
    const money =
      d.role === "patient" && d.paidMinor > 0
        ? `You had paid ${formatDalasi(d.paidMinor)} for this session. Our team has been told, and will be in touch with you about it.`
        : null;
    return {
      audience: d.role,
      subject: `Your TALK session on ${shortDayOf(d.startsAt)} is cancelled`,
      preheader: intro,
      eyebrow: "Cancelled",
      title: "Your session",
      accent: "is cancelled.",
      tone: "quiet",
      greeting: hello(d.name),
      blocks: [
        { kind: "text", text: intro },
        {
          kind: "details",
          rows: [
            ...(withName ? [{ label: "With", value: withName }] : []),
            { label: "Was", value: slotOf(d.startsAt, d.endsAt) },
          ],
        },
        ...(money ? [{ kind: "note" as const, text: money, tone: "terracotta" as const }] : []),
        d.role === "patient"
          ? d.cancelledBy === "you"
            ? { kind: "button" as const, label: "Find a provider", href: `${appUrl}/providers` }
            : {
                kind: "button" as const,
                label: "Find another time",
                href: `${appUrl}/book/${encodeURIComponent(d.providerId)}`,
              }
          : { kind: "button" as const, label: "See your sessions", href: `${appUrl}/sessions` },
      ],
    };
  },

  staff_paid_cancellation: (d, { appUrl }) => ({
    audience: "staff",
    subject: "A paid session was cancelled",
    preheader: `${formatDalasi(d.amountMinor)} was paid for it. The person who paid may need their money back.`,
    eyebrow: "For staff",
    title: "A paid session",
    accent: "was cancelled.",
    tone: "action",
    blocks: [
      {
        kind: "text",
        text: `A session that had been paid for was cancelled by the ${d.cancelledBy}. The person who paid has been told our team will be in touch about their money.`,
      },
      {
        kind: "details",
        rows: [
          { label: "Session", value: `${dayOf(d.startsAt)}, ${timeOf(d.startsAt)}` },
          { label: "Paid", value: formatDalasi(d.amountMinor), strong: true },
          { label: "Cancelled by", value: d.cancelledBy },
          { label: "Booking", value: d.bookingId },
        ],
      },
      { kind: "button", label: "Open payments", href: `${appUrl}/admin/payments` },
    ],
    signOff: null,
  }),

  payout_sent: (d, { appUrl }) => ({
    audience: "provider",
    subject: `You have been paid ${formatDalasi(d.amountMinor)}`,
    preheader: `Sent to your ${d.network} wallet ${d.accountHint}.`,
    eyebrow: "Payout",
    title: "Your money",
    accent: "has been sent.",
    tone: "good",
    greeting: hello(d.name),
    blocks: [
      {
        kind: "details",
        title: "Payout",
        rows: [
          { label: "To", value: `${d.network} ${d.accountHint}` },
          { label: "For", value: d.sessions === 1 ? "1 session" : `${d.sessions} sessions` },
          { label: "Sent on", value: dateTimeOf(d.sentAt) },
          { label: "Reference", value: d.reference },
          { label: "Amount", value: formatDalasi(d.amountMinor), strong: true },
        ],
      },
      {
        kind: "text",
        text: "It can take a few minutes to show in your wallet. If it has not arrived within a day, reply to this email and we will look into it.",
      },
      { kind: "button", label: "See your earnings", href: `${appUrl}/pro/earnings` },
    ],
  }),

  payout_failed: (d, { appUrl }) => ({
    audience: "provider",
    subject: "Your payout did not go through",
    preheader: `${formatDalasi(d.amountMinor)} is safe, back in your balance in TALK.`,
    eyebrow: "Payout",
    title: "Your payout",
    accent: "did not go through.",
    tone: "action",
    greeting: hello(d.name),
    blocks: [
      {
        kind: "text",
        text: `We could not send ${formatDalasi(d.amountMinor)} to your wallet. The money is safe: it is back in your balance in TALK.`,
      },
      ...(d.reason ? [{ kind: "quote" as const, from: "What the payment network said", text: d.reason }] : []),
      { kind: "text", text: "Check that your wallet details are right, then ask for it again." },
      { kind: "button", label: "Check your earnings", href: `${appUrl}/pro/earnings` },
    ],
  }),

  payout_reversed: (d, { appUrl }) => ({
    audience: "provider",
    subject: "A payout came back to TALK",
    preheader: `${formatDalasi(d.amountMinor)} was returned by the network. It is back in your balance.`,
    eyebrow: "Payout",
    title: "A payout",
    accent: "came back.",
    tone: "action",
    greeting: hello(d.name),
    blocks: [
      {
        kind: "text",
        text: `${formatDalasi(d.amountMinor)} that we sent to your wallet was returned by the network. The money is back in your balance in TALK, and our team has been told.`,
      },
      { kind: "text", text: "Check that your wallet details are right, then ask for it again." },
      { kind: "button", label: "Check your earnings", href: `${appUrl}/pro/earnings` },
    ],
  }),

  password_reset: (d) => ({
    audience: "anyone",
    subject: "Reset your TALK password",
    preheader: "Choose a new password. The link works for one hour.",
    eyebrow: "Your password",
    title: "Reset your password",
    tone: "warm",
    blocks: [
      {
        kind: "text",
        text: "Somebody, hopefully you, asked to reset the password for the TALK account with this email address. Choose a new one with the button below. The link works for one hour.",
      },
      { kind: "button", label: "Choose a new password", href: d.link },
      { kind: "link", label: "If the button does not work, copy this link into your browser:", href: d.link },
      { kind: "text", text: "If you did not ask for this, you can ignore this email. Your password stays the same." },
    ],
  }),

  account_deleted: (d) => ({
    audience: "former",
    subject: "Your TALK account has been deleted",
    preheader: "Thank you for trusting TALK. You are always welcome back.",
    eyebrow: "Goodbye",
    title: "Your account",
    accent: "has been deleted.",
    tone: "quiet",
    greeting: hello(d.name),
    blocks: [
      {
        kind: "text",
        text: "Your TALK account has been deleted, and with it your profile and what was yours alone, such as your journal and mood check-ins.",
      },
      {
        kind: "text",
        text: "A few records are kept on purpose: payments, for as long as the law asks, and sessions and messages, because they are the other person's record too. Our privacy notice explains it.",
      },
      { kind: "text", text: "If you did not ask for this, or you have a question, reply to this email." },
      { kind: "note", text: "Thank you for trusting TALK. You are always welcome back." },
    ],
  }),
};

// ------------------------------------------------------------------ calendar

/** A calendar invitation for a booked session, attached to the confirmations. */
export type Attachment = { filename: string; content: string; contentType: string };

function icsText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

function icsTime(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** Lines longer than 75 octets are folded, as the format asks. */
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (rest.length > 74) {
    out.push(rest.slice(0, 74));
    rest = ` ${rest.slice(74)}`;
  }
  out.push(rest);
  return out.join("\r\n");
}

export function sessionInvite(input: {
  bookingId: string;
  startsAt: number;
  endsAt: number;
  withName: string | null;
  appUrl: string;
  /** When the invitation was made: fixed, so sending it again sends the same bytes. */
  stamp: number;
}): Attachment {
  const url = `${input.appUrl.replace(/\/+$/, "")}/sessions`;
  const summary = input.withName ? `TALK session with ${input.withName}` : "TALK session";
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//TALK//Sessions//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:booking-${input.bookingId}@talktherapy.gm`,
    `DTSTAMP:${icsTime(input.stamp)}`,
    `DTSTART:${icsTime(input.startsAt)}`,
    `DTEND:${icsTime(input.endsAt)}`,
    `SUMMARY:${icsText(summary)}`,
    `DESCRIPTION:${icsText(`Open TALK and join from your sessions: ${url}`)}`,
    `URL:${url}`,
    "LOCATION:TALK",
    "BEGIN:VALARM",
    "TRIGGER:-PT30M",
    "ACTION:DISPLAY",
    `DESCRIPTION:${icsText("Your TALK session starts in 30 minutes")}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return { filename: "talk-session.ics", content: lines.map(fold).join("\r\n") + "\r\n", contentType: "text/calendar" };
}

// ------------------------------------------------------------------ render

export type RenderedMail = Rendered & { attachments: Attachment[]; audience: EmailContent["audience"] };

/**
 * One email, ready to send. `stamp` is when it was asked for, used where the
 * email needs a fixed time of its own (the calendar invitation).
 */
export function renderTemplate<K extends TemplateId>(
  id: K,
  data: MailData[K],
  ctx: { appUrl: string; stamp: number },
): RenderedMail {
  const appUrl = ctx.appUrl.replace(/\/+$/, "");
  const content = (TEMPLATES[id] as Template<K>)(data, { appUrl });
  const rendered = renderEmail(content, appUrl);
  const attachments: Attachment[] = [];
  if (id === "session_confirmed") {
    const s = data as MailData["session_confirmed"];
    attachments.push(sessionInvite({ ...s, withName: s.providerName, appUrl, stamp: ctx.stamp }));
  } else if (id === "session_booked_provider") {
    const s = data as MailData["session_booked_provider"];
    attachments.push(sessionInvite({ ...s, withName: firstName(s.patientName), appUrl, stamp: ctx.stamp }));
  }
  return { ...rendered, attachments, audience: content.audience };
}

// ------------------------------------------------------------------ samples

const SAMPLE_START = Date.UTC(2026, 11, 22, 10, 0);
const SAMPLE_PAID = Date.UTC(2026, 11, 18, 17, 5);

/** One of each, for scripts/preview-emails.mjs and the tests. Invented people. */
export const SAMPLES: { [K in TemplateId]: MailData[K][] } = {
  welcome_patient: [{ name: "Fatou Jallow" }],
  welcome_provider: [{ name: "Isatou Gaye" }],
  application_received: [{ name: "Isatou Gaye" }],
  application_resubmitted: [{ name: "Isatou Gaye" }],
  application_in_review: [{ name: "Isatou Gaye" }],
  application_changes_requested: [
    {
      name: "Isatou Gaye",
      message:
        "Your licence photo is too blurred to read the number. Please upload a clearer photo of it, and add the year you qualified to your training.",
    },
  ],
  application_approved: [{ name: "Isatou Gaye" }],
  application_rejected: [
    {
      name: "Isatou Gaye",
      message:
        "We could not confirm your licence with the Health Professions Council. If it has been renewed since, you are welcome to apply again with the new one.",
    },
  ],
  provider_suspended: [
    { name: "Isatou Gaye", message: "Two people told us you did not come to their sessions this week. Please reply so we can talk about it." },
  ],
  provider_reinstated: [{ name: "Isatou Gaye" }],
  staff_new_application: [
    { applicant: "Isatou Gaye", uid: "sample-uid", resubmitted: false },
    { applicant: "Isatou Gaye", uid: "sample-uid", resubmitted: true },
  ],
  receipt_talk: [{ name: "Fatou Jallow", tier: "initial", amountMinor: 200_00, paidAt: SAMPLE_PAID, reference: "pi_3QxT9w2eZvKYlo2C" }],
  session_confirmed: [
    {
      name: "Fatou Jallow",
      providerName: "Isatou Gaye",
      providerId: "sample-provider",
      bookingId: "sample-booking",
      startsAt: SAMPLE_START,
      endsAt: SAMPLE_START + 30 * 60_000,
      amountMinor: 500_00,
      reference: "pi_8KdLq3nRwX1",
    },
  ],
  session_booked_provider: [
    {
      name: "Isatou Gaye",
      patientName: "Fatou Jallow",
      bookingId: "sample-booking",
      startsAt: SAMPLE_START,
      endsAt: SAMPLE_START + 30 * 60_000,
      amountMinor: 500_00,
    },
  ],
  session_reminder: [
    {
      name: "Fatou Jallow",
      role: "patient",
      withName: "Isatou Gaye",
      bookingId: "sample-booking",
      startsAt: SAMPLE_START,
      endsAt: SAMPLE_START + 30 * 60_000,
      lead: "day",
    },
    {
      name: "Isatou Gaye",
      role: "provider",
      withName: "Fatou Jallow",
      bookingId: "sample-booking",
      startsAt: SAMPLE_START,
      endsAt: SAMPLE_START + 30 * 60_000,
      lead: "hour",
    },
  ],
  session_cancelled: [
    {
      name: "Fatou Jallow",
      role: "patient",
      withName: "Isatou Gaye",
      providerId: "sample-provider",
      startsAt: SAMPLE_START,
      endsAt: SAMPLE_START + 30 * 60_000,
      cancelledBy: "them",
      paidMinor: 500_00,
    },
    {
      name: "Isatou Gaye",
      role: "provider",
      withName: "Fatou Jallow",
      providerId: "sample-provider",
      startsAt: SAMPLE_START,
      endsAt: SAMPLE_START + 30 * 60_000,
      cancelledBy: "them",
      paidMinor: 0,
    },
  ],
  staff_paid_cancellation: [{ bookingId: "sample-booking", startsAt: SAMPLE_START, amountMinor: 500_00, cancelledBy: "provider" }],
  payout_sent: [
    {
      name: "Isatou Gaye",
      amountMinor: 1275_00,
      network: "Wave",
      accountHint: "•••• 4821",
      sessions: 3,
      sentAt: SAMPLE_PAID,
      reference: "tr_5MvG2pQ8",
    },
  ],
  payout_failed: [{ name: "Isatou Gaye", amountMinor: 1275_00, reason: "The wallet number was not recognised." }],
  payout_reversed: [{ name: "Isatou Gaye", amountMinor: 1275_00 }],
  password_reset: [{ link: "https://talk-therapy-509209.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=SAMPLE" }],
  account_deleted: [{ name: "Fatou Jallow" }],
};
