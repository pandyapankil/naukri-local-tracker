(() => {
  const TOAST_ID = "local-job-tracker-toast";

  function showToast(text, kind = "info") {
    let el = document.getElementById(TOAST_ID);
    if (!el) {
      el = document.createElement("div");
      el.id = TOAST_ID;
      Object.assign(el.style, {
        position: "fixed",
        right: "18px",
        bottom: "18px",
        zIndex: "2147483647",
        padding: "10px 14px",
        borderRadius: "8px",
        fontFamily: "system-ui, -apple-system, sans-serif",
        fontSize: "13px",
        fontWeight: "600",
        color: "#ffffff",
        boxShadow: "0 4px 14px rgba(0,0,0,0.25)",
        transition: "opacity 0.25s ease",
      });
      document.body.appendChild(el);
    }

    const colors = {
      ok: "#15803d",
      skip: "#b45309",
      error: "#b91c1c",
      info: "#1f2937",
    };
    el.style.background = colors[kind] || colors.info;
    el.style.opacity = "1";
    el.textContent = text;

    clearTimeout(el._hideTimer);
    el._hideTimer = setTimeout(() => {
      el.style.opacity = "0";
    }, 3500);
  }

  function cleanText(node) {
    return (node && node.textContent ? node.textContent : "").replace(/\s+/g, " ").trim();
  }

  let lastClickAt = 0;
  let lastClickKey = "";

  function shouldSkipDuplicateClick(key, windowMs = 2000) {
    const now = Date.now();
    if (key === lastClickKey && now - lastClickAt < windowMs) {
      return true;
    }
    lastClickAt = now;
    lastClickKey = key;
    return false;
  }

  function sendApply(payload) {
    if (!payload.company && !payload.role && !payload.url) {
      showToast("Job Tracker: couldn't read job details", "error");
      return;
    }

    browser.runtime
      .sendMessage({ type: "LOG_APPLY", payload })
      .then((res) => {
        if (!res || !res.ok) {
          showToast("Tracker offline — run receiver.py", "error");
          return;
        }
        if (res.data && res.data.duplicate) {
          showToast(`Already logged: ${payload.company}`, "skip");
        } else {
          showToast(`Logged (${payload.source}): ${payload.company} — ${payload.role}`, "ok");
        }
      })
      .catch(() => {
        showToast("Tracker offline — run receiver.py", "error");
      });
  }

  window.__localJobTracker = {
    showToast,
    cleanText,
    shouldSkipDuplicateClick,
    sendApply,
  };
})();
