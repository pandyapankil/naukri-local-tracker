const RECEIVER_URL = "http://127.0.0.1:8765/apply";

browser.runtime.onMessage.addListener((message) => {
  if (!message || message.type !== "LOG_APPLY") {
    return undefined;
  }

  return fetch(RECEIVER_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(message.payload),
  })
    .then(async (res) => {
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, status: res.status, data };
    })
    .catch((err) => ({ ok: false, offline: true, error: String(err) }));
});
