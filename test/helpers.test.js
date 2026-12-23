const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const {
  escapeHtml,
  cleanEmailString,
  onlyArabic,
  classifyResponsibility,
  detectPageKind,
} = require("../lib/helpers");

describe("escapeHtml", () => {
  test("escapes the characters that can change HTML structure", () => {
    assert.equal(escapeHtml(`<img src="x" onerror='alert(1)'> & more`),
      "&lt;img src=&quot;x&quot; onerror=&#39;alert(1)&#39;&gt; &amp; more");
  });

  test("escapes the ampersand first (no double escaping of its own output)", () => {
    assert.equal(escapeHtml("<"), "&lt;");
    assert.equal(escapeHtml("&lt;"), "&amp;lt;");
  });

  test("leaves Arabic text and plain text untouched", () => {
    assert.equal(escapeHtml("شكوى بخصوص جودة منتج"), "شكوى بخصوص جودة منتج");
  });

  test("returns an empty string for null / undefined and stringifies numbers", () => {
    assert.equal(escapeHtml(null), "");
    assert.equal(escapeHtml(undefined), "");
    assert.equal(escapeHtml(0), "0");
  });
});

describe("cleanEmailString", () => {
  test("accepts ; , and line breaks as separators", () => {
    assert.equal(cleanEmailString("a@x.com, b@x.com\nc@x.com;d@x.com"), "a@x.com;b@x.com;c@x.com;d@x.com");
  });

  test("removes stray whitespace inside entries", () => {
    assert.equal(cleanEmailString("  a@x.com ;  b @x.com "), "a@x.com;b@x.com");
  });

  test("drops entries that are not e-mail addresses (e.g. reminder texts)", () => {
    assert.equal(cleanEmailString("a@x.com; please choose manually"), "a@x.com");
  });

  test("strips HTML tags around an address", () => {
    assert.equal(cleanEmailString("<b>a@x.com</b>"), "a@x.com");
  });

  test("is safe for empty input", () => {
    assert.equal(cleanEmailString(""), "");
    assert.equal(cleanEmailString(null), "");
    assert.equal(cleanEmailString(undefined), "");
  });
});

describe("onlyArabic", () => {
  test("keeps the Arabic part of a bilingual label", () => {
    assert.equal(onlyArabic("جودة منتج - Product Quality"), "جودة منتج");
  });

  test("returns '---' for empty values", () => {
    assert.equal(onlyArabic(""), "---");
    assert.equal(onlyArabic(undefined), "---");
  });
});

describe("classifyResponsibility", () => {
  test("recognises each responsibility", () => {
    assert.equal(classifyResponsibility("Last Mile team"), "Last mile");
    assert.equal(classifyResponsibility("middle mile"), "Middle mile");
    assert.equal(classifyResponsibility("Operation"), "Operation");
    assert.equal(classifyResponsibility("Chef"), "Operation");
    assert.equal(classifyResponsibility("Cashier"), "Operation");
    assert.equal(classifyResponsibility("Call Center"), "cc");
    assert.equal(classifyResponsibility("HORECA"), "horeca");
    assert.equal(classifyResponsibility("Customer"), "customer");
    assert.equal(classifyResponsibility("Duplicated"), "duplicated");
    assert.equal(classifyResponsibility("No Reference"), "no reference");
  });

  test("returns an empty string when nothing matches", () => {
    assert.equal(classifyResponsibility("something else"), "");
    assert.equal(classifyResponsibility(""), "");
    assert.equal(classifyResponsibility(null), "");
  });

  test("'word' mode finds a stand-alone cc inside longer text", () => {
    assert.equal(classifyResponsibility("Responsibility: CC", "word"), "cc");
  });

  test("'word' mode does not match cc inside another word", () => {
    assert.equal(classifyResponsibility("account", "word"), "");
  });

  test("'exact' mode only matches when the whole value is cc", () => {
    assert.equal(classifyResponsibility("cc", "exact"), "cc");
    assert.equal(classifyResponsibility("Responsibility: CC", "exact"), "");
  });

  test("earlier rules win when several words are present", () => {
    assert.equal(classifyResponsibility("last mile customer"), "Last mile");
  });
});

describe("detectPageKind", () => {
  const cfg = {
    ticketingBackendDomain: "ticketing.example.com",
    ordersDomain: "orders.example.com",
    requestDetailsHint: "tab=request-details",
    requestPathHints: ["/request/"],
    resolutionTabHint: "tab=resolution",
    resolutionWord: "resolution",
  };

  test("request details tab", () => {
    assert.equal(detectPageKind("https://helpdesk.example.com/x?tab=request-details", "helpdesk.example.com", cfg), "request-details");
  });

  test("request page on the hosted backend", () => {
    assert.equal(detectPageKind("https://ticketing.example.com/request/42", "ticketing.example.com", cfg), "request-details");
  });

  test("resolution tab", () => {
    assert.equal(detectPageKind("https://helpdesk.example.com/x?tab=resolution", "helpdesk.example.com", cfg), "resolution");
  });

  test("a backend /request/ URL that mentions 'resolution' is the resolution page", () => {
    assert.equal(detectPageKind("https://ticketing.example.com/request/42/Resolution", "ticketing.example.com", cfg), "resolution");
  });

  test("order-tracking site", () => {
    assert.equal(detectPageKind("https://orders.example.com/orders/7", "orders.example.com", cfg), "orders");
  });

  test("anything else is unknown", () => {
    assert.equal(detectPageKind("https://example.org/", "example.org", cfg), "unknown");
    assert.equal(detectPageKind("", "", cfg), "unknown");
  });
});
