/**
 * Auth helpers. Wraps Firebase Auth so the rest of the app never imports it
 * directly, and owns the shape of `users/{uid}`.
 *
 * Role handling is deliberately one-directional here: sign-up may request
 * `patient` or `provider`, and that is all the client can ever set.
 * `verified` and any promotion to `admin` are refused by firestore.rules —
 * see the privilege-escalation guard in that file. Do not add a client path
 * that writes either field.
 */

import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as fbSignOut,
  updateProfile,
  deleteUser,
  type User,
} from "firebase/auth";
import {
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { firebaseAuth, firebaseConfigured, firestore } from "./firebase";
import { cleanIntake } from "./matching";
import { LANGUAGES } from "./ai/protocol";
import {
  COLLECTIONS,
  DEFAULT_CONSENTS,
  normaliseRole,
  type AppRole,
  type Consents,
  type Locale,
  type UserDoc,
} from "./models";

/** Roles a person may choose for themselves at sign-up. */
export type SignUpRole = Extract<AppRole, "patient" | "provider">;

export type AppUser = UserDoc;

/**
 * Firestore timestamps arrive as `Timestamp | null` (null in the brief window
 * between a local write and the server round-trip), so every read goes through
 * this rather than trusting `.toMillis()` to exist.
 */
function millis(value: unknown, fallback = Date.now()): number {
  if (typeof value === "number") return value;
  if (
    value &&
    typeof value === "object" &&
    "toMillis" in value &&
    typeof (value as { toMillis: unknown }).toMillis === "function"
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  return fallback;
}

/** Normalise a raw Firestore document into a UserDoc. */
export function toUserDoc(uid: string, data: Record<string, unknown>): UserDoc {
  const createdAt = millis(data.createdAt);
  return {
    uid,
    email: (data.email as string) ?? null,
    displayName: (data.displayName as string) ?? null,
    photoURL: (data.photoURL as string) ?? null,
    role: normaliseRole(data.role as string),
    verified: Boolean(data.verified),
    locale: ((data.locale as Locale) ?? "en") as Locale,
    onboarded: Boolean(data.onboarded),
    goals: (data.goals as string[]) ?? [],
    consents: { ...DEFAULT_CONSENTS, ...((data.consents as Consents) ?? {}) },
    intake: data.intake ? cleanIntake(data.intake, LANGUAGES) : null,
    orgId: (data.orgId as string) ?? null,
    createdAt,
    updatedAt: millis(data.updatedAt, createdAt),
  };
}

async function ensureUserDoc(user: User, role: SignUpRole): Promise<UserDoc> {
  const ref = doc(firestore(), COLLECTIONS.users, user.uid);
  const snap = await getDoc(ref);

  if (snap.exists()) {
    const existing = toUserDoc(user.uid, snap.data());
    // Keep the auth profile and the Firestore mirror in step — the user may
    // have changed their Google photo or name since last sign-in. Role and
    // verified are untouched on purpose.
    if (
      existing.photoURL !== user.photoURL ||
      existing.displayName !== user.displayName
    ) {
      await updateDoc(ref, {
        displayName: user.displayName,
        photoURL: user.photoURL,
        updatedAt: serverTimestamp(),
      });
      return { ...existing, displayName: user.displayName, photoURL: user.photoURL };
    }
    return existing;
  }

  // `verified` is meaningless for patients, so it is set true to keep the
  // field non-null. Providers start false and can only be flipped by an
  // admin through the verification queue.
  const verified = role === "patient";

  await setDoc(ref, {
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL,
    role,
    verified,
    locale: "en",
    onboarded: false,
    goals: [],
    consents: DEFAULT_CONSENTS,
    intake: null,
    orgId: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const now = Date.now();
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL,
    role,
    verified,
    locale: "en",
    onboarded: false,
    goals: [],
    consents: DEFAULT_CONSENTS,
    intake: null,
    orgId: null,
    createdAt: now,
    updatedAt: now,
  };
}

/** True when `host` is `domain` or one of its subdomains — Firebase's rule. */
function hostMatches(host: string, domain: string): boolean {
  const d = domain.toLowerCase();
  return host === d || host.endsWith(`.${d}`);
}

/**
 * Turn `auth/unauthorized-domain` into something that says what to change.
 *
 * Firebase's own message says "add the domain to the list", which is no help
 * once it is already there. The list the SDK checks is not necessarily the
 * one on screen in the console: it is fetched with the API key this build was
 * compiled with, so it belongs to whichever project owns that key. It is
 * matched against the hostname the browser is actually on, and the result —
 * a failure included — is cached until the page reloads.
 *
 * Asking the same endpoint the SDK asked tells those cases apart.
 */
async function explainUnauthorizedDomain(): Promise<string> {
  const host = window.location.hostname.toLowerCase();
  const { apiKey, projectId, messagingSenderId } = firebaseAuth().app.options;

  let allowed: string[] | null = null;
  let keyProject: string | null = null;
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/projects?key=${encodeURIComponent(apiKey ?? "")}`,
    );
    if (res.ok) {
      const body = (await res.json()) as {
        authorizedDomains?: string[];
        projectId?: string;
      };
      allowed = body.authorizedDomains ?? null;
      keyProject = body.projectId ?? null;
    }
  } catch {
    // Offline or blocked — fall through to the general explanation.
  }

  if (allowed?.some((d) => hostMatches(host, d))) {
    return `Sign-in has just been allowed on ${host}. Reload the page and try again.`;
  }

  // The lookup reports the key's project by number, which is also what
  // messagingSenderId is. Matching neither means the key came from elsewhere.
  if (keyProject && keyProject !== messagingSenderId && keyProject !== projectId) {
    return (
      `Google sign-in is blocked on ${host}: this site was built with an API key ` +
      `from a different Firebase project (#${keyProject}) than the rest of its ` +
      `settings (${projectId}). Set NEXT_PUBLIC_FIREBASE_API_KEY on your host to ` +
      `the key from ${projectId}, then redeploy.`
    );
  }

  if (allowed) {
    return (
      `Google sign-in isn't allowed on ${host}. The Firebase project this site ` +
      `was built with (${projectId}) only allows: ${allowed.join(", ")}. ` +
      `Add ${host} under Authentication → Settings → Authorized domains, ` +
      `then reload this page.`
    );
  }

  return (
    `Google sign-in isn't allowed on ${host}. Add it under Authentication → ` +
    `Settings → Authorized domains in the project that owns this site's API key ` +
    `(built for ${projectId}), then reload this page.`
  );
}

export async function signInWithGoogle(
  role: SignUpRole = "patient",
): Promise<AppUser> {
  const provider = new GoogleAuthProvider();
  try {
    const cred = await signInWithPopup(firebaseAuth(), provider);
    return ensureUserDoc(cred.user, role);
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code: unknown }).code === "auth/unauthorized-domain"
    ) {
      throw new Error(await explainUnauthorizedDomain());
    }
    throw error;
  }
}

export async function signUpWithEmail(
  email: string,
  password: string,
  displayName: string,
  role: SignUpRole = "patient",
): Promise<AppUser> {
  const cred = await createUserWithEmailAndPassword(firebaseAuth(), email, password);
  if (displayName) {
    await updateProfile(cred.user, { displayName });
  }
  return ensureUserDoc(cred.user, role);
}

export async function signInWithEmail(
  email: string,
  password: string,
): Promise<AppUser> {
  const cred = await signInWithEmailAndPassword(firebaseAuth(), email, password);
  // Role is only consulted if the document does not exist yet (an account
  // created out-of-band). An existing doc keeps whatever role it already has.
  return ensureUserDoc(cred.user, "patient");
}

/**
 * The reset link comes in TALK's own email, from talktherapy.gm
 * (sendPasswordReset in functions/src/email.ts). Firebase's own plainer email
 * is the fallback, so nobody is ever locked out because ours could not go.
 */
export async function requestPasswordReset(email: string): Promise<void> {
  try {
    const [{ httpsCallable }, { firebaseFunctions }] = await Promise.all([
      import("firebase/functions"),
      import("./firebase"),
    ]);
    await httpsCallable(firebaseFunctions(), "sendPasswordReset")({ email });
  } catch (error) {
    // Not an address: say so, as Firebase would.
    if ((error as { code?: unknown }).code === "functions/invalid-argument") throw error;
    await sendPasswordResetEmail(firebaseAuth(), email);
  }
}

export async function signOut(): Promise<void> {
  // This device stops receiving the account's notices first, while the
  // account can still delete its own push address. Never blocks signing out.
  const uid = firebaseAuth().currentUser?.uid;
  if (uid) {
    const { forgetPushOnSignOut } = await import("./push");
    await Promise.race([forgetPushOnSignOut(uid), new Promise((resolve) => setTimeout(resolve, 3000))]);
  }
  await fbSignOut(firebaseAuth());
}

export function watchAuthState(
  cb: (user: User | null) => void,
): () => void {
  // Runs from the root layout, so a throw here takes down every page —
  // including the marketing pages that never touch auth. With no env config
  // there is no app to watch: report "signed out" and let callers settle.
  if (!firebaseConfigured()) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        "[auth] Firebase is not configured — running signed-out. " +
          "Set NEXT_PUBLIC_FIREBASE_* in .env.local to enable sign-in.",
      );
    }
    cb(null);
    return () => {};
  }
  return onAuthStateChanged(firebaseAuth(), cb);
}

/**
 * Live subscription to `users/{uid}`.
 *
 * A snapshot listener rather than a one-shot read so that an admin verifying a
 * provider, or the user completing onboarding in another tab, updates the UI
 * without a reload. `cb(null)` means "no document yet" — the caller decides
 * whether that is a loading state or a missing profile.
 */
export function watchUserDoc(
  uid: string,
  cb: (profile: UserDoc | null) => void,
  onError?: (error: Error) => void,
): () => void {
  if (!firebaseConfigured()) {
    cb(null);
    return () => {};
  }

  return onSnapshot(
    doc(firestore(), COLLECTIONS.users, uid),
    (snap) => cb(snap.exists() ? toUserDoc(uid, snap.data()) : null),
    (error) => {
      if (process.env.NODE_ENV !== "production") {
        console.error("[auth] user document subscription failed:", error);
      }
      onError?.(error);
      cb(null);
    },
  );
}

/** Patch the caller's own profile. Role and verified are rejected by rules. */
export async function updateUserProfile(
  uid: string,
  patch: Partial<
    Pick<
      UserDoc,
      "displayName" | "photoURL" | "locale" | "onboarded" | "goals" | "consents" | "intake"
    >
  >,
): Promise<void> {
  await updateDoc(doc(firestore(), COLLECTIONS.users, uid), {
    ...patch,
    updatedAt: serverTimestamp(),
  });
}

/**
 * Permanently delete the signed-in account.
 *
 * Order matters and is not interchangeable. Firestore does not cascade, so the
 * subcollections must be cleared *before* the parent document, and the parent
 * document before the auth user — once the auth user is gone the security
 * rules no longer authorise deleting anything that is left, and the data is
 * stranded in the database forever.
 *
 * What the browser cannot delete — presence, a provider application and its
 * review, the listing, the payout wallet, notifications, the application's
 * files — goes when the parent document does: the cleanUpDeletedAccount
 * function clears it (functions/src/accountDeletion.ts, with the list in
 * app/lib/accountDeletion.ts).
 *
 * `clearData` is injected rather than imported so this module stays free of a
 * dependency on the wellbeing layer.
 */
export class RecentLoginRequiredError extends Error {
  constructor() {
    super(
      "For your security, please sign out and sign back in before deleting your account.",
    );
    this.name = "RecentLoginRequiredError";
  }
}

export async function deleteAccount(
  clearData: (uid: string) => Promise<void>,
): Promise<void> {
  const current = firebaseAuth().currentUser;
  if (!current) throw new Error("You are not signed in.");

  const uid = current.uid;

  await clearData(uid);
  await deleteDoc(doc(firestore(), COLLECTIONS.users, uid));

  try {
    await deleteUser(current);
  } catch (error) {
    // Firebase requires a recent credential for destructive account changes.
    // The Firestore data is already gone at this point, which is the right
    // trade: a stranded auth record is recoverable, stranded journal entries
    // are a privacy failure.
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      String((error as { code: unknown }).code).includes("requires-recent-login")
    ) {
      throw new RecentLoginRequiredError();
    }
    throw error;
  }
}
