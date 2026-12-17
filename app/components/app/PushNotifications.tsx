"use client";

import { useState, useSyncExternalStore } from "react";
import Button from "../ui/Button";
import { useToast } from "../ui/Toast";
import { useAuth } from "../AuthProvider";
import { disablePush, enablePush, pushState, type PushState } from "@/lib/push";

/**
 * Notifications on this device — on, off, or why not.
 *
 * Two presentations of one control: "prompt", a card that asks (shown to a
 * provider waiting on their application, the moment it matters most), and
 * "settings", the same thing with a way to turn it off again.
 *
 * The browser asks its own question when "Turn on" is tapped; nothing here
 * asks by itself. A browser that is asked unprompted on page load learns to
 * answer no for everyone.
 */

const CHANGED = "talk:push-changed";

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange);
  // The permission can also change in the browser's own settings.
  let status: PermissionStatus | null = null;
  navigator.permissions
    ?.query({ name: "notifications" })
    .then((s) => {
      status = s;
      s.addEventListener("change", onChange);
    })
    .catch(() => {});
  return () => {
    window.removeEventListener(CHANGED, onChange);
    status?.removeEventListener("change", onChange);
  };
}

function usePushState(): PushState {
  return useSyncExternalStore(subscribe, pushState, () => "unsupported");
}

const WHY_NOT: Partial<Record<PushState, string>> = {
  unsupported: "This browser cannot show notifications. Chrome, Edge, Firefox or Safari can — you will still see everything inside TALK.",
  "needs-install":
    "On an iPhone or iPad, add TALK to your Home Screen first: tap Share, then “Add to Home Screen”, and open TALK from there.",
  blocked:
    "Notifications are blocked for TALK in this browser. To allow them, open the site settings (the icon beside the address) and set Notifications to Allow.",
};

export default function PushNotifications({
  variant,
  title = "Hear from us the moment it happens",
  body = "We will send a notification to this device when anything changes — so you do not have to keep checking.",
  className = "",
}: {
  variant: "prompt" | "settings";
  title?: string;
  body?: string;
  className?: string;
}) {
  const { user } = useAuth();
  const toast = useToast();
  const state = usePushState();
  const [busy, setBusy] = useState(false);

  // Asking is pointless where it cannot work, and nagging once it is on.
  if (variant === "prompt" && (state === "on" || state === "unsupported")) return null;

  async function turnOn() {
    if (!user) return;
    setBusy(true);
    try {
      const next = await enablePush(user.uid);
      if (next === "on") toast.success("Notifications are on for this device.");
      else if (next === "blocked") toast.error("Notifications were blocked. You can allow them in the browser's site settings.");
    } catch {
      toast.error("Notifications could not be turned on. Check your connection and try again.");
    } finally {
      window.dispatchEvent(new Event(CHANGED));
      setBusy(false);
    }
  }

  async function turnOff() {
    if (!user) return;
    setBusy(true);
    try {
      await disablePush(user.uid);
      toast.success("Notifications are off for this device.");
    } catch {
      toast.error("That did not work. Try again.");
    } finally {
      window.dispatchEvent(new Event(CHANGED));
      setBusy(false);
    }
  }

  const why = WHY_NOT[state];

  return (
    <section className={`rounded-[26px] bg-[var(--surface)] p-6 shadow-[var(--shadow-card)] md:p-7 ${className}`}>
      {variant === "settings" ? <p className="eyebrow">This device</p> : null}
      <h2 className={`font-display text-[20px] font-medium leading-tight ${variant === "settings" ? "mt-3" : ""}`}>
        {variant === "settings" ? "Notifications" : title}
      </h2>
      <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--muted)]">
        {variant === "settings"
          ? state === "on"
            ? "On. This device is told when TALK has news for you, such as a decision on an application. Never what anyone wrote."
            : "Off. Turn them on to be told when TALK has news for you, without keeping it open."
          : body}
      </p>
      {why ? <p className="mt-3 text-[13px] leading-relaxed">{why}</p> : null}
      {state === "off" ? (
        <Button className="mt-5" size="sm" onClick={() => void turnOn()} loading={busy}>
          Turn on notifications
        </Button>
      ) : null}
      {state === "on" && variant === "settings" ? (
        <Button className="mt-5" size="sm" variant="secondary" onClick={() => void turnOff()} loading={busy}>
          Turn off on this device
        </Button>
      ) : null}
    </section>
  );
}
