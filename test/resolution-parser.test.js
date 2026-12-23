const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { parseResolutionText } = require("../lib/helpers");

describe("parseResolutionText", () => {
  test("text on the lines after each marker", () => {
    const note = [
      "تم التواصل مع العميل وشكواه كالاتي :-",
      "جودة منتج بخصوص منتج لبن",
      "بعد المراجعة تبين التالي :-",
      "المنتج كان منتهي الصلاحية",
      "المخطئ :- الفرع",
      "الاجراء المتخذ :-",
      "تم الاعتذار للعميل",
      "حالة الشكوي :- مغلقة",
    ].join("\n");
    assert.deepEqual(parseResolutionText(note), {
      reviewDetails: "المنتج كان منتهي الصلاحية",
      takenAction: "تم الاعتذار للعميل",
    });
  });

  test("text on the same line as its marker", () => {
    const note = "بعد المراجعة تبين التالي :- المنتج كان منتهي الصلاحية\nالمخطئ :- الفرع\nالاجراء المتخذ :- تم الاعتذار\nحالة الشكوي :- مغلقة";
    assert.deepEqual(parseResolutionText(note), {
      reviewDetails: "المنتج كان منتهي الصلاحية",
      takenAction: "تم الاعتذار",
    });
  });

  test("multi-line review and action keep their line breaks", () => {
    const note = "بعد المراجعة تبين التالي :-\nسطر 1\nسطر 2\nالاجراء المتخذ :-\nإجراء 1\nإجراء 2\nحالة الشكوي :-";
    const out = parseResolutionText(note);
    assert.equal(out.reviewDetails, "سطر 1\nسطر 2");
    assert.equal(out.takenAction, "إجراء 1\nإجراء 2");
  });

  test("the culprit section is cut off the review", () => {
    const out = parseResolutionText("بعد المراجعة تبين التالي :- الطلب تأخر\nالمخطئ :- التوصيل\nالاجراء المتخذ :- اعتذار");
    assert.equal(out.reviewDetails, "الطلب تأخر");
    assert.ok(!out.reviewDetails.includes("المخطئ"));
  });

  test("quotation marks are removed", () => {
    const out = parseResolutionText('بعد المراجعة تبين التالي :- "تأخير" في التوصيل\nالاجراء المتخذ :- اعتذار');
    assert.equal(out.reviewDetails, "تأخير في التوصيل");
  });

  test("the review marker may omit the 'تبين التالي' words", () => {
    const out = parseResolutionText("بعد المراجعة :- خطأ في الفاتورة");
    assert.equal(out.reviewDetails, "خطأ في الفاتورة");
  });

  test("review without an action section", () => {
    assert.deepEqual(parseResolutionText("بعد المراجعة تبين التالي :- تأخير"), {
      reviewDetails: "تأخير",
      takenAction: "",
    });
  });

  test("action without a status section runs to the end of the note", () => {
    const out = parseResolutionText("بعد المراجعة تبين التالي :- تأخير\nالاجراء المتخذ :- اعتذار وتعويض");
    assert.equal(out.takenAction, "اعتذار وتعويض");
  });

  test("a note without any marker is treated as the review", () => {
    assert.deepEqual(parseResolutionText("العميل اشتكى من التأخير"), {
      reviewDetails: "العميل اشتكى من التأخير",
      takenAction: "",
    });
  });

  test("a review marker with nothing after it gives an empty review (not the whole note)", () => {
    const out = parseResolutionText("بعد المراجعة تبين التالي :-\nالاجراء المتخذ :- اعتذار");
    assert.equal(out.reviewDetails, "");
    assert.equal(out.takenAction, "اعتذار");
  });

  test("empty / missing input gives empty strings", () => {
    assert.deepEqual(parseResolutionText(""), { reviewDetails: "", takenAction: "" });
    assert.deepEqual(parseResolutionText(null), { reviewDetails: "", takenAction: "" });
    assert.deepEqual(parseResolutionText(undefined), { reviewDetails: "", takenAction: "" });
  });
});
