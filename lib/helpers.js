/**
 * Pure helper functions (no DOM, no chrome.* access) so they can be unit-tested
 * in plain Node. In the browser this file is loaded first by the content-script
 * list in manifest.json and exposes one global: `CSMailHelpers`.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.CSMailHelpers = api;
})(typeof self !== "undefined" ? self : globalThis, function () {
  // ---------------------------------------------------------------------------
  // Text utilities
  // ---------------------------------------------------------------------------

  /** Escapes text so it can be placed safely inside HTML (email body, editor). */
  function escapeHtml(value) {
    if (value === null || value === undefined) return "";
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  /** Normalizes a raw "to"/"cc" string (mixed separators, stray whitespace) into a clean `a@x; b@y` list. */
  function cleanEmailString(str) {
    if (!str) return "";
    return str
      .replace(/<[^>]*>/g, ";")
      .replace(/[\r\n]+/g, ";")
      .replace(/,/g, ";")
      .split(";")
      .map((e) => e.replace(/\s+/g, "").trim())
      .filter((e) => e.length > 0 && e.includes("@"))
      .join(";");
  }

  /** Removes Latin letters and dashes (keeps the Arabic part of a bilingual label). */
  function onlyArabic(text) {
    return text
      ? text
          .replace(/[a-zA-Z-]/g, "")
          .replace(/\s{2,}/g, " ")
          .trim()
      : "---";
  }

  // ---------------------------------------------------------------------------
  // Responsibility classification
  // ---------------------------------------------------------------------------

  /**
   * Maps free text ("Last Mile team", "CC", ...) to one canonical responsibility
   * label, or "" when nothing matches. The first matching rule wins.
   *
   * @param {string} text
   * @param {"exact"|"word"} [ccMode="word"]
   *   how a bare "cc" is recognised: only when the whole text is "cc" (used for
   *   input values) or as a stand-alone word inside longer text (labels).
   */
  function classifyResponsibility(text, ccMode = "word") {
    const val = String(text || "").toLowerCase();
    if (val.includes("last mile")) return "Last mile";
    if (val.includes("middle mile")) return "Middle mile";
    if (
      val.includes("operation") ||
      val.includes("chef") ||
      val.includes("cashier") ||
      val.includes("casheir")
    )
      return "Operation";
    const isCc = ccMode === "exact" ? val === "cc" : /\bcc\b/.test(val);
    if (isCc || val.includes("call center")) return "cc";
    if (val.includes("horeca")) return "horeca";
    if (val.includes("customer")) return "customer";
    if (val.includes("duplicated")) return "duplicated";
    if (val.includes("no reference")) return "no reference";
    return "";
  }

  // ---------------------------------------------------------------------------
  // Resolution notes parser
  // ---------------------------------------------------------------------------

  const RESOLUTION_MARKERS = {
    review: "بعد المراجعة",
    action: "الاجراء المتخذ",
    status: "حالة الشكوي",
    culprit: "المخطئ",
  };

  /**
   * Splits the agent's free-text resolution note into the review details and
   * the action taken, using the markers of the note template:
   *
   *   بعد المراجعة تبين التالي :-  <review text>
   *   المخطئ :-  <who>
   *   الاجراء المتخذ :-  <action text>
   *   حالة الشكوي :-  <status>
   *
   * The text may be on the same line as its marker or on the following lines.
   * Returns empty strings for whatever could not be found — the caller decides
   * what to show.
   */
  function parseResolutionText(rawText) {
    const fullText = String(rawText || "").replace(/"/g, "").trim();
    const M = RESOLUTION_MARKERS;

    const reviewIdx = fullText.indexOf(M.review);
    const actionIdx = fullText.indexOf(M.action);
    const statusIdx = fullText.indexOf(M.status);

    let reviewDetails = "";
    let takenAction = "";

    if (reviewIdx !== -1) {
      const end = actionIdx !== -1 && actionIdx > reviewIdx ? actionIdx : fullText.length;
      reviewDetails = fullText
        .substring(reviewIdx, end)
        .replace(/بعد المراجعة\s*(?:تبين\s*(?:التالى|التالي|الآتي|الاتي))?\s*[:\-]*/i, "")
        .replace(/^[-:\s]+/, "")
        .trim();

      const culpritIdx = reviewDetails.indexOf(M.culprit);
      if (culpritIdx !== -1) reviewDetails = reviewDetails.substring(0, culpritIdx).trim();
    }

    if (actionIdx !== -1) {
      const end = statusIdx !== -1 && statusIdx > actionIdx ? statusIdx : fullText.length;
      takenAction = fullText
        .substring(actionIdx, end)
        .replace(/الاجراء المتخذ\s*[:\-]*/i, "")
        .replace(/^[-:\s]+/, "")
        .trim();
    }

    // No review marker at all: treat the whole note as the review.
    if (!reviewDetails && fullText.length > 0 && reviewIdx === -1) reviewDetails = fullText;

    return { reviewDetails, takenAction };
  }

  // ---------------------------------------------------------------------------
  // Which page are we on?
  // ---------------------------------------------------------------------------

  /**
   * Decides what the "Generate Email" button should do on the current page.
   * Order matters: the request page is checked first, then the resolution tab,
   * then the order-tracking site.
   *
   * @returns {"request-details"|"resolution"|"orders"|"unknown"}
   */
  function detectPageKind(url, host, cfg) {
    const lowerUrl = String(url || "").toLowerCase();
    const onBackend = String(host || "").includes(cfg.ticketingBackendDomain);

    if (
      String(url || "").includes(cfg.requestDetailsHint) ||
      (onBackend &&
        cfg.requestPathHints.some((p) => String(url || "").includes(p)) &&
        !lowerUrl.includes(cfg.resolutionWord))
    ) {
      return "request-details";
    }

    if (
      String(url || "").includes(cfg.resolutionTabHint) ||
      (onBackend && lowerUrl.includes(cfg.resolutionWord))
    ) {
      return "resolution";
    }

    if (String(host || "").includes(cfg.ordersDomain)) return "orders";
    return "unknown";
  }

  return {
    escapeHtml,
    cleanEmailString,
    onlyArabic,
    classifyResponsibility,
    parseResolutionText,
    detectPageKind,
    RESOLUTION_MARKERS,
  };
});
