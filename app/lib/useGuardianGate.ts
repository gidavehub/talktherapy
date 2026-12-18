"use client";

import { useCallback, useState } from "react";
import { useAuth } from "../components/AuthProvider";
import { updateUserProfile } from "./auth";
import { EMPTY_INTAKE, isMinor, type AgeRange } from "./matching";

/**
 * Somebody under 18 needs a parent or guardian to sign before their first
 * contact with a provider — messaging them, or booking a session.
 *
 * `guard(then)` runs `then` straight away for everyone else. For a minor with
 * no guardian form on file it opens the form instead, and runs `then` once it
 * is signed, so the tap they made is not lost.
 *
 * Knowing who is under 18 used to come free: everybody talked to TALK first,
 * and she asks. Now TALK is optional (2026-12-18), a patient who went
 * straight to the providers has never said. So a patient whose age is not
 * on file is asked it — one tap, once — before that first contact, and the
 * answer goes where TALK's would have (`intake.ageRange`, and `minor`,
 * derived from it and sticky). Under 18, the guardian form follows; the
 * server's bookSlot reads the same field, so it holds there too.
 *
 * `then` receives whether they are a minor as of the answer just given: a
 * caller that writes the under-18 flag onto a new chat must not read it from
 * a profile that has not caught up yet.
 *
 * What this never gates: the conversation with Talk, and help. A child in
 * danger reaches the emergency numbers whether or not the form is done — the
 * form itself carries them, and closing it is always one tap.
 *
 * Callers render `<GuardianConsentModal {...gate.modal} />`.
 */
export type GateStep = "age" | "guardian";

export function useGuardianGate() {
  const { user, profile } = useAuth();
  const intake = profile?.intake ?? null;
  const minor = isMinor(intake);
  /** A patient who has never said how old they are. */
  const ageUnknown = profile?.role === "patient" && !intake?.ageRange && !minor;
  const needed = minor && !profile?.consents?.guardianConsent;
  const [pending, setPending] = useState<{ step: GateStep; then: ((minor: boolean) => void) | null } | null>(null);

  const guard = useCallback(
    (then?: (minor: boolean) => void): boolean => {
      if (ageUnknown) {
        setPending({ step: "age", then: then ?? null });
        return false;
      }
      if (!needed) {
        then?.(minor);
        return true;
      }
      setPending({ step: "guardian", then: then ?? null });
      return false;
    },
    [ageUnknown, minor, needed],
  );

  const onClose = useCallback(() => setPending(null), []);
  const onRecorded = useCallback(() => {
    const next = pending?.then;
    setPending(null);
    next?.(true);
  }, [pending]);

  /** Their answer to "how old are you?": saved, then on to the form or the tap they made. */
  const onAge = useCallback(
    async (ageRange: AgeRange) => {
      if (!user) return;
      const nowMinor = minor || ageRange === "under-18";
      await updateUserProfile(user.uid, {
        intake: { ...EMPTY_INTAKE, ...intake, ageRange, minor: nowMinor },
      });
      const then = pending?.then ?? null;
      if (nowMinor && !profile?.consents?.guardianConsent) {
        setPending({ step: "guardian", then });
        return;
      }
      setPending(null);
      then?.(nowMinor);
    },
    [intake, minor, pending, profile?.consents?.guardianConsent, user],
  );

  return {
    /** A minor with no guardian form on file. */
    needed,
    guard,
    /** Open the form with nothing waiting on it. */
    ask: useCallback(() => setPending({ step: "guardian", then: null }), []),
    modal: {
      open: pending !== null,
      step: pending?.step ?? "guardian",
      onClose,
      onRecorded,
      onAge,
      language: intake?.language ?? null,
    },
  };
}
