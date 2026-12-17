/**
 * Push notifications.
 *
 *   pushNotification   a notifications/{id} document was written — send it to
 *                      the devices of whoever it is for
 *
 * Every notice TALK writes for somebody already goes into `notifications`
 * (the bell, the application's status page). This sends the same words to
 * their phone or computer, so nothing that writes a notice has to remember to
 * push it as well: "Application received" and "You are approved" for a
 * provider, "New application" for staff, and whatever is added later.
 *
 * Who hears: `to` is a uid, or "staff" for everyone whose role is admin.
 * Their devices are users/{uid}/pushTokens (app/lib/push.ts writes them, one
 * per device that said yes). A token FCM reports as gone is deleted, so a
 * device that uninstalled or revoked the permission stops being tried.
 *
 * What is sent is the notice's title, body and link — written for exactly
 * this: nothing from a conversation, nothing clinical. A lock screen is seen
 * by whoever picks the phone up.
 *
 * Data-only messages: public/sw.js shows them, so the notification looks and
 * behaves the same in every browser and only ever opens a page on this site.
 *
 * WHERE IT RUNS: like cleanUpDeletedAccount, the trigger is the database's
 * (nam5) and the function runs in us-east4 with everything else. A failure
 * is logged and not retried: a notification that arrives an hour late is
 * worse than one that does not arrive, and the notice is still in the app.
 */

import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { getMessaging } from "firebase-admin/messaging";
import { db } from "./payments";

/** The `to` of a notice for every member of staff (app/lib/notifications.ts). */
const STAFF_NOTICES = "staff";

/** FCM's own limit for one multicast. */
const BATCH = 500;

/** Errors after which a token is never worth trying again. */
const GONE = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
  "messaging/invalid-argument",
]);

type Device = { ref: FirebaseFirestore.DocumentReference; token: string };

async function devicesOf(uid: string): Promise<Device[]> {
  const snap = await db().collection("users").doc(uid).collection("pushTokens").get();
  return snap.docs
    .map((d) => ({ ref: d.ref, token: d.get("token") }))
    .filter((d): d is Device => typeof d.token === "string" && d.token.length > 0);
}

async function recipients(to: string): Promise<string[]> {
  if (to !== STAFF_NOTICES) return [to];
  const staff = await db().collection("users").where("role", "==", "admin").select().get();
  return staff.docs.map((d) => d.id);
}

/** Only a path on this site; anything else opens the home page. */
function safeHref(href: unknown): string {
  return typeof href === "string" && href.startsWith("/") && !href.startsWith("//") ? href : "/";
}

export const pushNotification = onDocumentCreated(
  { document: "notifications/{notificationId}", region: "us-east4" },
  async (event) => {
    const notice = event.data?.data();
    if (!notice) return;
    const to = typeof notice.to === "string" ? notice.to : "";
    const title = typeof notice.title === "string" ? notice.title.slice(0, 120) : "";
    if (!to || !title) return;
    const body = typeof notice.body === "string" ? notice.body.slice(0, 400) : "";
    const href = safeHref(notice.href);

    const uids = await recipients(to);
    const devices = (await Promise.all(uids.map(devicesOf))).flat();
    if (devices.length === 0) return;

    let sent = 0;
    const gone: Device[] = [];
    for (let i = 0; i < devices.length; i += BATCH) {
      const batch = devices.slice(i, i + BATCH);
      const result = await getMessaging().sendEachForMulticast({
        tokens: batch.map((d) => d.token),
        // A notice about the same thing replaces the last one on the device.
        data: { title, body, href, tag: `talk-${href}` },
        webpush: { headers: { Urgency: "high", TTL: String(3 * 24 * 60 * 60) } },
      });
      sent += result.successCount;
      result.responses.forEach((r, j) => {
        if (!r.success && r.error && GONE.has(r.error.code)) gone.push(batch[j]);
        else if (!r.success) console.warn(`pushNotification: ${event.params.notificationId} not delivered to one device: ${r.error?.code}`);
      });
    }
    await Promise.all(gone.map((d) => d.ref.delete().catch(() => {})));
    console.log(
      `pushNotification: ${event.params.notificationId} to ${to === STAFF_NOTICES ? `staff (${uids.length})` : "one person"} — ${sent} of ${devices.length} devices${gone.length ? `, ${gone.length} gone and removed` : ""}`,
    );
  },
);
