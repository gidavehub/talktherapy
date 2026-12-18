import { redirect } from "next/navigation";

/**
 * Onboarding is no longer a step of its own. The dashboard offers somebody
 * new both ways to begin — choose a provider, or talk to TALK first — and
 * the app gate sends anybody signed out to sign in on the way.
 *
 * Kept as a redirect so old links and bookmarks still land somewhere useful.
 */
export default function OnboardingPage() {
  redirect("/dashboard");
}
