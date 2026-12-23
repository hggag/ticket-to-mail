const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const config = require("../lib/routing-config");
const { createRouter, getComplaintFlags, generateSubject } = require("../lib/routing");

const { ROLE_EMAILS, FIXED_CCS, BRANCH_ROUTING_CONFIG, getStoreKey } = config;
const router = createRouter(config);

const list = (str) => (str ? str.split(";") : []);
const route = (data) => {
  const out = router.generateRoutingBlock(data);
  return { ...out, toList: list(out.to), ccList: list(out.cc) };
};

describe("getStoreKey (branch name -> config key)", () => {
  test("matches Arabic and English names", () => {
    assert.equal(getStoreKey("وسط البلد"), "downtown");
    assert.equal(getStoreKey("Downtown"), "downtown");
    assert.equal(getStoreKey("كورنيش النيل"), "riverside");
    assert.equal(getStoreKey("Hillside Compound"), "hillside_compound");
    assert.equal(getStoreKey("طريق المطار"), "airport_road");
  });

  test("tells the dark store apart from the walk-in branch of the same area", () => {
    assert.equal(getStoreKey("وسط البلد دارك ستور"), "downtown_dark");
    assert.equal(getStoreKey("Downtown Dark Store"), "downtown_dark");
  });

  test("returns null for unknown or empty names", () => {
    assert.equal(getStoreKey("فرع غير موجود"), null);
    assert.equal(getStoreKey(""), null);
    assert.equal(getStoreKey("---"), null);
    assert.equal(getStoreKey(undefined), null);
  });

  test("every key it can return exists in the routing config", () => {
    for (const name of ["وسط البلد", "وسط البلد دارك", "كورنيش", "تلال", "مطار"]) {
      assert.ok(BRANCH_ROUTING_CONFIG[getStoreKey(name)], `no config for "${name}"`);
    }
  });
});

describe("getComplaintFlags", () => {
  const flags = (r, sub = "", extra = {}, storeKey = null, item = "") =>
    getComplaintFlags(extra, r, sub, item, storeKey);

  test("call center is recognised from the responsibility or the sub-category", () => {
    assert.equal(flags("cc").isCallCenter, true);
    assert.equal(flags("call center team").isCallCenter, true);
    assert.equal(flags("cc team").isCallCenter, true);
    assert.equal(flags("operation", "wrong transaction - cc").isCallCenter, true);
    assert.equal(flags("account").isCallCenter, false);
  });

  test("delivery is recognised from the responsibility or the sub-category", () => {
    assert.equal(flags("last mile").isDelivery, true);
    assert.equal(flags("operation", "delivery delay").isDelivery, true);
    assert.equal(flags("operation", "توصيل").isDelivery, true);
    assert.equal(flags("operation", "product quality").isDelivery, false);
  });

  test("quality / behavior / operation flags", () => {
    assert.equal(flags("x", "product quality").isQuality, true);
    assert.equal(flags("x", "staff behavior").isBehavior, true);
    assert.equal(flags("operation").isOperation, true);
    assert.equal(flags("chef").isOperation, true);
    assert.equal(flags("x", "cashier error").isOperation, true);
    assert.equal(flags("last mile").isOperation, false);
  });

  test("a zero order is detected from either order field", () => {
    assert.equal(flags("x", "", { orderCreated: "0" }).isZeroOrder, true);
    assert.equal(flags("x", "", { orderId: " 0 " }).isZeroOrder, true);
    assert.equal(flags("x", "", { orderCreated: "15" }).isZeroOrder, false);
  });

  test("placeholders such as '---' and 'عميل فرع' do not count as an order number", () => {
    assert.equal(flags("x", "", { orderId: "---" }).hasOrderNumber, false);
    assert.equal(flags("x", "", { orderId: "عميل فرع" }).hasOrderNumber, false);
    assert.equal(flags("x", "", { orderId: "1234" }).hasOrderNumber, true);
  });

  test("a call-center ticket never counts as an order or a return", () => {
    const f = flags("cc", "return", { orderId: "1234", orderCreated: "5" });
    assert.equal(f.hasOrderNumber, false);
    assert.equal(f.hasOrderCreated, false);
    assert.equal(f.isReturn, false);
  });

  test("dark-store flag follows the store key", () => {
    assert.equal(flags("x", "", {}, "downtown_dark").isDarkStore, true);
    assert.equal(flags("x", "", {}, "downtown").isDarkStore, false);
    assert.equal(flags("x", "", {}, null).isDarkStore, false);
  });

  test("tax invoice is detected from the item", () => {
    assert.equal(flags("x", "", {}, null, "فاتورة ضريبية").istaxinvoice, true);
    assert.equal(flags("x", "", {}, null, "other").istaxinvoice, false);
  });
});

describe("generateSubject", () => {
  test("call-center complaint", () => {
    const s = generateSubject("وسط البلد", "Wrong Transaction - CC", "cc", "wrong transaction - cc");
    assert.ok(s.includes("مركز الاتصال الصوتي"));
  });

  test("customer-requested return has a fixed subject", () => {
    assert.equal(generateSubject("وسط البلد", "Return", "last mile", "return"), "مرتجع رغبة عميل");
  });

  test("branch complaint names the category and the branch", () => {
    assert.equal(
      generateSubject("وسط البلد - Downtown", "Product Quality", "operation", "product quality"),
      "شكوي بخصوص جودة منتج فرع وسط البلد",
    );
  });
});

describe("generateRoutingBlock — scenarios", () => {
  test("call-center complaint goes to the team lead only", () => {
    const r = route({ branch: "وسط البلد", responsibility: "cc", subCategory: "Wrong Transaction - CC" });
    assert.deepEqual(r.toList, [ROLE_EMAILS.teamLeader]);
    FIXED_CCS.forEach((cc) => assert.ok(r.ccList.includes(cc), `missing fixed CC ${cc}`));
    assert.deepEqual(r.warnings, []);
  });

  test("delivery + quality: delivery contacts, last-mile team in To, specialists in CC", () => {
    const r = route({ branch: "وسط البلد", responsibility: "Last Mile", subCategory: "Product Quality", orderId: "12345" });
    const dl = BRANCH_ROUTING_CONFIG.downtown.deliveryEmails;
    assert.deepEqual(r.toList, [dl.to, ROLE_EMAILS.lastMile]);
    [dl.cc, ROLE_EMAILS.regionalOpsDirector, ROLE_EMAILS.darkStoreOpsManager, ROLE_EMAILS.lastMileCoordinator, ROLE_EMAILS.hqQuality]
      .forEach((e) => assert.ok(r.ccList.includes(e), `CC should include ${e}`));
    assert.ok(!r.ccList.includes(ROLE_EMAILS.lastMile), "last-mile team must not also be in CC");
  });

  test("operation + quality in a regular store: quality & ops managers are CC'd", () => {
    const r = route({ branch: "كورنيش", responsibility: "Operation", subCategory: "Product Quality", orderId: "---" });
    assert.deepEqual(r.toList, [BRANCH_ROUTING_CONFIG.riverside.generalEmails.to]);
    [ROLE_EMAILS.hqQuality, ROLE_EMAILS.opsQualityManager, ROLE_EMAILS.opsBehaviorManager, ROLE_EMAILS.opsComplianceManager, ROLE_EMAILS.regionalOpsDirector]
      .forEach((e) => assert.ok(r.ccList.includes(e), `CC should include ${e}`));
    assert.ok(!r.ccList.includes(ROLE_EMAILS.darkStoreOpsManager));
    assert.ok(![...r.toList, ...r.ccList].some((e) => e === ROLE_EMAILS.lastMile || e === ROLE_EMAILS.lastMileCoordinator));
  });

  test("operation + quality in a dark store uses the dark-store escalation list", () => {
    const r = route({ branch: "وسط البلد دارك", responsibility: "Operation", subCategory: "Product Quality" });
    assert.deepEqual(r.toList, [BRANCH_ROUTING_CONFIG.downtown_dark.generalEmails.to]);
    [ROLE_EMAILS.regionalOpsDirector, ROLE_EMAILS.darkStoreOpsManager, ROLE_EMAILS.hqQuality]
      .forEach((e) => assert.ok(r.ccList.includes(e)));
    assert.ok(!r.ccList.includes(ROLE_EMAILS.opsQualityManager));
  });

  test("operation + behavior in a regular store", () => {
    const r = route({ branch: "تلال", responsibility: "Operation", subCategory: "Staff Behavior" });
    [ROLE_EMAILS.opsBehaviorManager, ROLE_EMAILS.regionalOpsDirector, ROLE_EMAILS.opsQualityManager, ROLE_EMAILS.opsComplianceManager]
      .forEach((e) => assert.ok(r.ccList.includes(e)));
  });

  test("delivery + behavior: last-mile coordinator in CC, last-mile team in To", () => {
    const r = route({ branch: "مطار", responsibility: "Last Mile", subCategory: "Driver Behavior", orderId: "999" });
    assert.ok(r.toList.includes(ROLE_EMAILS.lastMile));
    assert.ok(r.ccList.includes(ROLE_EMAILS.lastMileCoordinator));
    assert.ok(r.ccList.includes(ROLE_EMAILS.regionalOpsDirector));
  });

  test("customer-requested return is routed to the last-mile team", () => {
    const r = route({ branch: "مطار", responsibility: "Last Mile", subCategory: "Return" });
    assert.ok(r.toList.includes(ROLE_EMAILS.lastMile));
    assert.ok(r.ccList.includes(ROLE_EMAILS.lastMileCoordinator));
    assert.equal(r.subject, "مرتجع رغبة عميل");
  });

  test("an order created for the complaint pulls the last-mile team in", () => {
    const r = route({ branch: "وسط البلد", responsibility: "Operation", subCategory: "Delivery Quality", orderCreated: "55" });
    assert.ok(r.toList.includes(ROLE_EMAILS.lastMile));
    assert.ok(r.ccList.includes(ROLE_EMAILS.lastMileCoordinator));
  });

  test("a zero order keeps the last-mile team out of the e-mail entirely", () => {
    const r = route({ branch: "وسط البلد", responsibility: "Operation", subCategory: "Delivery Quality", orderCreated: "0" });
    const all = [...r.toList, ...r.ccList];
    assert.ok(!all.includes(ROLE_EMAILS.lastMile));
    assert.ok(!all.includes(ROLE_EMAILS.lastMileCoordinator));
    // ...while the branch delivery contact is still addressed
    assert.ok(r.toList.includes(BRANCH_ROUTING_CONFIG.downtown.deliveryEmails.to));
  });

  test("tax-invoice issue goes to branch accounting (plus branch contacts) with HQ accounting in CC", () => {
    const r = route({ branch: "تلال", responsibility: "Operation", subCategory: "Other", item: "فاتورة ضريبية" });
    const b = BRANCH_ROUTING_CONFIG.hillside_compound;
    [b.taxEmail, b.generalEmails.to, b.deliveryEmails.to].forEach((e) => assert.ok(r.toList.includes(e), `To should include ${e}`));
    assert.ok(r.ccList.includes(ROLE_EMAILS.storesAccounting));
    assert.ok(!r.toList.includes(ROLE_EMAILS.lastMile));
  });

  test("tax-invoice issue owned by the call center goes to the team lead only", () => {
    const r = route({ branch: "تلال", responsibility: "cc", item: "فاتورة ضريبية" });
    assert.deepEqual(r.toList, [ROLE_EMAILS.teamLeader]);
  });

  test("'no action needed' responsibilities (e.g. customer) drop the last-mile team", () => {
    const r = route({ branch: "وسط البلد", responsibility: "Customer", subCategory: "Delivery", orderId: "555" });
    assert.deepEqual(r.toList, [BRANCH_ROUTING_CONFIG.downtown.deliveryEmails.to]);
    assert.ok(!r.ccList.includes(ROLE_EMAILS.lastMileCoordinator));
    assert.ok(!r.ccList.includes(ROLE_EMAILS.lastMile));
  });
});

describe("generateRoutingBlock — warnings", () => {
  test("unknown branch: no To address and a branch-unmatched warning", () => {
    const r = route({ branch: "فرع غير معروف", responsibility: "Operation", subCategory: "Product Quality" });
    assert.equal(r.to, "");
    assert.deepEqual(r.warnings, ["branch-unmatched"]);
  });

  test("tax invoice for an unknown branch: tax contact is reported missing", () => {
    const r = route({ branch: "فرع غير معروف", responsibility: "Operation", item: "فاتورة ضريبية" });
    assert.equal(r.to, "");
    assert.ok(r.warnings.includes("tax-contact-missing"));
    assert.ok(r.warnings.includes("branch-unmatched"));
  });

  test("an unknown branch is fine for a call-center complaint (it goes to the team lead)", () => {
    const r = route({ branch: "فرع غير معروف", responsibility: "cc" });
    assert.deepEqual(r.toList, [ROLE_EMAILS.teamLeader]);
    assert.deepEqual(r.warnings, []);
  });

  test("a known branch produces no warnings", () => {
    const r = route({ branch: "كورنيش", responsibility: "Operation", subCategory: "Product Quality" });
    assert.deepEqual(r.warnings, []);
  });

  test("manual-review reminders never leak into the address lists", () => {
    for (const d of [
      { branch: "???", responsibility: "Operation" },
      { branch: "???", responsibility: "Operation", item: "فاتورة ضريبية" },
    ]) {
      const r = route(d);
      assert.ok(!r.to.includes("يرجى") && !r.cc.includes("يرجى"));
    }
  });
});

describe("generateRoutingBlock — invariants over many cases", () => {
  const branches = ["وسط البلد", "وسط البلد دارك", "كورنيش", "تلال", "مطار", "غير معروف"];
  const responsibilities = ["Last Mile", "Middle Mile", "Operation", "cc", "Customer", "horeca", ""];
  const subCategories = ["Product Quality", "Staff Behavior", "Delivery", "Return", "Wrong Transaction - CC", ""];
  const orders = [{}, { orderId: "123" }, { orderCreated: "0" }, { orderCreated: "9", orderId: "9" }];
  const items = ["", "فاتورة ضريبية"];

  const cases = [];
  for (const branch of branches)
    for (const responsibility of responsibilities)
      for (const subCategory of subCategories)
        for (const o of orders)
          for (const item of items) cases.push({ branch, responsibility, subCategory, item, ...o });

  test(`checks ${cases.length} combinations`, () => {
    assert.ok(cases.length > 1000);
    for (const d of cases) {
      const r = route(d);
      const label = JSON.stringify(d);
      const lower = (a) => a.map((e) => e.toLowerCase());

      assert.equal(new Set(lower(r.toList)).size, r.toList.length, `duplicate in To: ${label}`);
      assert.equal(new Set(lower(r.ccList)).size, r.ccList.length, `duplicate in CC: ${label}`);
      assert.ok(!r.toList.some((e) => lower(r.ccList).includes(e.toLowerCase())), `address in both To and CC: ${label}`);
      [...r.toList, ...r.ccList].forEach((e) => assert.match(e, /^[^@\s]+@[^@\s]+$/, `not an address "${e}": ${label}`));
      FIXED_CCS.forEach((cc) => assert.ok(r.ccList.includes(cc), `fixed CC missing: ${label}`));
      assert.ok(r.subject.length > 0, `empty subject: ${label}`);
      assert.ok(r.to !== "" || r.warnings.length > 0, `empty To without a warning: ${label}`);
    }
  });
});
