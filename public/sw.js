/*
 * TALK's service worker. It does one job: show a push notification, and open
 * the right page when it is tapped.
 *
 * Nothing is cached here and no request goes through it — TALK is not an
 * offline app, and a worker that caches pages is how people end up looking at
 * yesterday's version of a screen about their own care.
 *
 * Pushes come from Firebase Cloud Messaging (functions/src/push.ts), which
 * wraps what we send in its own envelope: { data: { title, body, href, tag },
 * from, fcmMessageId, ... }. Only `data` is ours. Every push must show a
 * notification — the browser takes the permission back from a site whose
 * pushes arrive silently — so a push with nothing readable in it still says
 * something.
 *
 * Served with no-cache (next.config.ts), so a change here reaches everybody on
 * their next visit.
 */

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

function readPush(event) {
  try {
    const payload = event.data ? event.data.json() : {};
    return payload && typeof payload.data === "object" && payload.data ? payload.data : payload || {};
  } catch {
    return {};
  }
}

/** Only a path on this site. A push can never send somebody somewhere else. */
function safePath(href) {
  return typeof href === "string" && href.startsWith("/") && !href.startsWith("//") ? href : "/";
}

self.addEventListener("push", (event) => {
  const data = readPush(event);
  const title = typeof data.title === "string" && data.title ? data.title : "TALK";
  const body = typeof data.body === "string" ? data.body : "";
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/brand/icon.png",
      badge: "/brand/icon.png",
      // One per subject: a second notice about the same application replaces
      // the first rather than stacking up under it.
      tag: typeof data.tag === "string" && data.tag ? data.tag : undefined,
      renotify: Boolean(data.tag),
      data: { href: safePath(data.href) },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const href = safePath(event.notification.data && event.notification.data.href);
  const target = new URL(href, self.location.origin).href;
  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      // A TALK tab that is already open is used, rather than opening another.
      for (const client of open) {
        if (new URL(client.url).origin !== self.location.origin) continue;
        await client.focus();
        if ("navigate" in client) await client.navigate(target).catch(() => {});
        return;
      }
      await self.clients.openWindow(target);
    })(),
  );
});
