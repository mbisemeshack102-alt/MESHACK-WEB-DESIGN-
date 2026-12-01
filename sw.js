self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "MESHACK WEB DESIGN", {
      body: data.body || "Ujumbe mpya",
      icon: "/",
      badge: "/",
      data: { url: data.url || "/" },
      vibrate: [200, 100, 200],
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || "/";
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