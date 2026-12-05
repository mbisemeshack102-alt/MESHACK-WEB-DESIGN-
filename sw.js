self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  const scopeUrl = self.registration.scope;
  const iconUrl = new URL("favicon.ico", scopeUrl).toString();
  const targetUrl = new URL(data.url || "./", scopeUrl).toString();
  event.waitUntil(
    self.registration.showNotification(data.title || "MESHACK WEB DESIGN", {
      body: data.body || "Ujumbe mpya",
      icon: iconUrl,
      badge: iconUrl,
      data: { url: targetUrl },
      vibrate: [200, 100, 200],
    })
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = new URL(event.notification.data?.url || "./", self.registration.scope).toString();
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      for (const windowClient of windows) {
        if ("focus" in windowClient) {
          windowClient.navigate(targetUrl);
          return windowClient.focus();
        }
      }
      return clients.openWindow(targetUrl);
    })
  );
});
