/**
 * Complaint routing engine — decides who receives the complaint e-mail.
 *
 * Pure logic: no DOM, no chrome.* access. The configuration (branches, role
 * mailboxes, fixed CCs, branch-name matcher) is injected, so the same engine
 * can be tested with fixtures or pointed at a different organisation.
 *
 * Loaded after helpers.js; exposes the global `CSMailRouting` in the browser.
 */
(function (root, factory) {
  const isNode = typeof module === "object" && module.exports;
  const helpers = isNode ? require("./helpers") : root.CSMailHelpers;
  const api = factory(helpers);
  if (isNode) module.exports = api;
  else root.CSMailRouting = api;
})(typeof self !== "undefined" ? self : globalThis, function ({ cleanEmailString, onlyArabic }) {
  // Visible reminders used internally while the engine runs. They are removed
  // from the final lists and reported as `warnings` instead.
  const MANUAL_BRANCH_PLACEHOLDER = "يرجى تحديد الإيميل يدوياً (الفرع غير مطابق)";
  const MANUAL_TAX_PLACEHOLDER = "يرجى تحديد إيميل الحسابات يدوياً للفرع";

  /**
   * Turns the ticket's text fields into boolean flags the rules are written in.
   * `r` = responsibility, `sub` = sub-category (both lower-cased and trimmed).
   */
  const getComplaintFlags = (d, r, sub, item, storeKey) => {
    const isCallCenter =
      r === "cc" ||
      r.includes("call center") ||
      r.split(/\s+/).includes("cc") ||
      sub.includes("wrong transaction - cc");
    const isValidStr = (val) =>
      val && String(val).trim() !== "" && val !== "---" && val !== "عميل فرع";

    return {
      isDelivery:
        r.includes("last mile") ||
        r.includes("middle mile") ||
        r.includes("mile") ||
        sub.includes("توصيل") ||
        sub.includes("ديليفري") ||
        sub.includes("delivery"),
      isOperation:
        r.includes("operation") ||
        r.includes("chef") ||
        sub.includes("cashier") ||
        sub.includes("casheir"),
      isQuality: sub.includes("جودة") || sub.includes("quality"),
      isBehavior: sub.includes("سلوك") || sub.includes("behavior"),
      isCallCenter,
      isDarkStore: Boolean(storeKey && storeKey.includes("dark")),
      istaxinvoice: item.includes("فاتورة ضريبية"),
      isnone: ["horeca", "customer", "duplicated", "no reference", "system"].some((k) =>
        r.includes(k),
      ),
      isZeroOrder:
        Boolean(d.orderCreated && String(d.orderCreated).trim() === "0") ||
        Boolean(d.orderId && String(d.orderId).trim() === "0"),
      hasOrderCreated: Boolean(isValidStr(d.orderCreated)) && !isCallCenter,
      hasOrderNumber: Boolean(isValidStr(d.orderId)) && !isCallCenter,
      isReturn:
        Boolean(sub) && (sub.includes("مرتجع") || sub.includes("return")) && !isCallCenter,
    };
  };

  /** Builds the Arabic e-mail subject line. */
  const generateSubject = (branch, subCategory, r, sub) => {
    let subCatAr = onlyArabic(subCategory) || "---";
    if (sub.includes("quality")) subCatAr = "جودة منتج";
    if (sub.includes("transaction")) subCatAr = "خطأ فردي ";
    if (sub.includes("سلوك") || sub.includes("attitude")) subCatAr = " طريقة تواصل ";

    if (r === "cc" || r.includes("call center") || sub.includes("wrong transaction - cc")) {
      return `شكوي بخصوص ${subCatAr} مركز الاتصال الصوتي`;
    }
    if (sub.includes("مرتجع") || sub.includes("return")) {
      return "مرتجع رغبة عميل";
    }
    return `شكوي بخصوص ${subCatAr} فرع ${onlyArabic(branch)}`;
  };

  /**
   * @param {object} config
   * @param {object} config.BRANCH_ROUTING_CONFIG branch key -> { generalEmails, deliveryEmails, taxEmail }
   * @param {object} config.ROLE_EMAILS           cross-department mailboxes
   * @param {string[]} config.FIXED_CCS           CC'd on every e-mail
   * @param {(text:string)=>string|null} config.getStoreKey branch name -> BRANCH_ROUTING_CONFIG key
   */
  function createRouter({ BRANCH_ROUTING_CONFIG, ROLE_EMAILS, FIXED_CCS, getStoreKey }) {
    /**
     * Tax/accounting contact of a branch. Reuses getStoreKey so there is a single
     * list of branch-name matches that can't drift out of sync.
     */
    const getTaxEmailForBranch = (branchText) => {
      const key = getStoreKey(branchText);
      const branchConfig = key && BRANCH_ROUTING_CONFIG[key];
      return branchConfig ? branchConfig.taxEmail : MANUAL_TAX_PLACEHOLDER;
    };

    const addStoreEmails = (storeKey, isDelivery, toSet, ccSet) => {
      if (!storeKey) return;
      const branchConfig = BRANCH_ROUTING_CONFIG[storeKey];
      if (!branchConfig) return;

      const storeData = isDelivery ? branchConfig.deliveryEmails : branchConfig.generalEmails;
      if (storeData) {
        if (storeData.to) storeData.to.split(";").forEach((e) => toSet.add(e.trim()));
        if (storeData.cc) storeData.cc.split(";").forEach((e) => ccSet.add(e.trim()));
      }
    };

    /**
     * Decides who receives the complaint e-mail and what the subject is.
     *
     * Three stages:
     *  1. Primary destination — the branch (or its accounting contact for tax-invoice
     *     issues, or the call-center team lead for call-center-owned tickets).
     *  2. Department CCs — quality / operations / behavior / delivery specialists,
     *     depending on the complaint category and whether the branch is a dark store.
     *  3. Order / return handling — moves the last-mile team between To and CC
     *     depending on whether an order really exists for the complaint.
     *
     * @returns {{to:string, cc:string, subject:string, warnings:string[]}}
     *   `warnings` lists things the agent must complete by hand:
     *   "branch-unmatched", "tax-contact-missing", "no-recipient".
     */
    const generateRoutingBlock = (d) => {
      const branch = d.branch || "";
      const responsibility = d.responsibility || "";
      const subCategory = d.subCategory || "";
      const item = d.item || "";
      const storeKey = getStoreKey(branch);

      const r = responsibility.toLowerCase().trim();
      const sub = subCategory.toLowerCase().trim();

      const flags = getComplaintFlags(d, r, sub, item, storeKey);

      // Sets guarantee no duplicate addresses
      const toSet = new Set();
      const ccSet = new Set(FIXED_CCS);

      // Stage one: primary destination
      if (flags.isCallCenter && flags.istaxinvoice) {
        toSet.add(ROLE_EMAILS.teamLeader);
      } else if (flags.istaxinvoice && !flags.isCallCenter) {
        toSet.add(getTaxEmailForBranch(branch));
        ccSet.add(ROLE_EMAILS.storesAccounting);
        // Tax cases also get the branch's general + delivery contacts
        addStoreEmails(storeKey, false, toSet, ccSet);
        addStoreEmails(storeKey, true, toSet, ccSet);
      } else {
        if (storeKey) addStoreEmails(storeKey, flags.isDelivery, toSet, ccSet);
        if (flags.isCallCenter) {
          toSet.clear();
          toSet.add(ROLE_EMAILS.teamLeader);
        } else if (toSet.size === 0) {
          toSet.add(MANUAL_BRANCH_PLACEHOLDER);
        }
      }

      // Stage two: department CCs
      if (!flags.isCallCenter && !flags.istaxinvoice) {
        if (flags.isDelivery && flags.isQuality) {
          [
            ROLE_EMAILS.regionalOpsDirector,
            ROLE_EMAILS.darkStoreOpsManager,
            ROLE_EMAILS.lastMileCoordinator,
            ROLE_EMAILS.hqQuality,
          ].forEach((e) => ccSet.add(e));
        } else if (flags.isOperation && flags.isQuality && !flags.isDarkStore) {
          [
            ROLE_EMAILS.hqQuality,
            ROLE_EMAILS.opsQualityManager,
            ROLE_EMAILS.opsBehaviorManager,
            ROLE_EMAILS.opsComplianceManager,
            ROLE_EMAILS.regionalOpsDirector,
          ].forEach((e) => ccSet.add(e));
        } else if (flags.isOperation && flags.isQuality && flags.isDarkStore) {
          [ROLE_EMAILS.regionalOpsDirector, ROLE_EMAILS.darkStoreOpsManager, ROLE_EMAILS.hqQuality].forEach(
            (e) => ccSet.add(e),
          );
        } else if (flags.isOperation && flags.isBehavior && !flags.isDarkStore) {
          [
            ROLE_EMAILS.opsBehaviorManager,
            ROLE_EMAILS.regionalOpsDirector,
            ROLE_EMAILS.opsQualityManager,
            ROLE_EMAILS.opsComplianceManager,
          ].forEach((e) => ccSet.add(e));
        } else if (flags.isDelivery && flags.isBehavior) {
          [
            ROLE_EMAILS.regionalOpsDirector,
            ROLE_EMAILS.darkStoreOpsManager,
            ROLE_EMAILS.lastMileCoordinator,
          ].forEach((e) => ccSet.add(e));
        } else if (flags.isDelivery) {
          ccSet.add(ROLE_EMAILS.darkStoreOpsManager);
        }
      }

      // Stage three: order / return handling
      const isDeliveryRoute = flags.isDelivery && !flags.isCallCenter;
      const isOrderOrReturn =
        (flags.hasOrderCreated && !flags.isZeroOrder) ||
        (flags.hasOrderNumber && !flags.isOperation) ||
        (flags.isReturn && !flags.isOperation) ||
        (isDeliveryRoute && !flags.isOperation);

      const hasEmail = (set, email) =>
        Array.from(set).some((e) => e.toLowerCase() === email.toLowerCase());
      const removeEmail = (set, email) => {
        Array.from(set).forEach((e) => {
          if (e.toLowerCase() === email.toLowerCase()) set.delete(e);
        });
      };

      if (isOrderOrReturn) {
        removeEmail(toSet, ROLE_EMAILS.lastMileCoordinator);
        if (!hasEmail(toSet, ROLE_EMAILS.lastMile)) toSet.add(ROLE_EMAILS.lastMile);

        removeEmail(ccSet, ROLE_EMAILS.lastMile);
        if (!hasEmail(ccSet, ROLE_EMAILS.lastMileCoordinator)) ccSet.add(ROLE_EMAILS.lastMileCoordinator);
      } else if (flags.isZeroOrder) {
        removeEmail(toSet, ROLE_EMAILS.lastMile);
        removeEmail(toSet, ROLE_EMAILS.lastMileCoordinator);
        removeEmail(ccSet, ROLE_EMAILS.lastMile);
        removeEmail(ccSet, ROLE_EMAILS.lastMileCoordinator);
      } else if (flags.isCallCenter) {
        toSet.clear();
        toSet.add(ROLE_EMAILS.teamLeader);
      } else if (hasEmail(ccSet, ROLE_EMAILS.lastMile)) {
        removeEmail(ccSet, ROLE_EMAILS.lastMile);
        toSet.add(ROLE_EMAILS.lastMile);
      }

      if (flags.isnone) {
        removeEmail(toSet, ROLE_EMAILS.lastMile);
        removeEmail(ccSet, ROLE_EMAILS.lastMileCoordinator);
      }

      // Report what the agent has to complete manually, then drop the reminders
      // from the address lists.
      const warnings = [];
      if (!flags.isCallCenter && !storeKey) warnings.push("branch-unmatched");
      if (toSet.has(MANUAL_TAX_PLACEHOLDER)) warnings.push("tax-contact-missing");
      [MANUAL_BRANCH_PLACEHOLDER, MANUAL_TAX_PLACEHOLDER].forEach((p) => {
        toSet.delete(p);
        removeEmail(ccSet, p);
      });

      const to = cleanEmailString(Array.from(toSet).join("; "));
      const cc = cleanEmailString(Array.from(ccSet).join("; "));
      if (!to && warnings.length === 0) warnings.push("no-recipient");

      return { to, cc, subject: generateSubject(branch, subCategory, r, sub), warnings };
    };

    return { generateRoutingBlock, getTaxEmailForBranch };
  }

  return { createRouter, getComplaintFlags, generateSubject };
});
