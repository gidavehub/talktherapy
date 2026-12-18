"use client";

import PushNotifications from "@/components/app/PushNotifications";

/**
 * Notifications, per device: a phone and a laptop each say yes for
 * themselves, because the browser asks each one separately.
 */
export default function NotificationSettingsPage() {
  return (
    <div className="max-w-[640px] space-y-6">
      <PushNotifications variant="settings" />
      <p className="text-[12.5px] leading-relaxed text-[var(--muted)]">
        A notification says only that there is news — for example that your application has been approved — never what
        anyone wrote to you. Everything is still shown inside TALK, under the bell, whether notifications are on or off.
      </p>
      <p className="text-[12.5px] leading-relaxed text-[var(--muted)]">
        We also email the address you sign in with when there is something you need to know: a receipt when you pay, a
        confirmation and a reminder for each session, news about a provider application, and when your money is sent.
        Emails never carry anything you said to TALK or to a provider.
      </p>
    </div>
  );
}
