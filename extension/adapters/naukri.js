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

  const GENERIC_TITLE_RE = /^(naukri|naukri\.com|naukri toptier|naukri aurus|job listings?)$/i;

  function isUsableText(txt) {
    return Boolean(txt && !GENERIC_TITLE_RE.test(txt.trim()));
  }

  function parseFromTitle() {
    const title = (document.title || "")
      .replace(/\s*\|\s*Naukri\.com.*$/i, "")
      .replace(/\s*-\s*Naukri\.com.*$/i, "")
      .trim();
    if (!isUsableText(title)) return {};
    // Pattern: "Role - Company - Location - ..."
    const parts = title.split(/\s+-\s+/).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2 && isUsableText(parts[0])) {
      return {
        role: parts[0],
        company: isUsableText(parts[1]) ? parts[1] : "",
        location: parts[2] || "",
      };
    }
    return isUsableText(title) ? { role: title } : {};
  }

  function parseFromUrlSlug() {
    // Matches /job-listings-<slug>-<id> and /aurus/job-listings-<slug>-<id>
    const m = window.location.pathname.match(/\/job-listings-(.+?)-\d{6,}$/i);
    if (m) {
      const cleaned = m[1].replace(/-\d+-to-\d+-years?$/i, "").replace(/-fresher$/i, "");
      const words = cleaned.split("-").filter(Boolean);
      if (words.length) {
        return { role: words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ") };
      }
    }
    // Numeric-only URL: /aurus/job-listings-211226014866
    const idMatch = window.location.pathname.match(/\/job-listings-(\d{6,})$/i);
    if (idMatch) {
      return { role: `Naukri Job ${idMatch[1]}` };
    }
    return {};
  }

  function parseAurusFromText() {
    // Naukri Aurus (Next.js) renders clean lines in document.body.innerText:
    //   Job\n<Company>\n<rating>\n<industry>\n<Role>\n...
    const raw = (document.body && document.body.innerText ? document.body.innerText : "").trim();
    if (!raw) return {};
    const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const out = {};

    const jobIdx = lines.findIndex((l) => /^job$/i.test(l));
    if (jobIdx >= 0 && lines[jobIdx + 1]) {
      const comp = lines[jobIdx + 1];
      if (isUsableText(comp) && comp.length <= 80 && !/^(job description|apply|quick apply)/i.test(comp)) {
        out.company = comp;
      }
      // Scan next few lines for role (skip rating like "4.4", review count, and short tags)
      for (let i = jobIdx + 2; i < Math.min(jobIdx + 8, lines.length); i++) {
        const line = lines[i];
        if (/^\d+(\.\d+)?$/.test(line)) continue;
        if (/star|reviews?|\d+\s*y(ea)?rs?|not disclosed|₹|\bago\b|apply|save|share/i.test(line)) continue;
        if (/^(it services|software|internet|fintech|consulting|banking|financial|healthcare|analytics)/i.test(line)) continue;
        if (line.length >= 4 && line.length <= 100 && isUsableText(line)) {
          out.role = line;
          break;
        }
      }
    }

    // Fallback 1: "All about us\n<Company>" section (present on Naukri Aurus / TopTier pages)
    if (!out.company) {
      const aboutIdx = lines.findIndex((l) => /^(all about us|about the company)$/i.test(l));
      if (aboutIdx >= 0 && lines[aboutIdx + 1]) {
        const comp = lines[aboutIdx + 1];
        if (isUsableText(comp) && comp.length <= 80) {
          out.company = comp;
        }
      }
    }

    // Fallback 2: explicit role label inside JD text
    if (!out.role) {
      const roleMatch = raw.match(/\b(?:job title|role title|position|opportunity description)\s*[:\-]?\s*([^\r\n|]{4,80})/i);
      if (roleMatch) {
        const candidate = roleMatch[1].trim();
        if (isUsableText(candidate)) out.role = candidate;
      }
    }

    // Fallback 3: "Location: <City>" line inside JD
    const locMatch = raw.match(/\bLocation\s*:\s*([^\r\n|]{2,60})/i);
    if (locMatch) {
      out.location = locMatch[1].trim();
    }

    // Capture JD body, stopping before footer boilerplate if present
    const jdIdx = raw.search(/\bJob Description\b/i);
    let jdBody = jdIdx >= 0 ? raw.slice(jdIdx) : raw;
    const footerIdx = jdBody.search(/\b(Social links|All trademarks are the property)\b/i);
    if (footerIdx > 100) {
      jdBody = jdBody.slice(0, footerIdx);
    }
    if (jdBody.trim().length > 120) {
      out.jd = jdBody.slice(0, 20000).trim();
    }

    return out;
  }

  function extractJobData(buttonEl) {
    const ld = readJsonLdJob();
    const fromTitle = parseFromTitle();
    const fromSlug = parseFromUrlSlug();
    const isAurus = window.location.pathname.includes("/aurus/");
    const fromAurus = isAurus ? parseAurusFromText() : {};

    const roleSelectors = [
      '[style*="view-transition-name: job-title"]',
      '[style*="view-transition-name:job-title"]',
      '[class*="text-headline24"]',
      'h1[class*="jd-header-title"]',
      'h1[class*="title"]',
      "h1",
      'h2[class*="title"]',
      "h2",
      "h3",
    ];
    const NON_ROLE_HEADING_RE = /^(job description|all about us|about us|about the company|key skills|skills|expertise|role summary|overview|required skills|responsibilities|qualifications|social links|apply|quick apply|similar jobs|recommended jobs|benefits|perks)/i;
    let role = isUsableText(ld.role) ? ld.role : "";
    if (!role) {
      for (const sel of roleSelectors) {
        for (const node of document.querySelectorAll(sel)) {
          const txt = cleanText(node);
          if (isUsableText(txt) && txt.length >= 4 && txt.length <= 100 && !NON_ROLE_HEADING_RE.test(txt)) {
            role = txt;
            break;
          }
        }
        if (role) break;
      }
    }
    if (!role) role = fromTitle.role || fromAurus.role || fromSlug.role || "";

    const companySelectors = [
      '[class*="jd-header-comp-name"] a',
      '[class*="jd-header-comp-name"]',
      'a[class*="comp-name"]',
      '[class*="comp-name"]',
      'a[href*="-jobs-careers-"]',
      'a[href*="/company/"]',
    ];
    let company = ld.company || "";
    if (!company) {
      for (const sel of companySelectors) {
        const txt = cleanText(document.querySelector(sel));
        if (txt && txt.length <= 80 && isUsableText(txt)) {
          company = txt;
          break;
        }
      }
    }
    if (!company) company = fromTitle.company || fromAurus.company || "";

    let location = ld.location || "";
    if (!location) {
      const locNode = document.querySelector('[class*="jhc__location"], [class*="locWdth"], [class*="location"]');
      location = cleanText(locNode);
    }
    if (!location) location = fromTitle.location || fromAurus.location || "";

    // Capture full job description text (for saving jd.md locally)
    let jd = "";
    const jdSelectors = [
      '[class*="dang-inner-html"]',
      '[class*="job-desc"]',
      '[class*="jd-desc"]',
      'section[class*="styles_job-desc-container"]',
      "main",
    ];
    for (const sel of jdSelectors) {
      const node = document.querySelector(sel);
      if (node && node.innerText && node.innerText.trim().length > 120) {
        jd = node.innerText.trim().slice(0, 20000);
        break;
      }
    }
    if (!jd && fromAurus.jd) jd = fromAurus.jd;

    const btnText = cleanText(buttonEl);
    const applyType = /company site/i.test(btnText) ? "external" : "naukri";

    return {
      source: "Naukri",
      company,
      role,
      location,
      url: window.location.href,
      apply_type: applyType,
      jd,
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
