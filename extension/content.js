(() => {
  const TOAST_ID = "naukri-local-tracker-toast";
  const APPLY_LABEL_RE = /^(apply|apply on company site|quick apply|easy apply)$/i;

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

  function readJsonLdJob() {
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const s of scripts) {
      try {
        const parsed = JSON.parse(s.textContent || "{}");
        const items = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of items) {
          if (item && (item["@type"] === "JobPosting" || (Array.isArray(item["@type"]) && item["@type"].includes("JobPosting")))) {
            const loc = item.jobLocation;
            let location = "";
            if (Array.isArray(loc) && loc[0]?.address?.addressLocality) {
              location = loc[0].address.addressLocality;
            } else if (loc?.address?.addressLocality) {
              location = loc.address.addressLocality;
            }
            return {
              role: (item.title || "").trim(),
              company: (item.hiringOrganization?.name || "").trim(),
              location: location.trim(),
            };
          }
        }
      } catch {
        // Ignore invalid JSON-LD blocks
      }
    }
    return {};
  }

  function extractJobData(buttonEl) {
    const ld = readJsonLdJob();

    const roleSelectors = [
      'h1[class*="jd-header-title"]',
      'h1[class*="title"]',
      "h1",
    ];
    let role = ld.role || "";
    if (!role) {
      for (const sel of roleSelectors) {
        const txt = cleanText(document.querySelector(sel));
        if (txt) {
          role = txt;
          break;
        }
      }
    }

    const companySelectors = [
      '[class*="jd-header-comp-name"] a',
      '[class*="jd-header-comp-name"]',
      'a[class*="comp-name"]',
      '[class*="comp-name"]',
    ];
    let company = ld.company || "";
    if (!company) {
      for (const sel of companySelectors) {
        const txt = cleanText(document.querySelector(sel));
        if (txt) {
          company = txt;
          break;
        }
      }
    }

    let location = ld.location || "";
    if (!location) {
      const locNode = document.querySelector('[class*="jhc__location"], [class*="locWdth"], [class*="location"]');
      location = cleanText(locNode);
    }

    const btnText = cleanText(buttonEl);
    const applyType = /company site/i.test(btnText) ? "external" : "naukri";

    return {
      company,
      role,
      location,
      url: window.location.href,
      apply_type: applyType,
    };
  }

  function findApplyButton(target) {
    if (!target || !target.closest) return null;
    const candidate = target.closest("button, a, [role='button']");
    if (!candidate) return null;

    const label = cleanText(candidate);
    if (APPLY_LABEL_RE.test(label)) return candidate;

    const idAndClass = `${candidate.id || ""} ${candidate.className || ""}`;
    if (/\bapply\b/i.test(idAndClass) && /apply/i.test(label) && label.length <= 32) {
      return candidate;
    }
    return null;
  }

  let lastClickAt = 0;
  let lastClickUrl = "";

  document.addEventListener(
    "click",
    (event) => {
      const btn = findApplyButton(event.target);
      if (!btn) return;

      const now = Date.now();
      if (window.location.href === lastClickUrl && now - lastClickAt < 2000) {
        return;
      }
      lastClickAt = now;
      lastClickUrl = window.location.href;

      const payload = extractJobData(btn);
      if (!payload.company && !payload.role) {
        showToast("Naukri Tracker: couldn't read job title/company", "error");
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
            showToast(`Logged: ${payload.company} — ${payload.role}`, "ok");
          }
        })
        .catch(() => {
          showToast("Tracker offline — run receiver.py", "error");
        });
    },
    true
  );
})();
