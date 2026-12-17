import type { MetadataRoute } from "next";

/**
 * TALK as an installable app. Mostly so an iPhone can add it to the Home
 * Screen — iOS delivers web push notifications only to a site opened from
 * there (app/lib/push.ts) — and so Android shows TALK's name and icon when
 * somebody installs it.
 *
 * Opens on /sign-in, which sends a signed-in person straight to where their
 * role belongs (afterSignIn — a provider's messages, staff's overview, a
 * patient's dashboard) and asks anybody else to sign in.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "TALK",
    short_name: "TALK",
    description: "Mental wellbeing support for The Gambia.",
    start_url: "/sign-in",
    scope: "/",
    display: "standalone",
    background_color: "#FBF7F1",
    theme_color: "#4A3530",
    icons: [
      { src: "/brand/icon.png", sizes: "256x256", type: "image/png", purpose: "any" },
      { src: "/brand/icon.png", sizes: "256x256", type: "image/png", purpose: "maskable" },
    ],
  };
}
