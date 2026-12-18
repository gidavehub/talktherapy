"use client";

import Link from "next/link";
import type { ComponentProps } from "react";
import { useAuth } from "./AuthProvider";
import { homeFor } from "../lib/routing";
import { TALK, beginDoorway, isTalk } from "../lib/talkDoorway";

/**
 * Where "Begin with TALK" goes for whoever is looking at it.
 *
 * Signed out → Talk, who brings sign-in up as she asks for it. A patient who
 * has not talked to her yet → Talk too: that is what the button says. Anyone
 * else → their own home, so a signed-in person is never asked to log in
 * again.
 *
 * This is only the TALK button. The way straight to the providers sits beside
 * it wherever it appears (the hero's second button, the header's Providers),
 * and nobody has to come through here to book (lib/routing).
 */
export function useStartHref(): string {
  const { user, profile } = useAuth();
  if (!user) return TALK;
  // Signed in but the profile is still loading: the app gate routes onward.
  if (!profile) return "/dashboard";
  if (profile.role === "patient" && !profile.onboarded) return TALK;
  return homeFor(profile);
}

export default function StartLink({ onClick, ...props }: Omit<ComponentProps<typeof Link>, "href">) {
  const href = useStartHref();
  const { user, ready } = useAuth();
  return (
    <Link
      {...props}
      href={href}
      onClick={(e) => {
        // Inside the tap: that is what lets her be heard on the next screen.
        // Not before the session is known: a returning person must not be
        // greeted with "please sign in" while their sign-in is restoring.
        if (ready && isTalk(href)) beginDoorway(Boolean(user), e);
        onClick?.(e);
      }}
    />
  );
}
