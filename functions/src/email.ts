/**
 * Email: what TALK sends, when, and how.
 *
 *   sendMail                  a mail/{id} document was written — draw the
 *                             email and send it through Resend
 *   emailOnSignUp             users/{uid} created — welcome, for somebody
 *                             getting help or a provider about to apply
 *   emailOnApplicationChange  a provider application changed status —
 *                             received, in review, changes asked for,
 *                             approved, not approved, paused, live again;
 *                             and staff hear of each one sent in
 *   emailOnPayment            a payment for TALK went through — the receipt
 *   emailOnBooking            a session was paid for and confirmed, or
 *                             cancelled — both people hear, with a calendar
 *                             invitation on a confirmation
 *   emailOnPayout             a provider's payout was sent, failed, or came back
 *   sessionReminders          every 15 minutes: the day before, and the hour
 *                             before, every confirmed session
 *   sendPasswordReset         callable: a password reset link, in TALK's own
 *                             email rather than Firebase's plain one
 *
 * HOW. Everything that decides an email is due writes one document to
 * `mail`, under an id made from the event (the application, its new status
 * and when it changed; the booking and what happened to it). The document is
 * created, never set, so an event delivered twice — triggers are delivered
 * at least once — queues one email, not two. sendMail then draws it with
 * app/lib/email and sends it, with the document's id as Resend's
 * idempotency key: a send retried after Resend took it is not sent again.
 *
 * Each trigger watches the record that decides the thing, not the screen
 * that asked for it. A booking is confirmed by the payment webhook, or by
 * checkPayment, or by reconciliation — the email goes whichever did it.
 *
 * WHAT A MAIL DOCUMENT HOLDS: who it is for (a uid, "staff", or for the one
 * email that outlives an account, the address itself), the template and its
 * facts. Never the drawn email and never an address that can be looked up:
 * the address is read from the account at the moment of sending. Deleting
 * an account deletes its mail documents (app/lib/accountDeletion.ts), and
 * the goodbye email deletes itself once sent. firestore.rules lets no
 * browser near any of it.
 *
 * THE KEY: RESEND_API_KEY, in Secret Manager like the Modem Pay keys.
 *   firebase functions:secrets:set RESEND_API_KEY
 * The sending domain, talktherapy.gm, is verified in Resend. From and
 * Reply-To come from functions/.env (MAIL_FROM, MAIL_REPLY_TO).
 *
 * WHERE THE TRIGGERS RUN: like pushNotification, on the database's events
 * (nam5), in us-east4.
 */

import { createHash } from "node:crypto";
import { onDocumentCreated, onDocumentWritten } from "firebase-functions/v2/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { getAuth } from "firebase-admin/auth";
import type { DocumentReference } from "firebase-admin/firestore";
import { db } from "./payments";
import { CALLABLE, USERS } from "./staff";
import {
  firstName,
  isTemplateId,
  renderTemplate,
  type MailData,
  type RenderedMail,
  type TemplateId,
} from "../../app/lib/email/templates";
import { tierForPurpose } from "../../app/lib/models";
import { PAYOUT_NETWORK_LABELS } from "../../app/lib/payouts";

export const RESEND_API_KEY = defineSecret("RESEND_API_KEY");

const REGION = "us-east4";
const MAIL = "mail";
const MAIL_LIMITS = "mailLimits";
const STAFF = "staff";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** An email not sent within a day is not sent at all: "your session is tomorrow", a day late, is wrong. */
const GIVE_UP_AFTER_MS = 24 * HOUR;

function appUrl(): string {
  return (process.env.APP_BASE_URL || "https://www.talktherapy.gm").replace(/\/+$/, "");
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

// ------------------------------------------------------------------ queue

type Mail<K extends TemplateId = TemplateId> = {
  /** A uid, or "staff" for everyone whose role is admin. */
  to?: string | null;
  /** Only for an email to somebody who no longer has an account. */
  email?: string | null;
  template: K;
  data: MailData[K];
  /** Deleted once sent: the address in it belongs to nobody any more. */
  ephemeral?: boolean;
};

/**
 * Test accounts (the smoke scripts' uids) and addresses that can never
 * receive mail. Sending to them would only bounce, and bounces cost the
 * domain its good name with inboxes.
 */
const NOWHERE = /@(?:example\.(?:com|org|net)|[^@]*\.(?:test|invalid|localhost|example))$/i;
function deliverable(email: string | null): email is string {
  return !!email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && !NOWHERE.test(email);
}
const isTestUid = (uid: string) => uid.startsWith("smoke-");

/**
 * Queue one email under an id made from its event. Returns false when that
 * event's email was queued already — a trigger delivered twice.
 */
export async function queueMail<K extends TemplateId>(id: string, mail: Mail<K>): Promise<boolean> {
  if (mail.to && mail.to !== STAFF && isTestUid(mail.to)) return false;
  const docId = id.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 400);
  try {
    await db()
      .collection(MAIL)
      .doc(docId)
      .create({
        to: mail.to ?? null,
        email: mail.email ?? null,
        template: mail.template,
        data: mail.data,
        ephemeral: mail.ephemeral === true,
        status: "queued",
        attempts: 0,
        createdAt: Date.now(),
      });
    return true;
  } catch (error) {
    // ALREADY_EXISTS: this event's email is queued, or sent, already.
    if ((error as { code?: unknown }).code === 6) return false;
    throw error;
  }
}

// ------------------------------------------------------------------ who

type Recipient = { email: string; name: string | null };

/** The address and name on an account, read now. Auth first: it is the address they sign in with. */
async function recipientOf(uid: string): Promise<Recipient | null> {
  let email: string | null = null;
  let name: string | null = null;
  try {
    const user = await getAuth().getUser(uid);
    if (user.disabled) return null;
    email = str(user.email);
    name = str(user.displayName);
  } catch {
    // No sign-in any more: nothing to send to.
    return null;
  }
  if (!email || !name) {
    const doc = (await db().collection(USERS).doc(uid).get()).data();
    email ??= str(doc?.email);
    name ??= str(doc?.displayName);
  }
  return deliverable(email) ? { email, name } : null;
}

async function recipientsFor(mail: FirebaseFirestore.DocumentData): Promise<Recipient[]> {
  if (mail.to === STAFF) {
    const staff = await db().collection(USERS).where("role", "==", "admin").select().get();
    const found = await Promise.all(staff.docs.map((d) => recipientOf(d.id)));
    return found.filter((r): r is Recipient => r !== null);
  }
  if (typeof mail.to === "string") {
    const one = await recipientOf(mail.to);
    return one ? [one] : [];
  }
  const email = str(mail.email);
  return deliverable(email) ? [{ email, name: null }] : [];
}

// ------------------------------------------------------------------ Resend

type Outcome = { ok: true; id: string } | { ok: false; retryable: boolean; error: string };

/** One email to one address. `key` makes a retry of the same email a no-op at Resend. */
async function deliver(rendered: RenderedMail, to: string, template: TemplateId, key: string): Promise<Outcome> {
  const replyTo = str(process.env.MAIL_REPLY_TO);
  const body = {
    from: str(process.env.MAIL_FROM) ?? "TALK <hello@talktherapy.gm>",
    to: [to],
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    ...(replyTo ? { reply_to: [replyTo] } : {}),
    tags: [{ name: "template", value: template }],
    ...(rendered.attachments.length
      ? {
          attachments: rendered.attachments.map((a) => ({
            filename: a.filename,
            content: Buffer.from(a.content, "utf8").toString("base64"),
            content_type: a.contentType,
          })),
        }
      : {}),
  };

  let res: Response;
  try {
    res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY.value().trim()}`,
        "Content-Type": "application/json",
        "Idempotency-Key": key.slice(0, 256),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    return { ok: false, retryable: true, error: `Could not reach Resend: ${(error as Error).message}` };
  }

  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text);
  } catch {}
  if (res.ok && typeof json.id === "string") return { ok: true, id: json.id };

  const error = `Resend ${res.status}: ${str(json.message) ?? text.slice(0, 300)}`;
  // Too many at once, Resend having a moment, or the same key still being
  // handled: try again. Anything else (a bad address, a bad key) will not
  // get better by trying.
  const retryable =
    res.status === 429 || res.status >= 500 || (res.status === 409 && json.name !== "invalid_idempotent_request");
  return { ok: false, retryable, error };
}

// ------------------------------------------------------------------ sending

async function finish(ref: DocumentReference, ephemeral: boolean, patch: Record<string, unknown>): Promise<void> {
  if (ephemeral) await ref.delete();
  else await ref.update({ ...patch, updatedAt: Date.now() });
}

export const sendMail = onDocumentCreated(
  { document: `${MAIL}/{mailId}`, region: REGION, secrets: [RESEND_API_KEY], retry: true, timeoutSeconds: 120 },
  async (event) => {
    const ref = event.data?.ref;
    if (!ref) return;
    // Read again: on a retry, the event still carries the document as it was
    // first written, and part of it may have been sent since.
    const mail = (await ref.get()).data();
    if (!mail || mail.status !== "queued") return;
    const ephemeral = mail.ephemeral === true;
    const createdAt = num(mail.createdAt) ?? Date.now();

    if (Date.now() - createdAt > GIVE_UP_AFTER_MS) {
      await finish(ref, ephemeral, { status: "failed", error: "Not sent within a day; given up." });
      return;
    }
    if (!isTemplateId(mail.template)) {
      console.error(`sendMail: ${ref.id} names no template TALK has (${String(mail.template)})`);
      await finish(ref, ephemeral, { status: "failed", error: "Unknown template" });
      return;
    }
    const template = mail.template;

    const recipients = await recipientsFor(mail);
    if (recipients.length === 0) {
      await finish(ref, ephemeral, { status: "skipped", error: "No address that can receive it" });
      return;
    }

    const ids: string[] = [];
    for (const recipient of recipients) {
      const data = { ...(mail.data ?? {}) } as Record<string, unknown>;
      // The name, when whoever queued it did not have one to hand.
      if ("name" in data && !str(data.name)) data.name = recipient.name;
      let rendered: RenderedMail;
      try {
        rendered = renderTemplate(template, data as MailData[typeof template], { appUrl: appUrl(), stamp: createdAt });
      } catch (error) {
        console.error(`sendMail: could not draw ${ref.id}`, error);
        await finish(ref, ephemeral, { status: "failed", error: `Could not draw it: ${(error as Error).message}` });
        return;
      }
      const key = `${ref.id}-${createHash("sha256").update(recipient.email).digest("hex").slice(0, 16)}`;
      const outcome = await deliver(rendered, recipient.email, template, key);
      if (outcome.ok) {
        ids.push(outcome.id);
        continue;
      }
      const attempts = (num(mail.attempts) ?? 0) + 1;
      if (outcome.retryable) {
        await ref.update({ attempts, error: outcome.error, updatedAt: Date.now() });
        // Thrown, so the event is delivered again. Whatever already went out
        // carries the same key, so Resend does not send it twice.
        throw new Error(`sendMail: ${ref.id} will be tried again (${outcome.error})`);
      }
      console.error(`sendMail: ${ref.id} could not be sent`, outcome.error);
      await finish(ref, ephemeral, { status: "failed", attempts, error: outcome.error, resendIds: ids });
      return;
    }

    await finish(ref, ephemeral, { status: "sent", sentAt: Date.now(), sent: ids.length, resendIds: ids, error: null });
  },
);

// ------------------------------------------------------------------ sign-ups

export const emailOnSignUp = onDocumentCreated(
  { document: `${USERS}/{uid}`, region: REGION, retry: true },
  async (event) => {
    const uid = event.params.uid;
    const user = event.data?.data();
    const role = user?.role;
    // Staff accounts are made by staff, and need no welcome.
    if (role !== "patient" && role !== "provider") return;
    await queueMail(`welcome-${uid}`, {
      to: uid,
      template: role === "provider" ? "welcome_provider" : "welcome_patient",
      data: { name: str(user?.displayName) },
    });
  },
);

// ------------------------------------------------------------------ applications

export const emailOnApplicationChange = onDocumentWritten(
  { document: "providerApplications/{uid}", region: REGION, retry: true },
  async (event) => {
    const uid = event.params.uid;
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!after) return;
    const from = str(before?.status);
    const to = str(after.status);
    if (!to || from === to) return;

    const name = str(after.personal?.displayName);
    // The same change always makes the same id, however often it is delivered.
    const at = num(after.updatedAt) ?? num(after.decidedAt) ?? num(after.submittedAt) ?? 0;
    const id = (who: string) => `application-${uid}-${to}-${at}-${who}`;
    const message = str(after.message) ?? "Open your application in TALK to read what our team wrote.";

    switch (to) {
      case "submitted": {
        const resubmitted = from === "changes_requested";
        await queueMail(id("applicant"), {
          to: uid,
          template: resubmitted ? "application_resubmitted" : "application_received",
          data: { name },
        });
        await queueMail(id("staff"), {
          to: STAFF,
          template: "staff_new_application",
          data: { applicant: name ?? "A provider", uid, resubmitted },
        });
        return;
      }
      case "in_review":
        await queueMail(id("applicant"), { to: uid, template: "application_in_review", data: { name } });
        return;
      case "changes_requested":
        await queueMail(id("applicant"), {
          to: uid,
          template: "application_changes_requested",
          data: { name, message },
        });
        return;
      case "approved":
        await queueMail(id("applicant"), {
          to: uid,
          template: from === "suspended" ? "provider_reinstated" : "application_approved",
          data: { name },
        });
        return;
      case "rejected":
        await queueMail(id("applicant"), { to: uid, template: "application_rejected", data: { name, message } });
        return;
      case "suspended":
        await queueMail(id("applicant"), { to: uid, template: "provider_suspended", data: { name, message } });
        return;
    }
  },
);

// ------------------------------------------------------------------ payments

/** Receipts for TALK conversations. A session's payment is in its confirmation (emailOnBooking). */
export const emailOnPayment = onDocumentWritten(
  { document: "payments/{paymentIntentId}", region: REGION, retry: true },
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!after || after.fulfilled !== true || after.status !== "succeeded" || before?.fulfilled === true) return;
    const tier = tierForPurpose(str(after.purpose));
    const uid = str(after.uid);
    const amountMinor = num(after.amountMinor);
    if (!tier || !uid || !amountMinor) return;
    const reference = event.params.paymentIntentId;
    await queueMail(`receipt-${reference}`, {
      to: uid,
      template: "receipt_talk",
      data: { name: null, tier, amountMinor, paidAt: num(after.updatedAt) ?? Date.now(), reference },
    });
  },
);

// ------------------------------------------------------------------ sessions

async function displayNameOf(uid: string): Promise<string | null> {
  return str((await db().collection(USERS).doc(uid).get()).data()?.displayName);
}

/** A provider's name as people see it in the directory, or on their account. */
async function providerNameOf(uid: string): Promise<string | null> {
  return str((await db().collection("providerProfiles").doc(uid).get()).data()?.displayName) ?? (await displayNameOf(uid));
}

export const emailOnBooking = onDocumentWritten(
  { document: "bookings/{bookingId}", region: REGION, retry: true },
  async (event) => {
    const bookingId = event.params.bookingId;
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!after) return;
    const patientId = str(after.patientId);
    const providerId = str(after.providerId);
    const startsAt = num(after.startsAt);
    if (!patientId || !providerId || startsAt === null) return;
    const endsAt = num(after.endsAt) ?? startsAt + 30 * MINUTE;
    const paidMinor = after.paymentStatus === "paid" ? (num(after.amountMinor) ?? 0) : 0;

    // Paid, and so an appointment both sides can rely on.
    if (after.status === "confirmed" && before?.status !== "confirmed") {
      const [providerName, patientName] = await Promise.all([providerNameOf(providerId), displayNameOf(patientId)]);
      await queueMail(`booking-${bookingId}-confirmed-patient`, {
        to: patientId,
        template: "session_confirmed",
        data: {
          name: null,
          providerName: providerName ?? "your provider",
          providerId,
          bookingId,
          startsAt,
          endsAt,
          amountMinor: paidMinor,
          reference: str(after.transactionId),
        },
      });
      await queueMail(`booking-${bookingId}-confirmed-provider`, {
        to: providerId,
        template: "session_booked_provider",
        data: { name: null, patientName, bookingId, startsAt, endsAt, amountMinor: paidMinor },
      });
      return;
    }

    if (after.status === "cancelled" && before && before.status !== "cancelled") {
      const by = str(after.cancelledBy);
      const byRole = by === patientId ? "patient" : by === providerId ? "provider" : "staff";
      // A request nobody paid for was never confirmed to the provider, so
      // only the patient hears — and only when it was not them who withdrew it.
      const wasBooked = before.status === "confirmed" || before.paymentStatus === "paid";
      if (!wasBooked && byRole === "patient") return;

      const [providerName, patientName] = await Promise.all([providerNameOf(providerId), displayNameOf(patientId)]);
      const seen = (role: "patient" | "provider") => (byRole === role ? "you" : byRole === "staff" ? "staff" : "them");
      await queueMail(`booking-${bookingId}-cancelled-patient`, {
        to: patientId,
        template: "session_cancelled",
        data: {
          name: null,
          role: "patient",
          withName: providerName,
          providerId,
          startsAt,
          endsAt,
          cancelledBy: seen("patient"),
          paidMinor,
        },
      });
      if (wasBooked) {
        await queueMail(`booking-${bookingId}-cancelled-provider`, {
          to: providerId,
          template: "session_cancelled",
          data: {
            name: null,
            role: "provider",
            withName: patientName,
            providerId,
            startsAt,
            endsAt,
            cancelledBy: seen("provider"),
            paidMinor: 0,
          },
        });
      }
      if (paidMinor > 0) {
        await queueMail(`booking-${bookingId}-cancelled-staff`, {
          to: STAFF,
          template: "staff_paid_cancellation",
          data: { bookingId, startsAt, amountMinor: paidMinor, cancelledBy: byRole },
        });
      }
    }
  },
);

/**
 * The day before and the hour before. Every run looks a day ahead and queues
 * what falls in either window; the windows are wider than the 15 minutes
 * between runs, so a late or missed run loses nothing, and the email's id
 * means a booking seen by several runs is reminded once. A session booked
 * only shortly before skips the reminder it would get straight away.
 */
export const sessionReminders = onSchedule(
  { schedule: "every 15 minutes", region: REGION, timeZone: "Africa/Banjul" },
  async () => {
    const now = Date.now();
    const snap = await db()
      .collection("bookings")
      .where("startsAt", ">", now)
      .where("startsAt", "<=", now + 24 * HOUR)
      .limit(500)
      .get();

    for (const doc of snap.docs) {
      const b = doc.data();
      if (b.status !== "confirmed") continue;
      const startsAt = num(b.startsAt);
      const patientId = str(b.patientId);
      const providerId = str(b.providerId);
      if (startsAt === null || !patientId || !providerId) continue;
      const endsAt = num(b.endsAt) ?? startsAt + 30 * MINUTE;
      const bookedAt = num(b.createdAt) ?? 0;
      const until = startsAt - now;

      const lead =
        until <= 70 * MINUTE && bookedAt <= startsAt - 3 * HOUR
          ? "hour"
          : until > 22 * HOUR + 45 * MINUTE && bookedAt <= startsAt - 25 * HOUR
            ? "day"
            : null;
      if (!lead) continue;

      const [providerName, patientName] = await Promise.all([providerNameOf(providerId), displayNameOf(patientId)]);
      const common = { bookingId: doc.id, startsAt, endsAt, lead } as const;
      await queueMail(`booking-${doc.id}-remind-${lead}-patient`, {
        to: patientId,
        template: "session_reminder",
        data: { name: null, role: "patient", withName: providerName, ...common },
      });
      await queueMail(`booking-${doc.id}-remind-${lead}-provider`, {
        to: providerId,
        template: "session_reminder",
        data: { name: null, role: "provider", withName: patientName, ...common },
      });
    }
  },
);

// ------------------------------------------------------------------ payouts

export const emailOnPayout = onDocumentWritten(
  { document: "payouts/{payoutId}", region: REGION, retry: true },
  async (event) => {
    const payoutId = event.params.payoutId;
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!after) return;
    const status = str(after.status);
    if (!status || status === str(before?.status)) return;
    const providerId = str(after.providerId);
    const amountMinor = num(after.amountMinor);
    if (!providerId || !amountMinor) return;

    if (status === "completed") {
      const network = str(after.network);
      await queueMail(`payout-${payoutId}-completed`, {
        to: providerId,
        template: "payout_sent",
        data: {
          name: null,
          amountMinor,
          network: network ? (PAYOUT_NETWORK_LABELS as Record<string, string>)[network] ?? network : "mobile money",
          accountHint: str(after.accountHint) ?? "",
          sessions: Array.isArray(after.bookingIds) ? after.bookingIds.length : 0,
          sentAt: num(after.updatedAt) ?? Date.now(),
          reference: str(after.transferReference) ?? str(after.transferId) ?? payoutId,
        },
      });
    } else if (status === "failed") {
      await queueMail(`payout-${payoutId}-failed`, {
        to: providerId,
        template: "payout_failed",
        data: { name: null, amountMinor, reason: str(after.failureReason) },
      });
    } else if (status === "reversed") {
      await queueMail(`payout-${payoutId}-reversed`, {
        to: providerId,
        template: "payout_reversed",
        data: { name: null, amountMinor },
      });
    }
  },
);

// ------------------------------------------------------------------ goodbye

/**
 * The goodbye, queued by cleanUpDeletedAccount once everything has gone. The
 * account is gone, so the address travels in the document — which deletes
 * itself once the email is sent.
 */
export async function queueGoodbye(eventId: string, uid: string, email: string | null, name: string | null) {
  if (isTestUid(uid) || !deliverable(email)) return;
  await queueMail(`account-deleted-${eventId}`, {
    email,
    template: "account_deleted",
    data: { name: firstName(name) },
    ephemeral: true,
  });
}

// ------------------------------------------------------------------ password reset

/**
 * One address, and one network address, can ask for so many resets. Counted
 * under a hash, so the limits collection holds no email addresses.
 */
async function withinLimit(key: string, perWindow: number, windowMs: number, gapMs: number): Promise<boolean> {
  const ref = db().collection(MAIL_LIMITS).doc(createHash("sha256").update(key).digest("hex"));
  return db().runTransaction(async (tx) => {
    const now = Date.now();
    const seen = (await tx.get(ref)).data();
    const fresh = !seen || now - (num(seen.windowStart) ?? 0) > windowMs;
    const count = fresh ? 0 : (num(seen?.count) ?? 0);
    if (!fresh && now - (num(seen?.lastAt) ?? 0) < gapMs) return false;
    if (count >= perWindow) return false;
    tx.set(ref, { windowStart: fresh ? now : seen?.windowStart, count: count + 1, lastAt: now, expiresAt: now + windowMs });
    return true;
  });
}

/**
 * TALK's own password reset email: the link Firebase makes, in an email
 * that looks like TALK and comes from talktherapy.gm, where Firebase's own
 * comes from a firebaseapp.com address that inboxes often bin.
 *
 * Answers the same whether or not the address has an account, so it cannot
 * be used to find out who uses TALK. The browser falls back to Firebase's
 * own email if this fails (requestPasswordReset in app/lib/auth.ts).
 */
export const sendPasswordReset = onCall({ ...CALLABLE, secrets: [RESEND_API_KEY] }, async (request) => {
  const email = String(request.data?.email ?? "")
    .trim()
    .toLowerCase()
    .slice(0, 320);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw new HttpsError("invalid-argument", "Enter the email address you signed up with.");
  }
  const ip = str(request.rawRequest?.ip) ?? "unknown";
  const allowed =
    (await withinLimit(`reset-ip:${ip}`, 20, HOUR, 0)) && (await withinLimit(`reset:${email}`, 5, 24 * HOUR, MINUTE));
  if (!allowed || !deliverable(email)) return { ok: true };

  // Asked first, because with email enumeration protection on (as it is
  // here) Firebase will not make a link for an unknown address and says so
  // only as an "internal error" — indistinguishable from a real one.
  try {
    await getAuth().getUserByEmail(email);
  } catch (error) {
    if ((error as { code?: unknown }).code === "auth/user-not-found") return { ok: true };
    console.error("sendPasswordReset: could not look the address up", error);
    throw new HttpsError("unavailable", "Could not send the email just now.");
  }

  let link: string;
  try {
    link = await getAuth().generatePasswordResetLink(email, { url: `${appUrl()}/sign-in` });
  } catch (error) {
    const code = String((error as { code?: unknown }).code ?? "");
    if (code === "auth/unauthorized-continue-uri" || code === "auth/invalid-continue-uri") {
      link = await getAuth().generatePasswordResetLink(email);
    } else {
      console.error("sendPasswordReset: could not make a link", error);
      throw new HttpsError("unavailable", "Could not send the email just now.");
    }
  }

  const now = Date.now();
  const rendered = renderTemplate("password_reset", { link }, { appUrl: appUrl(), stamp: now });
  const key = `reset-${createHash("sha256").update(`${email}:${link}`).digest("hex").slice(0, 32)}`;
  const outcome = await deliver(rendered, email, "password_reset", key);
  if (!outcome.ok) {
    console.error("sendPasswordReset: Resend refused it", outcome.error);
    throw new HttpsError("unavailable", "Could not send the email just now.");
  }
  return { ok: true };
});
