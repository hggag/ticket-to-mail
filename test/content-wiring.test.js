/**
 * Smoke / integration test for content.js: runs the real scripts (libs +
 * content.js) inside a Node `vm` sandbox with a tiny fake browser, clicks the
 * "Generate Email" button and checks what would be handed to Outlook.
 * No browser and no dependencies needed.
 */
const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
const scripts = manifest.content_scripts[0].js; // same files, same order as the browser

class El {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.dataset = {};
    this.listeners = {};
    this.style = { setProperty() {} };
    this._classes = new Set();
    this.classList = {
      add: (...c) => c.forEach((x) => this._classes.add(x)),
      remove: (...c) => c.forEach((x) => this._classes.delete(x)),
      toggle: (c) => (this._classes.has(c) ? (this._classes.delete(c), false) : (this._classes.add(c), true)),
      contains: (c) => this._classes.has(c),
    };
    this.innerHTML = "";
    this.textContent = "";
    this.className = "";
  }
  appendChild(c) { this.children.push(c); return c; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  querySelector() { return new El("stub"); }
  querySelectorAll() { return []; }
  getBoundingClientRect() { return { left: 0, top: 0 }; }
}

/** Loads the extension into a fake page and returns handles to inspect it. */
function loadExtension({ href, storage = {}, querySelector = () => null }) {
  const url = new URL(href);
  const alerts = [];
  const opened = [];
  const store = { ...storage };

  const document = {
    head: new El("head"),
    body: new El("body"),
    createElement: (tag) => new El(tag),
    getElementById: () => null,
    querySelector,
    querySelectorAll: () => [],
    addEventListener() {},
  };
  const sandbox = {
    document,
    window: null,
    chrome: {
      storage: {
        local: {
          get: (key, cb) => cb(typeof key === "string" ? { [key]: store[key] } : { ...store }),
          set: (obj, cb) => { Object.assign(store, obj); if (cb) cb(); },
          remove: (key) => { delete store[key]; },
        },
      },
    },
    alert: (msg) => alerts.push(msg),
    console,
    setTimeout: (fn) => { fn(); return 0; }, // run delayed start-up immediately
    setInterval: () => 0,
    clearInterval() {},
  };
  sandbox.window = {
    location: { href, host: url.host },
    open: (u) => opened.push(u),
  };
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  for (const file of scripts) {
    vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), sandbox, { filename: file });
  }

  const find = (el, text) => {
    if (el.textContent === text) return el;
    for (const c of el.children) { const f = find(c, text); if (f) return f; }
    return null;
  };
  return { document, store, alerts, opened, find: (text) => find(document.body, text) };
}

const ORDERS = "https://orders.yourcompany.example.com/orders/1";
const HELPDESK_REQUEST = "https://helpdesk.yourcompany.example.com/ticket/5?tab=request-details";
const HELPDESK_RESOLUTION = "https://helpdesk.yourcompany.example.com/ticket/5?tab=resolution";

const savedTicket = {
  ticketId: "T-1",
  ticketDate: "2026-01-01",
  branch: "وسط البلد",
  responsibility: "Operation",
  subCategory: "Product Quality",
  resolutionText: "review text",
  takenAction: "apology",
  salesTransactionNum: "1",
  customerType: "---",
};

describe("content.js wiring", () => {
  test("the page injects the floating widget with its two buttons", () => {
    const x = loadExtension({ href: ORDERS });
    assert.ok(x.find("✨Generate Email"));
    assert.ok(x.find("🗑️ clear data"));
  });

  test("order page: builds the e-mail from saved ticket data and opens Outlook", () => {
    const x = loadExtension({ href: ORDERS, storage: { csTicketData: savedTicket } });
    x.find("✨Generate Email").onclick();

    assert.deepEqual(x.alerts, []);
    assert.equal(x.opened.length, 1);
    assert.ok(x.opened[0].startsWith("https://outlook.office.com/"));

    const transfer = x.store.outlookTransferData;
    assert.ok(transfer.to.includes("downtown-branch-managers@yourcompany.example.com"));
    assert.ok(transfer.cc.includes("hq-quality@yourcompany.example.com"));
    assert.ok(transfer.subject.includes("جودة منتج"));
    assert.ok(transfer.body.includes("T-1"));
    assert.equal(x.store.csTicketData, undefined, "temporary ticket data is cleared after use");
  });

  test("order page: an unknown branch warns the agent but still opens Outlook", () => {
    const x = loadExtension({ href: ORDERS, storage: { csTicketData: { ...savedTicket, branch: "فرع غير معروف" } } });
    x.find("✨Generate Email").onclick();

    assert.equal(x.alerts.length, 1);
    assert.ok(x.alerts[0].includes("الفرع غير مطابق"));
    assert.equal(x.opened.length, 1);
    assert.equal(x.store.outlookTransferData.to, "");
  });

  test("ticket page: saves the ticket data and tells the agent the next step", () => {
    const x = loadExtension({ href: HELPDESK_REQUEST });
    x.find("✨Generate Email").onclick();

    assert.ok(x.store.csTicketData, "ticket data saved");
    assert.equal(x.alerts.length, 1);
    assert.ok(x.alerts[0].includes("تم حفظ داتا التيكت"));
    assert.equal(x.opened.length, 0);
  });

  test("resolution tab without any note on the page asks the agent to save it first", () => {
    const x = loadExtension({ href: HELPDESK_RESOLUTION, storage: { csTicketData: savedTicket } });
    x.find("✨Generate Email").onclick();

    assert.equal(x.alerts.length, 1);
    assert.ok(x.alerts[0].includes("لم أتمكن من إيجاد نص الريزوليوشن"));
  });

  test("resolution tab with an EMPTY note container is treated as 'not found' (regression)", () => {
    const empty = { innerText: "   ", textContent: "   " };
    const x = loadExtension({
      href: HELPDESK_RESOLUTION,
      storage: { csTicketData: savedTicket },
      querySelector: (sel) => (sel.includes("resolution-content") ? empty : null),
    });
    x.find("✨Generate Email").onclick();

    assert.ok(x.alerts[0].includes("لم أتمكن من إيجاد نص الريزوليوشن"));
    assert.equal(x.store.csTicketData.resolutionText, "review text", "saved data is not overwritten");
  });

  test("resolution tab with a note: stores the parsed review and action", () => {
    const note = {
      innerText: "بعد المراجعة تبين التالي :- المنتج تالف\nالمخطئ :- الفرع\nالاجراء المتخذ :- تم الاعتذار\nحالة الشكوي :- مغلقة",
    };
    const x = loadExtension({
      href: HELPDESK_RESOLUTION,
      storage: { csTicketData: { ...savedTicket, resolutionText: undefined, takenAction: undefined } },
      querySelector: (sel) => (sel.includes("resolution-content") ? note : null),
    });
    x.find("✨Generate Email").onclick();

    assert.equal(x.store.csTicketData.resolutionText, "المنتج تالف");
    assert.equal(x.store.csTicketData.takenAction, "تم الاعتذار");
    assert.ok(x.alerts[0].includes("تم سحب مراجعة الشكوى"));
  });

  test("the clear button wipes the temporary data", () => {
    const x = loadExtension({ href: ORDERS, storage: { csTicketData: savedTicket, outlookTransferData: { to: "x" } } });
    x.find("🗑️ clear data").onclick();
    assert.equal(x.store.csTicketData, undefined);
    assert.equal(x.store.outlookTransferData, undefined);
  });

  test("Outlook page: builds the helper widget without errors", () => {
    const x = loadExtension({
      href: "https://outlook.office.com/mail/deeplink/compose",
      storage: { outlookTransferData: { to: "a@x.example.com", cc: "", subject: "s", body: "<p>b</p>" } },
    });
    const widget = x.document.body.children.find((c) => c.id === "cs-outlook-widget");
    assert.ok(widget, "widget added to the page");
  });
});
