import type { UserDoc } from "./models";

/**
 * Where a person belongs right now. The one rule behind every "get started"
 * button, the sign-in page and the app gate, so they cannot disagree:
 *
 *   signed out               → the sign-in page
 *   provider, not yet live   → their application, which is what makes them live
 *   provider, verified       → their messages
 *   patient                  → their dashboard, talked to TALK or not
 *   admin                    → the staff overview
 *
 * TALK is a way in, never the only one (2026-12-18). A patient can go
 * straight to the providers, message one and book a session without ever
 * talking to her; the dashboard offers both ways to somebody new.
 *
 * Before this existed each button hard-coded /sign-up, so a signed-in person
 * pressing "Book session" was asked to log in again.
 */
export function homeFor(profile: UserDoc | null): string {
  if (!profile) return "/sign-in";

  // A provider never does the patient intake — being asked "what brings you
  // here today?" on your first day at work is a bug, not an onboarding. One
  // not yet approved is sent to their application instead: until it is sent
  // and approved no patient can find them, and an empty inbox explains none
  // of that. /apply itself shows the draft, or where a sent one stands.
  if (profile.role === "provider") return profile.verified ? "/chats" : "/apply";
  // Staff have no intake either. They land on the overview of the whole
  // service; the review queue is one tap from it.
  if (profile.role === "admin") return "/admin";

  return "/dashboard";
}

/**
 * Has nothing left for TALK's intake to do: talked to her already, or a
 * provider or staff member, who never do it. TALK's own screen uses this to
 * tell somebody arriving to meet her from somebody just passing through.
 */
export function isSettled(profile: UserDoc | null): boolean {
  return Boolean(profile && (profile.role === "provider" || profile.role === "admin" || profile.onboarded));
}

/**
 * A `?next=` value, only if it is a same-site path. Anything else — an
 * absolute URL, a protocol-relative "//evil.example" — is an open redirect
 * and is ignored.
 */
export function safeNext(raw: string | null | undefined): string | null {
  if (!raw || !raw.startsWith("/")) return null;
  // Control characters and backslashes first: a browser strips a tab or a
  // newline when it parses a URL, so "/<TAB>/evil.example" becomes
  // "//evil.example" — another site — after every prefix check has passed.
  if (/[\\\u0000-\u001f\u007f]/.test(raw)) return null;
  // Then resolve it the way the browser will, and keep it only if it stays
  // on this site.
  try {
    const base = "https://talk.invalid";
    const url = new URL(raw, base);
    if (url.origin !== base) return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

/**
 * The sign-in page, coming back to `next` afterwards. Signing in is a plain
 * form now: TALK brings her own up only for people who chose to begin with
 * her.
 */
export function signInHref(next?: string | null): string {
  const safe = safeNext(next);
  return safe ? `/sign-in?next=${encodeURIComponent(safe)}` : "/sign-in";
}

/**
 * After sign-in: back where they were heading, or home. For everybody, new
 * or not — somebody who tapped a provider before signing in wants that
 * provider, not a detour through TALK.
 */
export function afterSignIn(profile: UserDoc | null, next: string | null): string {
  const home = homeFor(profile);
  if (profile && next && !/^\/(sign-in|sign-up|talk)(\?|$)/.test(next)) return next;
  return home;
}
