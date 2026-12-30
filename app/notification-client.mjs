import { locale } from "./i18n.mjs";

export async function pushRequest(cloud, action, subscription, settings) {
  const { data: { session } } = await cloud.auth.getSession();
  if (!session) throw Error("Signed out");
  const response = await fetch("/api/push", {
    method: "POST",
    headers: { Authorization: "Bearer " + session.access_token, "Content-Type": "application/json" },
    body: JSON.stringify({ action, subscription, language: locale(), ...settings }),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw Error(String(response.status));
  if (response.status !== 204) return response.json();
}

export async function clearDevice(cloud) {
  try {
    const registration = await navigator.serviceWorker?.getRegistration("/");
    const subscription = await registration?.pushManager?.getSubscription();
    if (subscription) {
      const remove = cloud && pushRequest(cloud, "remove", subscription).catch(() => {});
      await subscription.unsubscribe();
      await remove;
    }
    const notifications = await registration?.getNotifications?.();
    notifications?.forEach(notification => notification.close());
  } catch { /* Sign-out must work even when the push service is unavailable. */ }
  await navigator.clearAppBadge?.().catch(() => {});
}
