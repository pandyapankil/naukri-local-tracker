(() => {
  const { cleanText, shouldSkipDuplicateClick, sendApply } = window.__localJobTracker;
  const SUBMIT_RE = /^submit application$/i;
  const EXTERNAL_APPLY_RE = /^apply(\s+on\s+company\s+site)?$/i;

  function getCanonicalJobUrl() {
    const url = new URL(window.location.href);
    const currentJobId = url.searchParams.get("currentJobId");
    if (currentJobId && /^\d+$/.test(currentJobId)) {
      return `https://www.linkedin.com/jobs/view/${currentJobId}/`;
    }
    const match = url.pathname.match(/\/jobs\/view\/(\d+)/);
    if (match) {
      return `https://www.linkedin.com/jobs/view/${match[1]}/`;
    }
    return `${url.origin}${url.pathname}`;
  }

  function extractFromSelectors(root, selectors) {
    for (const sel of selectors) {
      const txt = cleanText(root.querySelector(sel));
      if (txt) return txt;
    }
    return "";
  }

  function extractJobData(applyType) {
    const scope =
      document.querySelector(".jobs-search__job-details--wrapper") ||
      document.querySelector(".job-view-layout") ||
      document.querySelector(".scaffold-layout__detail") ||
      document;

    let role = extractFromSelectors(scope, [
      ".job-details-jobs-unified-top-card__job-title h1",
      ".job-details-jobs-unified-top-card__job-title a",
      ".job-details-jobs-unified-top-card__job-title",
      ".jobs-unified-top-card__job-title",
      ".t-24.job-details-jobs-unified-top-card__job-title",
      "h1",
    ]);

    let company = extractFromSelectors(scope, [
      ".job-details-jobs-unified-top-card__company-name a",
      ".job-details-jobs-unified-top-card__company-name",
      ".jobs-unified-top-card__company-name a",
      ".jobs-unified-top-card__company-name",
      'a[href*="/company/"]',
    ]);

    let location = extractFromSelectors(scope, [
      ".job-details-jobs-unified-top-card__primary-description-container .tvm__text",
      ".job-details-jobs-unified-top-card__bullet",
      ".jobs-unified-top-card__bullet",
      ".job-details-jobs-unified-top-card__workplace-type",
    ]);

    // Fallback: Easy Apply modal header ("Apply to <Company>")
    if (!company) {
      const modalTitle = cleanText(document.querySelector("#jobs-apply-header, .jobs-easy-apply-modal h2"));
      const m = modalTitle.match(/^apply to\s+(.+)$/i);
      if (m) company = m[1].trim();
    }

    // Capture full job description text (for saving jd.md locally)
    let jd = "";
    const jdNode =
      scope.querySelector("#job-details, .jobs-description__content, .jobs-description-content__text") ||
      document.querySelector("#job-details, .jobs-description__content");
    if (jdNode && jdNode.innerText && jdNode.innerText.trim().length > 120) {
      jd = jdNode.innerText.trim().slice(0, 20000);
    }

    return {
      source: "LinkedIn",
      company,
      role,
      location,
      url: getCanonicalJobUrl(),
      apply_type: applyType,
      jd,
    };
  }

  function classifyButton(target) {
    if (!target || !target.closest) return null;
    const btn = target.closest("button, a, [role='button']");
    if (!btn) return null;

    const label = cleanText(btn);
    const aria = (btn.getAttribute("aria-label") || "").trim();

    // Easy Apply final submit button (ignore the initial "Easy Apply" button that only opens the modal)
    if (SUBMIT_RE.test(label) || /submit application/i.test(aria)) {
      return { btn, applyType: "linkedin_easy_apply" };
    }

    // External Apply button (opens company ATS)
    if (
      (EXTERNAL_APPLY_RE.test(label) || /^apply to .+/i.test(aria)) &&
      !/easy apply/i.test(label) &&
      !/easy apply/i.test(aria) &&
      btn.closest(".jobs-apply-button--top-card, .jobs-s-apply, .job-details-jobs-unified-top-card__container--two-pane, .jobs-unified-top-card, .job-view-layout, .jobs-search__job-details--wrapper")
    ) {
      return { btn, applyType: "external" };
    }

    return null;
  }

  document.addEventListener(
    "click",
    (event) => {
      if (!window.location.pathname.startsWith("/jobs")) return;
      const match = classifyButton(event.target);
      if (!match) return;

      const canonicalUrl = getCanonicalJobUrl();
      if (shouldSkipDuplicateClick(`linkedin:${canonicalUrl}:${match.applyType}`)) return;
      sendApply(extractJobData(match.applyType));
    },
    true
  );
})();
