// Push only. Never cache authenticated pages or portfolio responses.
self.addEventListener("push", event => {
  if (!event.data) return;
  const { title, body, badge, target, tag, portfolio } = event.data.json();
  event.waitUntil(Promise.all([
    self.registration.showNotification(title, {
      // A newer alert replaces the last one of its kind. Without renotify it would do so silently.
      body, tag, renotify: true, icon: "/house-192.png", data: { target, portfolio },
    }),
    Number.isInteger(badge) && (badge ? navigator.setAppBadge?.(badge) : navigator.clearAppBadge?.()),
  ]));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const url = new URL("/", self.location.origin);
  const { target, portfolio } = event.notification.data;
  url.searchParams.set("reminder", target);
  if (portfolio) url.searchParams.set("portfolio", portfolio);
  // Open a fresh ledger without discarding unsaved edits in an existing window.
  event.waitUntil(self.clients.openWindow(url.href));
});
