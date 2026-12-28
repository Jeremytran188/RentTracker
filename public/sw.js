// Push only. Never cache authenticated pages or portfolio responses.
self.addEventListener("push", event => {
  if (!event.data) return;
  const { title, body, badge, target, tag } = event.data.json();
  event.waitUntil(Promise.all([
    self.registration.showNotification(title, {
      body, tag, icon: "/house-192.png", data: { target },
    }),
    Number.isInteger(badge) && (badge ? navigator.setAppBadge?.(badge) : navigator.clearAppBadge?.()),
  ]));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const url = new URL("/", self.location.origin);
  url.searchParams.set("reminder", event.notification.data.target);
  // Open a fresh ledger without discarding unsaved edits in an existing window.
  event.waitUntil(self.clients.openWindow(url.href));
});
