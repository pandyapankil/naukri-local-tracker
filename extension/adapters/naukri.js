(() => {
  const { cleanText, shouldSkipDuplicateClick, sendApply } = window.__localJobTracker;
  const APPLY_LABEL_RE = /^(apply|apply now|apply on company site|quick apply|easy apply)$/i;
  const APPLY_SLIDER_RE = /\b(quick apply|easy apply|apply on company site|apply now)\b/i;

  function readJsonLdJob() {
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const s of scripts) {
      try {
        const parsed = JSON.parse(s.textContent || "{}");
        const items = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of items) {
          if (
            item &&
            (item["@type"] === "JobPosting" ||
              (Array.isArray(item["@type"]) && item["@type"].includes("JobPosting")))
          ) {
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
      source: "Naukri",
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
    if (candidate.disabled || candidate.getAttribute("aria-disabled") === "true") return null;

    const label = cleanText(candidate);
    // Exact button label match
    if (APPLY_LABEL_RE.test(label)) return candidate;

    // Naukri Next.js animated button contains multiple sliding spans (e.g. "Quick applyApplied")
    if (label.length <= 64 && APPLY_SLIDER_RE.test(label)) return candidate;

    // Check individual child spans inside animated buttons
    const spans = candidate.querySelectorAll("span");
    for (const s of spans) {
      if (APPLY_LABEL_RE.test(cleanText(s))) return candidate;
    }

    const idAndClass = `${candidate.id || ""} ${candidate.className || ""}`;
    if (/\bapply\b/i.test(idAndClass) && /apply/i.test(label) && label.length <= 64) {
      return candidate;
    }
    return null;
  }

  document.addEventListener(
    "click",
    (event) => {
      const btn = findApplyButton(event.target);
      if (!btn) return;
      if (shouldSkipDuplicateClick(`naukri:${window.location.href}`)) return;
      sendApply(extractJobData(btn));
    },
    true
  );
})();
