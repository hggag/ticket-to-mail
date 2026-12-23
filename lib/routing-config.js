/**
 * Routing configuration — SAMPLE DATA with fictional branches and placeholder
 * addresses. Replace it with your own network. Also holds `getStoreKey`, the
 * function that maps a free-text branch name to a key of BRANCH_ROUTING_CONFIG.
 *
 * Loaded after helpers.js; exposes the global `CSMailConfig` in the browser.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.CSMailConfig = api;
})(typeof self !== "undefined" ? self : globalThis, function () {
  // ==========================================
  // 🗄️ Branch routing data
  //
  // Sample only — 5 fictional branches shown to demonstrate the shape of the
  // data. The real config covers every branch in the network, each with its
  // own general-inquiry contact, delivery-ops contact, and tax/accounting
  // contact.
  // ==========================================
  const BRANCH_ROUTING_CONFIG = {
    downtown: {
      generalEmails: { to: "downtown-branch-managers@yourcompany.example.com", cc: "regional-manager-a@yourcompany.example.com" },
      deliveryEmails: { to: "downtown-delivery-lead@yourcompany.example.com", cc: "downtown-delivery-supervisor@yourcompany.example.com" },
      taxEmail: "downtown-store-accounting@yourcompany.example.com",
    },
    riverside: {
      generalEmails: { to: "riverside-branch-managers@yourcompany.example.com", cc: "regional-manager-a@yourcompany.example.com" },
      deliveryEmails: { to: "riverside-delivery-lead@yourcompany.example.com", cc: "riverside-delivery-supervisor@yourcompany.example.com" },
      taxEmail: "riverside-store-accounting@yourcompany.example.com",
    },
    hillside_compound: {
      generalEmails: { to: "hillside-branch-managers@yourcompany.example.com", cc: "regional-manager-b@yourcompany.example.com" },
      deliveryEmails: { to: "hillside-delivery-lead@yourcompany.example.com", cc: "hillside-delivery-supervisor@yourcompany.example.com" },
      taxEmail: "hillside-store-accounting@yourcompany.example.com",
    },
    airport_road: {
      generalEmails: { to: "airport-road-branch-managers@yourcompany.example.com", cc: "regional-manager-b@yourcompany.example.com" },
      deliveryEmails: { to: "airport-road-delivery-lead@yourcompany.example.com", cc: "airport-road-delivery-supervisor@yourcompany.example.com" },
      taxEmail: "airport-road-store-accounting@yourcompany.example.com",
    },
    // "Dark store" naming convention example: a delivery-only fulfilment
    // center covering the downtown area, tracked separately from the
    // walk-in downtown branch above.
    downtown_dark: {
      generalEmails: { to: "downtown-dark-store-managers@yourcompany.example.com", cc: "regional-manager-a@yourcompany.example.com" },
      deliveryEmails: { to: "downtown-dark-store-delivery-lead@yourcompany.example.com", cc: "downtown-dark-store-delivery-supervisor@yourcompany.example.com" },
      taxEmail: "downtown-dark-store-accounting@yourcompany.example.com",
    },
  };

  // Cross-department roles referenced by the routing rules below. Real names
  // replaced with role-based placeholders — the routing logic decides which
  // of these gets CC'd based on the complaint category (quality/behavior),
  // department (delivery/operations) and whether the branch is a dark store.
  const ROLE_EMAILS = {
    teamLeader: "contact-center-team-lead@yourcompany.example.com",
    lastMile: "last-mile-ops@yourcompany.example.com",
    lastMileCoordinator: "last-mile-coordinator@yourcompany.example.com",
    regionalOpsDirector: "regional-ops-director@yourcompany.example.com",
    darkStoreOpsManager: "dark-store-ops-manager@yourcompany.example.com",
    opsQualityManager: "ops-quality-manager@yourcompany.example.com",
    opsBehaviorManager: "ops-behavior-manager@yourcompany.example.com",
    opsComplianceManager: "ops-compliance-manager@yourcompany.example.com",
    hqQuality: "hq-quality@yourcompany.example.com",
    storesAccounting: "hq-stores-accounting@yourcompany.example.com",
  };

  // CC'd on every outgoing complaint email regardless of routing outcome
  const FIXED_CCS = [
    "cc-supervisor-a@yourcompany.example.com",
    "cc-supervisor-b@yourcompany.example.com",
    "cc-supervisors-team@yourcompany.example.com",
    "cc-complaints-team@yourcompany.example.com",
    "cc-quality-team@yourcompany.example.com",
  ];

  /** Maps a free-text branch name (as typed/selected on the ticket) to a BRANCH_ROUTING_CONFIG key. */
  const getStoreKey = (text) => {
    if (!text || text === "---") return null;
    const t = text.toLowerCase().trim();

    if (t.includes("وسط البلد") || t.includes("downtown")) {
      return t.includes("دارك") || t.includes("dark") ? "downtown_dark" : "downtown";
    }
    if (t.includes("كورنيش") || t.includes("riverside")) return "riverside";
    if (t.includes("تلال") || t.includes("hillside")) return "hillside_compound";
    if (t.includes("مطار") || t.includes("airport")) return "airport_road";

    return null;
  };

  return { BRANCH_ROUTING_CONFIG, ROLE_EMAILS, FIXED_CCS, getStoreKey };
});
