const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { createTemplates } = require("../lib/templates");

const { EMAIL_TEMPLATES, getTemplate, buildResolutionStarter } = createTemplates({
  companyDisplayNameAr: "الشركة",
});

const ticket = {
  ticketId: "T-100",
  ticketDate: "2026-01-05",
  orderId: "98765",
  salesTransactionNum: "ST-1",
  deliveryTime: "10:30",
  payment: "Cash",
  branch: "وسط البلد - Downtown",
  customer: "Test Customer",
  customerMobile: "01000000000",
  address: "Some street",
  subCategory: "Product Quality",
  resolutionText: "line one\nline two",
  takenAction: "apology",
  staffId: "E-77",
  customerType: "---",
};

describe("getTemplate (which e-mail to send)", () => {
  test("branch complaint is the default", () => {
    assert.equal(getTemplate({ responsibility: "Operation", subCategory: "Product Quality" }).kind, "complaint");
    assert.equal(getTemplate({}).kind, "complaint");
  });

  test("call-center responsibility or sub-category selects the call-center template", () => {
    assert.equal(getTemplate({ responsibility: "cc" }).kind, "callcenter");
    assert.equal(getTemplate({ responsibility: "Call Center" }).kind, "callcenter");
    assert.equal(getTemplate({ subCategory: "Wrong Transaction - CC" }).kind, "callcenter");
  });

  test("return sub-category selects the return template", () => {
    assert.equal(getTemplate({ responsibility: "Last Mile", subCategory: "Return" }).kind, "return");
    assert.equal(getTemplate({ subCategory: "مرتجع رغبة عميل" }).kind, "return");
  });

  test("call center wins over return", () => {
    assert.equal(getTemplate({ responsibility: "cc", subCategory: "Return" }).kind, "callcenter");
  });

  test("every template has a kind, a name and an html() function", () => {
    for (const t of EMAIL_TEMPLATES) {
      assert.ok(t.kind && t.name);
      assert.equal(typeof t.html, "function");
    }
    assert.equal(new Set(EMAIL_TEMPLATES.map((t) => t.kind)).size, EMAIL_TEMPLATES.length);
  });
});

describe("e-mail body", () => {
  test("contains the ticket details", () => {
    const html = getTemplate(ticket).html(ticket);
    for (const value of ["T-100", "2026-01-05", "98765", "ST-1", "Test Customer", "01000000000", "Some street", "apology"]) {
      assert.ok(html.includes(value), `body should contain ${value}`);
    }
  });

  test("keeps line breaks of the review text", () => {
    const html = getTemplate(ticket).html(ticket);
    assert.ok(html.includes("line one<br>line two"));
  });

  test("shows the company name from the configuration", () => {
    assert.ok(getTemplate(ticket).html(ticket).includes("عملاء الشركة"));
  });

  test("uses a 'branch customer' label instead of an order number", () => {
    const html = getTemplate({ ...ticket, customerType: "عميل فرع" }).html({ ...ticket, customerType: "عميل فرع" });
    assert.ok(html.includes("عميل فرع"));
    assert.ok(!html.includes("98765"));
  });

  test("missing data never prints 'undefined' or 'null'", () => {
    for (const t of EMAIL_TEMPLATES) {
      const html = t.html({});
      assert.ok(!/undefined|null/.test(html), `${t.kind} prints undefined/null`);
    }
  });

  test("shows a fallback text when the review is missing", () => {
    assert.ok(getTemplate(ticket).html({ ...ticket, resolutionText: "" }).includes("لم يتم إدخال تفاصيل مراجعة الشكوى"));
  });
});

describe("e-mail body — HTML injection", () => {
  const payload = `<img src=x onerror=alert(1)><script>alert(2)</script>`;

  test("HTML typed into any ticket / order field is escaped, in every template", () => {
    const fields = ["ticketId", "ticketDate", "orderId", "salesTransactionNum", "deliveryTime", "payment",
      "branch", "customer", "customerMobile", "address", "subCategory", "staffId", "resolutionText", "takenAction"];
    for (const t of EMAIL_TEMPLATES) {
      for (const field of fields) {
        const html = t.html({ ...ticket, [field]: payload });
        assert.ok(!html.includes("<img src=x"), `${t.kind}.${field}: raw <img> in output`);
        assert.ok(!html.includes("<script>"), `${t.kind}.${field}: raw <script> in output`);
      }
    }
  });

  test("the escaped text is still visible to the reader", () => {
    const html = getTemplate(ticket).html({ ...ticket, customer: "A & B <Co>" });
    assert.ok(html.includes("A &amp; B &lt;Co&gt;"));
  });

  test("quotes cannot break out of an attribute-like context", () => {
    const html = getTemplate(ticket).html({ ...ticket, address: `" onmouseover="x` });
    assert.ok(html.includes("&quot; onmouseover=&quot;x"));
  });
});

describe("buildResolutionStarter", () => {
  const complaint = EMAIL_TEMPLATES.find((t) => t.kind === "complaint");
  const ret = EMAIL_TEMPLATES.find((t) => t.kind === "return");

  test("return template gets the return starter", () => {
    assert.ok(buildResolutionStarter(ret, {}).includes("قام العميل بعمل طلب بتاريخ"));
  });

  test("complaint starter contains the note markers the parser relies on", () => {
    const html = buildResolutionStarter(complaint, { subCategory: "Product Quality" });
    for (const marker of ["بعد المراجعة تبين التالي", "المخطئ", "الاجراء المتخذ", "حالة الشكوي"]) {
      assert.ok(html.includes(marker), `starter should contain "${marker}"`);
    }
  });

  test("category is translated and the product is added when known", () => {
    const html = buildResolutionStarter(complaint, { subCategory: "Product Quality", product: "Milk" });
    assert.ok(html.includes("جودة منتج بخصوص منتج  Milk"));
  });

  test("an unknown product ('---', '0', empty) is left out", () => {
    for (const product of ["---", "0", "", undefined]) {
      assert.ok(!buildResolutionStarter(complaint, { subCategory: "Product Quality", product }).includes("بخصوص منتج"));
    }
  });

  test("the created order number is added only when there is one", () => {
    assert.ok(buildResolutionStarter(complaint, { orderCreated: "555" }).includes("برقم 555"));
    for (const orderCreated of ["0", "---", "", undefined]) {
      assert.ok(!buildResolutionStarter(complaint, { orderCreated }).includes("تم عمل اوردر جديد"));
    }
  });

  test("ticket values are escaped", () => {
    const html = buildResolutionStarter(complaint, { subCategory: "x", product: "<b>boom</b>", orderCreated: "<i>1</i>" });
    assert.ok(!html.includes("<b>boom") && !html.includes("<i>1"));
  });

  test("a note built from the starter is parsed back correctly by parseResolutionText", () => {
    const { parseResolutionText } = require("../lib/helpers");
    const text = buildResolutionStarter(complaint, { subCategory: "Product Quality" })
      .replace(/<br>/g, "\n")
      .replace(/<[^>]+>/g, "")
      .replace("بعد المراجعة تبين التالي :-", "بعد المراجعة تبين التالي :- المنتج تالف")
      .replace("الاجراء المتخذ :-", "الاجراء المتخذ :- تم الاعتذار");
    assert.deepEqual(parseResolutionText(text), { reviewDetails: "المنتج تالف", takenAction: "تم الاعتذار" });
  });
});
