/**
 * Push notifications on this device: the browser's permission, the worker
 * that shows them (public/sw.js), and the address the functions send to.
 *
 * The address is a Firebase Cloud Messaging token, kept at
 * users/{uid}/pushTokens/{sha256 of the token} — one document per device, so
 * a phone and a laptop both hear, and the same device asking twice does not
 * hear twice. Only its owner can read or write it (firestore.rules); the
 * functions read it to send (functions/src/push.ts) and delete it when FCM
 * says the device has gone.
 *
 * What is pushed is a copy of an in-app notice — "Application received",
 * "You are approved" — never anything from a conversation. A lock screen is
 * seen by whoever picks the phone up.
 *
 * Firebase's messaging library is loaded only here, only when it is used, so
 * nobody downloads it to read the landing page.
 */

import { deleteDoc, doc, serverTimestamp, setDoc } from "firebase/firestore";
import { firebaseApp, firebaseConfigured, firestore } from "./firebase";

export type PushState =
  /** This browser cannot receive pushes at all. */
  | "unsupported"
  /** An iPhone or iPad: pushes work once TALK is added to the Home Screen. */
  | "needs-install"
  /** Not asked yet. Asking needs a tap. */
  | "off"
  /** The person said no; only the browser's own settings can undo it. */
  | "blocked"
  | "on";

const WORKER = "/sw.js";
/** When this device last told the database its address, so it is not done on every page. */
const SYNCED_KEY = "talk.push.synced";
const RESYNC_MS = 24 * 60 * 60 * 1000;
/**
 * Set when the person turns notifications off here. The browser's permission
 * cannot be taken back by a page, so without this "off" would last only until
 * the next daily sync quietly turned it on again.
 */
const OFF_KEY = "talk.push.off";

function turnedOffHere(): boolean {
  try {
    return localStorage.getItem(OFF_KEY) === "1";
  } catch {
    return false;
  }
}

function isAppleMobile(): boolean {
  const ua = navigator.userAgent;
  // iPadOS reports itself as a Mac; a Mac has no touch screen.
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

function isInstalled(): boolean {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function browserCanPush(): boolean {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

/** Where this device stands. Synchronous: safe to call while rendering on the client. */
export function pushState(): PushState {
  if (typeof window === "undefined" || !firebaseConfigured()) return "unsupported";
  if (!browserCanPush()) return isAppleMobile() && !isInstalled() ? "needs-install" : "unsupported";
  if (Notification.permission === "denied") return "blocked";
  if (Notification.permission === "granted") return turnedOffHere() ? "off" : "on";
  return "off";
}

async function tokenId(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** A short, human description of the device, for the person's own list. Never the full user agent. */
function deviceLabel(): string {
  const ua = navigator.userAgent;
  const os = /Android/.test(ua)
    ? "Android"
    : isAppleMobile()
      ? "iPhone or iPad"
      : /Windows/.test(ua)
        ? "Windows"
        : /Mac/.test(ua)
          ? "Mac"
          : /Linux/.test(ua)
            ? "Linux"
            : "Device";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "browser";
  return `${browser} on ${os}`;
}

async function messaging() {
  const { getMessaging, isSupported } = await import("firebase/messaging");
  if (!(await isSupported())) throw new Error("This browser cannot receive notifications.");
  return getMessaging(firebaseApp());
}

async function currentToken(): Promise<string> {
  const { getToken } = await import("firebase/messaging");
  const registration = await navigator.serviceWorker.register(WORKER, { scope: "/", updateViaCache: "none" });
  await navigator.serviceWorker.ready;
  // No VAPID key: Firebase then uses its own public one, which FCM accepts.
  return getToken(await messaging(), { serviceWorkerRegistration: registration });
}

async function saveToken(uid: string, token: string): Promise<void> {
  await setDoc(doc(firestore(), "users", uid, "pushTokens", await tokenId(token)), {
    token,
    device: deviceLabel(),
    updatedAt: serverTimestamp(),
  });
  localStorage.setItem(SYNCED_KEY, JSON.stringify({ uid, at: Date.now() }));
}

/**
 * Turn notifications on for this device. Call it straight from a tap: the
 * browser shows its permission question only in answer to one.
 */
export async function enablePush(uid: string): Promise<PushState> {
  const before = pushState();
  if (before === "unsupported" || before === "needs-install" || before === "blocked") return before;
  const answer = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (answer !== "granted") return answer === "denied" ? "blocked" : "off";
  localStorage.removeItem(OFF_KEY);
  await saveToken(uid, await currentToken());
  return "on";
}

/**
 * Keep this device's address current. FCM rotates tokens, so a device that
 * said yes once tells the database again about once a day. Does nothing
 * unless the permission is already granted — it never asks.
 */
export async function syncPushToken(uid: string): Promise<void> {
  if (pushState() !== "on") return;
  try {
    const last = JSON.parse(localStorage.getItem(SYNCED_KEY) ?? "null") as { uid?: string; at?: number } | null;
    if (last?.uid === uid && typeof last.at === "number" && Date.now() - last.at < RESYNC_MS) return;
  } catch {
    // An unreadable note just means syncing now.
  }
  await saveToken(uid, await currentToken());
}

/** Stop pushes to this device: the address is forgotten here and in the database. */
export async function disablePush(uid: string): Promise<void> {
  localStorage.setItem(OFF_KEY, "1");
  await forget(uid);
}

async function forget(uid: string): Promise<void> {
  if (!browserCanPush() || Notification.permission !== "granted") return;
  const { deleteToken } = await import("firebase/messaging");
  try {
    const token = await currentToken();
    await deleteDoc(doc(firestore(), "users", uid, "pushTokens", await tokenId(token)));
    await deleteToken(await messaging());
  } finally {
    localStorage.removeItem(SYNCED_KEY);
  }
}

/**
 * On sign-out, while the account can still delete its own documents: this
 * device stops receiving that account's notices. The permission stays with
 * the browser, so whoever signs in here next is enrolled by the daily sync —
 * on their own account, not the last person's.
 */
export async function forgetPushOnSignOut(uid: string): Promise<void> {
  await forget(uid).catch(() => {});
}
