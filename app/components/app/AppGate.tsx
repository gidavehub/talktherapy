"use client";

import { useEffect } from "react";
import { isLeaving } from "../../lib/signOutFlow";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "../AuthProvider";
import AppShell from "../ui/AppShell";
import LogoLoader from "../ui/LogoLoader";
import { ADMIN_NAV, PATIENT_NAV, PROVIDER_NAV, PROVIDER_PENDING_NAV } from "../../lib/nav";
import { useUnreadCount } from "../../lib/useUnread";
import { useStaffQueues } from "../../lib/useStaffQueues";
import { signInHref } from "../../lib/routing";

/**
 * Gate + chrome for the signed-in app, both sides of it.
 *
 * Two things have to be true before a screen here renders: auth has settled,
 * and someone is signed in. A provider not yet approved is held to their
 * application. A patient is NOT held anywhere: talking to TALK is one way to
 * begin, never a toll gate in front of the providers (2026-12-18). Somebody
 * who signs up and goes straight to booking gets every screen.
 *
 * Patients and providers share this gate and this shell, and differ only in
 * which navigation they get. The alternative — a second route group with its
 * own gate — would mean two copies of the chat surface, and the first thing a
 * provider needs is the conversation a patient has already started.
 *
 * This is a UX layer, not a security boundary — Firebase auth state is
 * client-side, so there is no server redirect to lean on. Enforcement is
 * firestore.rules; a bypassed guard still cannot read anyone's data.
 */
function Splash({ label }: { label: string }) {
  return (
    <div className="min-h-screen grid place-items-center bg-[var(--background)] px-6">
      <LogoLoader label={label} />
    </div>
  );
}

/**
 * What a provider can reach before their application is approved: their own
 * settings, and nothing that assumes they are live — no inbox nobody can
 * write to, no hours nobody can book, no earnings. Everything else is the
 * application, at /apply.
 */
function openBeforeApproval(pathname: string): boolean {
  return pathname === "/settings" || pathname.startsWith("/settings/");
}

export default function AppGate({ children }: { children: React.ReactNode }) {
  const { user, profile, ready } = useAuth();
  const unread = useUnreadCount();
  const router = useRouter();
  const pathname = usePathname();
  const queues = useStaffQueues(profile?.role === "admin", pathname);

  useEffect(() => {
    if (!ready) return;

    if (!user) {
      // Signing out (or deleting the account) leaves for the landing page;
      // do not chase it to the sign-in screen. Said again here rather than
      // just returning: a person who pressed Back straight after signing out
      // would otherwise sit on this splash for good.
      if (isLeaving()) {
        router.replace("/");
        return;
      }
      // To the sign-in page, carrying the attempted path so they come
      // straight back here afterwards.
      router.replace(signInHref(pathname));
      return;
    }

    // Signed in but no document yet — the Firestore write is still in flight
    // on a fresh sign-up. Wait for it.
    if (!profile) return;

    // A provider not yet approved has one job here, and it is the application.
    if (profile.role === "provider" && !profile.verified && !openBeforeApproval(pathname)) {
      router.replace("/apply");
    }
  }, [ready, user, profile, router, pathname]);

  if (!ready) return <Splash label="Checking your session" />;
  if (!user) return <Splash label="Taking you to sign in" />;
  if (!profile) return <Splash label="Loading your profile" />;

  const isProvider = profile.role === "provider";
  if (isProvider && !profile.verified && !openBeforeApproval(pathname)) {
    return <Splash label="Opening your application" />;
  }

  // Messages carries the count of what is waiting, on both sides of the app;
  // for staff, so do the queues that wait on them.
  const roleNav = isProvider
    ? profile.verified
      ? PROVIDER_NAV
      : PROVIDER_PENDING_NAV
    : profile.role === "admin"
      ? ADMIN_NAV
      : PATIENT_NAV;
  const counts: Record<string, number> = {
    "/chats": unread,
    "/admin/providers": queues.providers,
    "/admin/support": queues.support,
    "/admin/review": queues.review,
  };
  const nav = roleNav.map((item) => {
    const badge = counts[item.href] ?? 0;
    return badge > 0 ? { ...item, badge } : item;
  });

  // Staff pages are tables and charts; they get the wide column.
  const staffPage = pathname === "/admin" || pathname.startsWith("/admin/");

  return (
    <AppShell nav={nav} wide={staffPage}>
      {children}
    </AppShell>
  );
}
