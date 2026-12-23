/**
 * E-mail templates (Arabic, RTL HTML tables) and the logic that picks one.
 *
 * Every value taken from a page (ticket fields, customer name, address,
 * free-text notes) is HTML-escaped before it is placed into the e-mail body, so
 * text such as `<img ...>` typed into a ticket cannot alter the message.
 *
 * Loaded after helpers.js; exposes the global `CSMailTemplates` in the browser.
 */
(function (root, factory) {
  const isNode = typeof module === "object" && module.exports;
  const helpers = isNode ? require("./helpers") : root.CSMailHelpers;
  const api = factory(helpers);
  if (isNode) module.exports = api;
  else root.CSMailTemplates = api;
})(typeof self !== "undefined" ? self : globalThis, function ({ escapeHtml, onlyArabic }) {
  const e = escapeHtml;
  /** Escapes text, then turns line breaks into <br>. */
  const withLineBreaks = (text) => escapeHtml(text).replace(/\n/g, "<br>");

  /**
   * @param {{companyDisplayNameAr?: string}} [options] name used inside the e-mail copy
   * @returns {{EMAIL_TEMPLATES: object[], getTemplate: (data:object)=>object, buildResolutionStarter: (template:object, data:object)=>string}}
   */
  function createTemplates(options = {}) {
    const companyName = options.companyDisplayNameAr || "";

    const EMAIL_TEMPLATES = [
      {
        kind: "complaint",
        needsResolution: true,
        name: "🟢 ميل شكوى",
        color: "#76ba21",
        html: (d) => {
          const isBranchCustomer =
            d.customerType &&
            (d.customerType.includes("عميل فرع") ||
              d.customerType.trim() === "عميل فرع");
          const branchAr = onlyArabic(d.branch);
          let subCatAr = onlyArabic(d.subCategory);

          if (d.subCategory && d.subCategory.toLowerCase().includes("quality"))
            subCatAr = "جودة منتج";
          if (d.subCategory && d.subCategory.toLowerCase().includes("transaction"))
            subCatAr = "خطأ فردي ";
          if (
            (d.subCategory && d.subCategory.toLowerCase().includes("سلوك")) ||
            (d.subCategory && d.subCategory.toLowerCase().includes("attitude"))
          )
            subCatAr = " طريقة تواصل ";
          if (!subCatAr || subCatAr.trim() === "") subCatAr = "---";

          const reviewFormatted = d.resolutionText
            ? withLineBreaks(d.resolutionText)
            : "لم يتم إدخال تفاصيل مراجعة الشكوى";
          const actionFormatted = d.takenAction
            ? withLineBreaks(d.takenAction)
            : "";

          return `<div dir="rtl">
            <p style="text-align:right; font-family:Arial; font-size:16px; font-weight:bold; margin-bottom:15px; color:#000;">
                  السادة الأفاضل ،<br>تحية طيبة وبعد ،،
              </p>
              <table border="1" style="border-collapse:collapse; width:100%; font-family:Arial; border:1px solid #333; text-align:center;">
                  <tr style="background-color:#92D050; color:white;">
                      <th style="padding:10px; width:18%;">نوع الشكوى</th>
                      <th style="padding:10px; background:white; color:black; font-weight:normal;">شكوي بخصوص ${e(subCatAr)} فرع ${e(branchAr)}</th>
                  </tr>
                  <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">رقم الشكوى</td><td style="padding:8px;">${e(d.ticketId)}</td></tr>
                  <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">تاريخ الشكوى</td><td style="padding:8px;">${e(d.ticketDate)}</td></tr>
                  <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">رقم الطلب</td><td style="padding:8px;">${e(isBranchCustomer ? "عميل فرع" : d.orderId || "---")}</td></tr>
                  <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">رقم عملية البيع</td><td style="padding:8px; font-weight:bold;">${e(d.salesTransactionNum)}</td></tr>
                  <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">تاريخ وصول الطلب</td><td style="padding:8px; font-weight:bold;">${e(d.deliveryTime || "---")}</td></tr>
                  <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">طريقة الدفع </td><td style="padding:8px; font-weight:bold;">${e(d.payment || "---")}</td></tr>
                  <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">الفرع</td><td style="padding:8px;">${e(branchAr)}</td></tr>
                  <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">العميل</td><td style="padding:8px;">${e(d.customer || "---")}</td></tr>
                  <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">رقم التواصل</td><td style="padding:8px;">${e(d.customerMobile || "---")}</td></tr>
                  <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">العنوان</td><td style="padding:8px;">${e(d.address || "---")}</td></tr>
                    <tr style="background-color:#92D050; color:white;">
                      <th style="padding:10px;">شكوي العميل </th>
                      <th style="padding:10px; background:white; color:black; font-weight:normal;">${e(subCatAr)}</th>
                  </tr>
                  <tr>
                      <td style="padding:8px; background:#92D050; font-weight:bold; color:white;">تفاصيل مراجعة الشكوى</td>
                      <td style="padding:12px 15px; line-height: 1.6;"> المراجعة تبين أن:<br>${reviewFormatted}<br> مرسل لسيادتكم شكوي العميل للمراجعة من جانب حضراتكم إن وُجدت لتجنب تكرارها مع عملاء ${e(companyName)} للحفاظ علي تجربة التسوق المتميزة المعهودة</td>
                  </tr>
                  <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">الاجراء المطلوب</td><td style="padding:8px;">${actionFormatted}</td></tr>
              </table>
          </div>`;
        },
      },
      {
        kind: "return",
        needsResolution: true,
        name: "🟡 مرتجع رغبة عميل",
        color: "#92D050",
        html: (d) => {
          const reviewFormatted = d.resolutionText
            ? withLineBreaks(d.resolutionText)
            : "لم يتم سحب تفاصيل طلب المرتجع";
          return `<div dir="rtl">
            <p style="text-align:right; font-family:Arial; font-size:16px; font-weight:bold; margin-bottom:15px; color:#000;">
                  السادة الأفاضل ،<br>تحية طيبة وبعد ،،
              </p>
          <table border="1" style="border-collapse:collapse; width:100%; font-family:Arial; border:1px solid #333; text-align:center;">
              <tr style="background-color:#92D050; color:white;"><th style="padding:10px; width:18%;">نوع الطلب</th><th style="padding:10px; background:white; color:black; font-weight:normal;">مرتجع رغبة عميل</th></tr>
              <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">رقم الطلب</td><td style="padding:8px;">${e(d.ticketId)}</td></tr>
              <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">تاريخ الطلب</td><td style="padding:8px;">${e(d.ticketDate)}</td></tr>
              <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">رقم طلب العميل </td><td style="padding:8px;">${e(d.orderId || "---")}</td></tr>
              <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">رقم عملية البيع</td><td style="padding:8px; font-weight:bold;">${e(d.salesTransactionNum)}</td></tr>
              <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">طريقة الدفع </td><td style="padding:8px; font-weight:bold;">${e(d.payment || "---")}</td></tr>
              <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">تاريخ وصول الطلب</td><td style="padding:8px; font-weight:bold;">${e(d.deliveryTime || "---")}</td></tr>
              <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">الفرع</td><td style="padding:8px;">${e(d.branch || "---")}</td></tr>
              <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;"> العميل</td><td style="padding:8px;">${e(d.customer || "---")}</td></tr>
              <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">رقم التواصل</td><td style="padding:8px;">${e(d.customerMobile || "---")}</td></tr>
              <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">العنوان</td><td style="padding:8px;">${e(d.address || "---")}</td></tr>
              <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;"> طلب العميل</td><td style="padding:12px 15px; text-align:right; line-height:1.6;">${reviewFormatted}</td></tr>
              <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">الاجراء المطلوب</td><td style="padding:8px;"></td></tr>
          </table>
      </div>`;
        },
      },
      {
        kind: "callcenter",
        needsResolution: true,
        name: "🔴 شكوى كول سنتر",
        color: "#ef4444",
        html: (d) => {
          const branchAr = onlyArabic(d.branch);
          let subCatAr = onlyArabic(d.subCategory);

          if (d.subCategory && d.subCategory.toLowerCase().includes("quality"))
            subCatAr = " جودة منتج";
          if (
            (d.subCategory && d.subCategory.toLowerCase().includes("سلوك")) ||
            (d.subCategory && d.subCategory.toLowerCase().includes("attitude"))
          )
            subCatAr = " طريقة تواصل ";
          if (d.subCategory && d.subCategory.toLowerCase().includes("transaction"))
            subCatAr = "خطأ فردي";
          if (!subCatAr || subCatAr.trim() === "") subCatAr = "---";

          const reviewFormatted = d.resolutionText
            ? withLineBreaks(d.resolutionText)
            : "لم يتم إدخال تفاصيل مراجعة الشكوى";
          const actionFormatted = d.takenAction
            ? withLineBreaks(d.takenAction)
            : "";

          return `<div dir="rtl">
            <p style="text-align:right; font-family:Arial; font-size:16px; font-weight:bold; margin-bottom:15px; color:#000;">
                  السادة الأفاضل ،<br>تحية طيبة وبعد ،،
              </p>
              <table border="1" style="border-collapse:collapse; width:100%; font-family:Arial; border:1px solid #333; text-align:center;">
                  <tr style="background-color:#92D050; color:white;">
                      <th style="padding:10px; width:18%;">نوع الشكوى</th>
                      <th style="padding:10px; background:white; color:black; font-weight:normal;">شكوي بخصوص ${e(subCatAr)} مركز الاتصال الصوتي </th>
                  </tr>
                  <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">رقم الشكوى</td><td style="padding:8px;">${e(d.ticketId)}</td></tr>
                  <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">تاريخ الشكوى</td><td style="padding:8px;">${e(d.ticketDate)}</td></tr>
                  <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">رقم الطلب</td><td style="padding:8px;">${e(d.orderId || "---")}</td></tr>
                  <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">رقم عملية البيع</td><td style="padding:8px; font-weight:bold;">${e(d.salesTransactionNum)}</td></tr>
                  <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">تاريخ وصول الطلب</td><td style="padding:8px; font-weight:bold;">${e(d.deliveryTime || "---")}</td></tr>
                  <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">طريقة الدفع </td><td style="padding:8px; font-weight:bold;">${e(d.payment || "---")}</td></tr>
                  <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">الفرع</td><td style="padding:8px;">${e(branchAr)}</td></tr>
                  <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">العميل</td><td style="padding:8px;">${e(d.customer || "---")}</td></tr>
                  <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">رقم التواصل</td><td style="padding:8px;">${e(d.customerMobile || "---")}</td></tr>
                  <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">العنوان</td><td style="padding:8px;">${e(d.address || "---")}</td></tr>

                  <tr style="background-color:#92D050; color:white;">
                      <th style="padding:10px;">شكوي العميل </th>
                      <th style="padding:10px; background:white; color:black; font-weight:normal;">${e(subCatAr)}</th>
                  </tr>
                  <tr>
                      <td style="padding:8px; background:#92D050; font-weight:bold; color:white;">تفاصيل مراجعة الشكوى</td>
                      <td style="padding:12px 15px; text-align:right; line-height: 1.6;"> المراجعة تبين أن:<br>${reviewFormatted}<br> مرسل لسيادتكم شكوي العميل للمراجعة من جانب حضراتكم إن وُجدت لتجنب تكرارها مع عملاء ${e(companyName)} للحفاظ علي تجربة التسوق المتميزة المعهودة</td>
                  </tr>
                  <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">إسم الموظف</td><td style="padding:8px;"></td></tr>
                  <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">الرقم الوظيفي</td><td style="padding:8px;">${e(d.staffId)}</td></tr>
                  <tr><td style="padding:8px; background:#92D050; font-weight:bold; color:white;">الاجراء المطلوب</td><td style="padding:8px;">${actionFormatted}</td></tr>
              </table>
          </div>`;
        },
      },
    ];

    /** Picks the right email template based on who's responsible / what kind of ticket this is. */
    const getTemplate = (data) => {
      const resp = (data.responsibility || "").toLowerCase().trim();
      const sub = (data.subCategory || "").toLowerCase().trim();

      if (
        resp === "cc" ||
        resp.includes("call center") ||
        sub.includes("wrong transaction - cc")
      ) {
        return EMAIL_TEMPLATES[2]; // call-center complaint
      } else if (sub.includes("مرتجع") || sub.includes("return")) {
        return EMAIL_TEMPLATES[1]; // customer-requested return
      } else {
        return EMAIL_TEMPLATES[0]; // branch complaint
      }
    };

    /**
     * Starter text dropped into an empty "resolution" editor so the agent only
     * has to fill in the blanks. Values coming from the ticket are escaped.
     */
    const buildResolutionStarter = (template, d) => {
      if (template.kind === "return") {
        return `<div>قام العميل بعمل طلب بتاريخ يوم .. و من ضمن المنتجات منتج :-<br><br>حيث طلب العميل بعمل مرتجع للمنتج بناءا على انه .......<br><br>تم ابلاغ ادارة الفرع بخصوص رغبة العميل</div>`;
      }

      const isEmptyValue = (v) => !v || ["", "0", "---"].includes(String(v).trim());

      const rawCategory = d.subCategory || "";
      let compTitle = "لم يتم تحديد نوع الشكوى";
      if (rawCategory) {
        const lowerCat = rawCategory.toLowerCase();
        if (lowerCat.includes("quality")) compTitle = "جودة منتج";
        else if (lowerCat.includes("transaction")) compTitle = "خطأ فردي";
        else if (lowerCat.includes("سلوك") || lowerCat.includes("attitude")) compTitle = "طريقة تواصل";
        else compTitle = rawCategory.replace(/[a-zA-Z-]/g, "").replace(/\s{2,}/g, " ").trim() || rawCategory;
      }

      const titleLine = isEmptyValue(d.product)
        ? e(compTitle)
        : `${e(compTitle)} بخصوص منتج  ${e(String(d.product).trim())}`;
      const orderText = isEmptyValue(d.orderCreated)
        ? ""
        : `تم عمل اوردر جديد للعميل برقم ${e(String(d.orderCreated).trim())}<br>`;

      return `<div>تم التواصل مع العميل وشكواه كالاتي :-<br>${titleLine}<br>بعد المراجعة تبين التالي :-<br><br>المخطئ :-<br>الاجراء المتخذ :-<br>${orderText}حالة الشكوي :-<br></div>`;
    };

    return { EMAIL_TEMPLATES, getTemplate, buildResolutionStarter };
  }

  return { createTemplates };
});
