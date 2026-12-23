/**
 * @project   Complaint Routing & Email Drafting Assistant (TicketToMail)
 * @author    Mohamed Hagag
 * @summary   Chrome extension (content script) that removes the manual work of
 *            closing a customer-complaint ticket at a retail contact center: it
 *            reads the ticket's structured fields and the agent's resolution
 *            notes off the helpdesk page, runs them through a rules engine that
 *            decides *who* must receive the complaint e-mail (branch manager?
 *            delivery ops? quality? accounting for tax-invoice issues?) and
 *            *what* it should say, then offers a one-click "Generate Email"
 *            widget on the page and a matching "copy" widget in Outlook.
 *
 * @note      Sanitized portfolio version of a tool used in production. All
 *            company-specific data (staff e-mails, distribution lists, branch
 *            list, domains, field ids, page selectors) has been replaced with
 *            placeholders — see APP_CONFIG below and lib/routing-config.js.
 *
 *            The logic that matters for correctness lives in lib/ (routing
 *            engine, e-mail templates, parsers). It has no DOM or chrome.*
 *            dependency and is covered by unit tests (see /test). This file
 *            only reads the page and wires everything to the UI.
 */

(function () {
  // ==========================================
  // 0. Configuration — replace with your own values
  // ==========================================
  const APP_CONFIG = {
    helpdeskDomain: "helpdesk.yourcompany.example.com",
    ordersDomain: "orders.yourcompany.example.com",
    ticketingBackendDomain: "ticketing.yourcompany.example.com", // hosted backend of the helpdesk
    companyDisplayNameAr: "الشركة", // used inside the generated email copy

    // Helpdesk ticket page: how to find each piece of data in the markup.
    ticketPage: {
      fieldIdAttribute: "data-field-id", // attribute that carries a field's id
      fieldIds: {
        subCategory: "subcategory",
        item: "item",
        salesTransactionNum: "sales-transaction-number",
        branch: "branch",
        orderCreated: "order-created",
        customerMobile: "customer-mobile",
        orderNumber: "order-number",
        product: "product",
        staffId: "staff-id",
      },
      // Where a field's visible value lives inside its container (first match wins)
      fieldValueSelectors: ["div[data-display-type]", "div", "a"],
      ticketId: ".ticket-id",
      ticketDate: "#ticket-created-date",
      responsibilityLabel: "Responsibility",
      responsibilityValueSelector: ".select-value, option:checked, .select2-selection__rendered, input",
      responsibilityContainerSelector: "[data-field-id], .property-field, li, tr",
      customerTypeScanSelector: "tr, li, .form-field, div, span[data-field-id]",
      resolutionContainer: '[data-field-id="resolution-content"] .personalize-wrapper',
      editorFrame: "iframe.rich-text-editor", // rich-text editor of the resolution tab
    },

    // URL fragments that tell the helpdesk pages apart
    urlHints: {
      requestDetailsHint: "tab=request-details",
      requestPathHints: ["/request/"],
      resolutionTabHint: "tab=resolution",
      resolutionWord: "resolution",
    },

    // Order-tracking page
    orderPage: {
      rowSelector: "p.flex.justify-between",
      valueSelector: "span.text-black",
      orderIdSelector: "h1.text-xl.font-bold",
      totalSelector: "span.font-bold.text-xl.mr-1",
      labels: {
        customer: "اسم العميل",
        phone: "الهاتف",
        address: "العنوان",
        deliveryTime: "ميعاد الإستلام",
        payment: "وسيلة الدفع",
      },
    },
  };

  // Pure, unit-tested logic (loaded before this file, see manifest.json)
  if (
    typeof CSMailHelpers === "undefined" ||
    typeof CSMailConfig === "undefined" ||
    typeof CSMailRouting === "undefined" ||
    typeof CSMailTemplates === "undefined"
  ) {
    console.error("[TicketToMail] files in lib/ were not loaded");
    return;
  }
  const { escapeHtml, classifyResponsibility, parseResolutionText, detectPageKind } = CSMailHelpers;
  const router = CSMailRouting.createRouter(CSMailConfig);
  const { getTemplate, buildResolutionStarter } = CSMailTemplates.createTemplates({
    companyDisplayNameAr: APP_CONFIG.companyDisplayNameAr,
  });

  const PAGE_HINTS = {
    ...APP_CONFIG.urlHints,
    ticketingBackendDomain: APP_CONFIG.ticketingBackendDomain,
    ordersDomain: APP_CONFIG.ordersDomain,
  };

  const ROUTING_WARNING_MESSAGES = {
    "branch-unmatched": "⚠️ الفرع غير مطابق لأي فرع معروف — حدد المستلمين (To) يدوياً.",
    "tax-contact-missing": "⚠️ إيميل حسابات الفرع غير موجود — أضفه يدوياً.",
    "no-recipient": "⚠️ لا يوجد مستلم (To) محدد — راجع الإيميل قبل الإرسال.",
  };

  // ==========================================
  // 🌟 Outlook helper widget (runs on outlook.office.com — offers one-click
  // copy of the To/CC/body generated on the helpdesk page)
  // ==========================================
  function initOutlookWidget() {
    chrome.storage.local.get("outlookTransferData", (result) => {
      const data = result.outlookTransferData;
      if (!data) return;

      if (data.subject) {
        const autoFillSubject = () => {
          const subInput = document.querySelector(
            'input[aria-label*="subject" i], input[aria-label*="موضوع"], input[placeholder*="subject" i], input[placeholder*="موضوع"]',
          );
          if (subInput) {
            subInput.value = data.subject;
            subInput.dispatchEvent(new Event("input", { bubbles: true }));
            subInput.dispatchEvent(new Event("change", { bubbles: true }));
            return true;
          }
          return false;
        };
        if (!autoFillSubject()) {
          let attempts = 0;
          const subInterval = setInterval(() => {
            attempts++;
            if (autoFillSubject() || attempts > 10) clearInterval(subInterval);
          }, 1000);
        }
      }

      if (document.getElementById("cs-outlook-widget")) return;

      const styleTag = document.createElement("style");
      styleTag.textContent = `
        .cs-ow-hidden { opacity: 0 !important; visibility: hidden !important; pointer-events: none !important; transform: translateX(30px) !important; transition: all 0.3s ease !important; }
        .cs-outlook-widget {
          position: fixed !important; top: 80px !important; right: 30px !important; z-index: 999999 !important;
          width: 260px !important; background: rgba(255, 255, 255, 0.95) !important;
          backdrop-filter: blur(10px) !important; border: 1px solid rgba(0,0,0,0.1) !important;
          border-radius: 16px !important; box-shadow: 0 10px 30px rgba(0,0,0,0.15) !important;
          padding: 15px !important; font-family: 'Segoe UI', Arial, sans-serif !important;
          direction: rtl !important; display: flex !important; flex-direction: column !important; gap: 10px !important;
          transition: all 0.3s ease !important;
        }
        .cs-ow-mini-btn {
          position: fixed !important; top: 80px !important; right: 0 !important; z-index: 999998 !important;
          background: linear-gradient(135deg, #1E87DD, #166fb5) !important; color: white !important;
          padding: 12px 15px !important; border-radius: 16px 0 0 16px !important;
          cursor: pointer !important; font-size: 20px !important; box-shadow: -4px 4px 15px rgba(0,0,0,0.15) !important;
          transition: all 0.3s ease !important; display: flex !important; align-items: center !important; justify-content: center !important;
        }
        .cs-ow-mini-btn:hover { transform: translateX(-5px) !important; }
        .cs-ow-header {
          display: flex !important; justify-content: space-between !important; align-items: center !important;
          border-bottom: 1px solid #eee !important; padding-bottom: 10px !important; margin-bottom: 5px !important;
        }
        .cs-ow-title { font-weight: bold !important; color: #1E87DD !important; font-size: 15px !important; margin: 0 !important; }
        .cs-ow-close {
          cursor: pointer !important; color: #888 !important; border: none !important; background: none !important;
          font-size: 16px !important; transition: color 0.2s !important;
        }
        .cs-ow-close:hover { color: #ff4d4d !important; }
        .cs-ow-btn {
          display: flex !important; align-items: center !important; justify-content: space-between !important;
          padding: 10px 12px !important; border: none !important; border-radius: 8px !important;
          cursor: pointer !important; font-size: 14px !important; font-weight: bold !important;
          transition: all 0.2s ease !important; color: #fff !important; width: 100% !important;
        }
        .cs-ow-btn span { pointer-events: none !important; }
        .cs-ow-btn.to { background: linear-gradient(135deg, #2c3e50, #34495e) !important; }
        .cs-ow-btn.to:hover { transform: translateY(-2px) !important; box-shadow: 0 4px 10px rgba(44, 62, 80, 0.4) !important; }
        .cs-ow-btn.cc { background: linear-gradient(135deg, #7f8c8d, #95a5a6) !important; }
        .cs-ow-btn.cc:hover { transform: translateY(-2px) !important; box-shadow: 0 4px 10px rgba(127, 140, 141, 0.4) !important; }
        .cs-ow-btn.sub { background: linear-gradient(135deg, #e67e22, #f39c12) !important; }
        .cs-ow-btn.sub:hover { transform: translateY(-2px) !important; box-shadow: 0 4px 10px rgba(230, 126, 34, 0.4) !important; }
        .cs-ow-btn.table { background: linear-gradient(135deg, #27ae60, #2ecc71) !important; }
        .cs-ow-btn.table:hover { transform: translateY(-2px) !important; box-shadow: 0 4px 10px rgba(39, 174, 96, 0.4) !important; }
        .cs-ow-btn.copied { background: #1abc9c !important; }
      `;
      document.head.appendChild(styleTag);
      const widget = document.createElement("div");
      widget.className = "cs-outlook-widget";
      widget.id = "cs-outlook-widget";

      widget.innerHTML = `
        <div class="cs-ow-header">
          <h3 class="cs-ow-title">✨ أداة الإيميلات</h3>
          <button class="cs-ow-close" title="إغلاق">✖</button>
        </div>
        <button class="cs-ow-btn to" data-type="to"><span>نسخ To</span> <span>📋</span></button>
        <button class="cs-ow-btn cc" data-type="cc"><span>نسخ CC</span> <span>📋</span></button>
        <button class="cs-ow-btn table" data-type="body"><span>نسخ الجدول</span> <span>🎨</span></button>
      `;

      document.body.appendChild(widget);

      const handleCopy = async (btn, type) => {
        try {
          if (type === "body") {
            const blob = new Blob([data[type]], { type: "text/html" });
            await navigator.clipboard.write([
              new ClipboardItem({ "text/html": blob }),
            ]);
          } else {
            await navigator.clipboard.writeText(data[type] || "");
          }

          const originalBg = btn.style.background;
          btn.classList.add("copied");
          btn.innerHTML = `<span>تم النسخ!</span> <span>✅</span>`;
          setTimeout(() => {
            btn.classList.remove("copied");
            btn.style.background = originalBg;
            if (type === "to")
              btn.innerHTML = `<span>نسخ To</span> <span>📋</span>`;
            if (type === "cc")
              btn.innerHTML = `<span>نسخ CC</span> <span>📋</span>`;
            if (type === "subject")
              btn.innerHTML = `<span>نسخ Subject</span> <span>📋</span>`;
            if (type === "body")
              btn.innerHTML = `<span>نسخ الجدول</span> <span>🎨</span>`;
          }, 1500);
        } catch (err) {
          console.error("Failed to copy:", err);
        }
      };

      widget.querySelectorAll(".cs-ow-btn").forEach((btn) => {
        btn.addEventListener("click", () => handleCopy(btn, btn.dataset.type));
      });

      const miniBtn = document.createElement("div");
      miniBtn.className = "cs-ow-mini-btn cs-ow-hidden";
      miniBtn.innerHTML = "📧";
      miniBtn.title = "فتح أداة الإيميلات";
      document.body.appendChild(miniBtn);

      widget.querySelector(".cs-ow-close").addEventListener("click", () => {
        widget.classList.add("cs-ow-hidden");
        miniBtn.classList.remove("cs-ow-hidden");
      });

      miniBtn.addEventListener("click", () => {
        miniBtn.classList.add("cs-ow-hidden");
        widget.classList.remove("cs-ow-hidden");
      });
    });
  }

  // ==========================================
  // 🛠️ Main tool: data extraction (helpdesk ticket page & order-tracking page)
  //    + routing + floating action button
  // ==========================================
  function injectComplaintRoutingWidget() {
    if (document.getElementById("cs-main-container")) return;

    const T = APP_CONFIG.ticketPage;
    const O = APP_CONFIG.orderPage;

    /** Reads the ticket's structured fields off the helpdesk request page. */
    const extractTicketData = () => {
      if (
        !window.location.host.includes(APP_CONFIG.helpdeskDomain) &&
        !window.location.host.includes(APP_CONFIG.ticketingBackendDomain)
      )
        return {};

      const getFieldValue = (fieldId) => {
        const parent = document.querySelector(`span[${T.fieldIdAttribute}="${fieldId}"]`);
        if (!parent) return "---";
        let inner = parent;
        for (const selector of T.fieldValueSelectors) {
          const found = parent.querySelector(selector);
          if (found) {
            inner = found;
            break;
          }
        }
        return inner.innerText.trim() || "---";
      };

      const getResponsibilityRobust = () => {
        // 1) values of dropdowns / inputs on the page ("exact": a bare "cc" only)
        for (const input of document.querySelectorAll(T.responsibilityValueSelector)) {
          const found = classifyResponsibility(input.innerText || input.value || "", "exact");
          if (found) return found;
        }
        // 2) the container next to the "Responsibility" label
        for (const el of document.querySelectorAll("span, label, div")) {
          if (el.innerText && el.innerText.trim() === T.responsibilityLabel) {
            const container =
              el.closest(T.responsibilityContainerSelector) || el.parentElement.parentElement;
            if (container) {
              const found = classifyResponsibility(container.innerText, "word");
              if (found) return found;
            }
          }
        }
        return "---";
      };

      const getCustomerType = () => {
        for (const f of document.querySelectorAll(T.customerTypeScanSelector)) {
          if (f.innerText && (f.innerText.includes("Customer Type") || f.innerText.includes("نوع العميل"))) {
            return f.innerText.replace(/Customer Type|نوع العميل|[:\-：\n]/g, "").trim();
          }
        }
        return "---";
      };

      const ids = T.fieldIds;
      return {
        ticketId: document.querySelector(T.ticketId)?.innerText.trim() || "---",
        ticketDate: document.querySelector(T.ticketDate)?.innerText.trim() || "---",
        subCategory: getFieldValue(ids.subCategory),
        salesTransactionNum: getFieldValue(ids.salesTransactionNum),
        branch: getFieldValue(ids.branch),
        responsibility: getResponsibilityRobust(),
        orderCreated: getFieldValue(ids.orderCreated),
        customerType: getCustomerType(),
        customerMobile: getFieldValue(ids.customerMobile),
        item: getFieldValue(ids.item),
        orderNumber: getFieldValue(ids.orderNumber),
        product: getFieldValue(ids.product),
        staffId: getFieldValue(ids.staffId),
      };
    };

    /** Reads customer/order fields off the order-tracking page. */
    const extractOTAData = () => {
      if (!window.location.host.includes(APP_CONFIG.ordersDomain)) return {};
      const getVal = (label) => {
        const rows = Array.from(document.querySelectorAll(O.rowSelector));
        const target = rows.find((p) => p.innerText.includes(label));
        return target ? target.querySelector(O.valueSelector)?.innerText.trim() : "";
      };
      return {
        orderId: document.querySelector(O.orderIdSelector)?.innerText.replace(/[^\d]/g, "") || "",
        customer: getVal(O.labels.customer),
        phone: getVal(O.labels.phone),
        address: getVal(O.labels.address),
        deliveryTime: getVal(O.labels.deliveryTime),
        payment: getVal(O.labels.payment),
        totalPrice: (document.querySelector(O.totalSelector)?.innerText.trim() || "") + " ج.م",
      };
    };

    /** Reads the saved resolution note off the page and parses it (see lib/helpers.js). */
    const extractResolutionText = () => {
      try {
        const container = document.querySelector(T.resolutionContainer);
        if (!container) return { reviewDetails: "", takenAction: "" };
        return parseResolutionText(container.innerText || container.textContent);
      } catch (err) {
        console.error("Error extracting resolution text:", err);
        return { reviewDetails: "", takenAction: "" };
      }
    };

    // Watches the resolution tab and drops in a starter note for the agent to
    // complete, if the editor is still empty.
    setInterval(() => {
      if (!window.location.href.toLowerCase().includes(APP_CONFIG.urlHints.resolutionWord)) return;
      const iframe = document.querySelector(T.editorFrame);
      if (!iframe) return;
      const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document;
      if (!iframeDoc || !iframeDoc.body) return;
      if (iframeDoc.body.innerText.trim()) return; // already has text

      chrome.storage.local.get("csTicketData", (result) => {
        const ticketData = result.csTicketData || {};
        iframeDoc.body.innerHTML = buildResolutionStarter(getTemplate(ticketData), ticketData);
      });
    }, 1500);

    const styleTag = document.createElement("style");
    styleTag.textContent = `
      .cs-fab-container, .cs-fab-container * {
        box-sizing: border-box !important; margin: 0 !important; padding: 0;
        font-family: Arial, Helvetica, sans-serif !important; line-height: normal !important; letter-spacing: normal !important;
      }
      .cs-fab-container {
        position: fixed !important; z-index: 999999 !important; display: flex !important; flex-direction: column !important;
        gap: 10px !important; align-items: flex-end !important; direction: rtl !important;
        pointer-events: none !important;
      }
      .cs-toggle-btn {
        width: 52px !important; height: 52px !important; border-radius: 50% !important; background: linear-gradient(135deg, #1E87DD, #166fb5) !important;
        color: white !important; border: none !important; cursor: pointer !important; display: flex !important; align-items: center !important; justify-content: center !important;
        box-shadow: 0 4px 15px rgba(30, 135, 221, 0.4) !important; font-size: 22px !important; transition: transform 0.3s cubic-bezier(0.4, 0, 0.2, 1), background 0.3s !important;
        pointer-events: auto !important;
      }
      .cs-toggle-btn:hover { transform: scale(1.08) !important; box-shadow: 0 6px 20px rgba(30, 135, 221, 0.55) !important; }
      .cs-menu-box {
        display: flex !important; flex-direction: column !important; gap: 8px !important; align-items: flex-end !important;
        opacity: 0 !important; visibility: hidden !important; transform: translateY(-12px) scale(0.9) !important;
        transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1) !important; pointer-events: none !important;
      }
      .cs-menu-box.open {
        opacity: 1 !important; visibility: visible !important; transform: translateY(0) scale(1) !important;
        pointer-events: auto !important;
      }
      .cs-action-btn {
        border: none !important; border-radius: 8px !important; cursor: pointer !important; font-weight: bold !important;
        box-shadow: 0 4px 12px rgba(0,0,0,0.15) !important; transition: all 0.2s ease !important;
        white-space: nowrap !important; display: inline-block !important; text-align: center !important;
      }
      .cs-email-btn { padding: 12px 18px !important; background: #1E87DD !important; color: white !important; font-size: 14px !important; width: auto !important; height: auto !important; }
      .cs-email-btn:hover { background: #156fb5 !important; transform: translateY(-2px) !important; }
      .cs-clear-btn { padding: 6px 12px !important; background: #ff4d4d !important; color: white !important; font-size: 11px !important; opacity: 0.9 !important; width: auto !important; height: auto !important; }
      .cs-clear-btn:hover { background: #e04343 !important; transform: translateY(-1px) !important; opacity: 1 !important; }
    `;
    document.head.appendChild(styleTag);

    const container = document.createElement("div");
    container.className = "cs-fab-container";
    container.id = "cs-main-container";
    container.style.setProperty("top", "100px", "important");
    container.style.setProperty("right", "50px", "important");

    const toggleBtn = document.createElement("button");
    toggleBtn.className = "cs-toggle-btn";
    toggleBtn.innerHTML = "➤";
    toggleBtn.title = "أضغط لأرسال ميل";

    const menuBox = document.createElement("div");
    menuBox.className = "cs-menu-box";

    const mainBtn = document.createElement("button");
    mainBtn.className = "cs-action-btn cs-email-btn";
    mainBtn.textContent = "✨Generate Email";

    const clearBtn = document.createElement("button");
    clearBtn.className = "cs-action-btn cs-clear-btn";
    clearBtn.textContent = "🗑️ clear data";

    let isDragging = false,
      hasMoved = false,
      startX,
      startY,
      initialLeft,
      initialTop;

    toggleBtn.addEventListener("mousedown", (e) => {
      isDragging = true;
      hasMoved = false;
      const rect = container.getBoundingClientRect();
      container.style.setProperty("right", "auto", "important");
      container.style.setProperty("left", rect.left + "px", "important");
      container.style.setProperty("top", rect.top + "px", "important");
      startX = e.clientX;
      startY = e.clientY;
      initialLeft = rect.left;
      initialTop = rect.top;
      toggleBtn.style.cursor = "grabbing";
    });

    document.addEventListener("mousemove", (e) => {
      if (isDragging) {
        e.preventDefault();
        hasMoved = true;
        container.style.setProperty(
          "left",
          initialLeft + (e.clientX - startX) + "px",
          "important",
        );
        container.style.setProperty(
          "top",
          initialTop + (e.clientY - startY) + "px",
          "important",
        );
      }
    });

    document.addEventListener("mouseup", () => {
      isDragging = false;
      toggleBtn.style.cursor = "pointer";
    });

    toggleBtn.onclick = () => {
      if (hasMoved) return;
      const isOpen = menuBox.classList.toggle("open");
      toggleBtn.innerHTML = isOpen ? "❌" : "➤";
      toggleBtn.style.setProperty(
        "background",
        isOpen
          ? "linear-gradient(135deg, #34495e, #2c3e50)"
          : "linear-gradient(135deg, #1E87DD, #166fb5)",
        "important",
      );
    };

    const saveAndOpenOutlook = (mergedData, t) => {
      const routingData = router.generateRoutingBlock(mergedData);
      const emailHtml = t.html(mergedData);

      const transferData = {
        to: routingData.to,
        cc: routingData.cc,
        subject: routingData.subject,
        body: emailHtml,
      };

      // Tell the agent what must be completed by hand (unknown branch, ...)
      const warningText = routingData.warnings
        .map((code) => ROUTING_WARNING_MESSAGES[code])
        .filter(Boolean)
        .join("\n");
      if (warningText) alert(warningText);

      chrome.storage.local.set({ outlookTransferData: transferData }, () => {
        window.open("https://outlook.office.com/mail/deeplink/compose", "_blank");
        chrome.storage.local.remove("csTicketData");
      });
    };

    mainBtn.onclick = () => {
      chrome.storage.local.get("csTicketData", (result) => {
        let mergedData = result.csTicketData || {};
        const kind = detectPageKind(window.location.href, window.location.host, PAGE_HINTS);

        // Step 1 — ticket page: save the structured fields
        if (kind === "request-details") {
          mergedData = { ...mergedData, ...extractTicketData() };
          chrome.storage.local.set({ csTicketData: mergedData }, () => {
            const t = getTemplate(mergedData);
            if (t.needsResolution) {
              alert(
                `✅ تم حفظ داتا التيكت الأساسية.\nنوع الإيميل المكتشف: ${t.name}\nتوجهالي الآن لتاب Resolution.`,
              );
            } else {
              alert(
                `💾 تم الحفظ.\nنوع الإيميل المكتشف: ${t.name}\nافتح صفحة الطلب واضغط نفس الزر للدمج.`,
              );
            }
          });
          return;
        }

        // Step 2 — resolution tab: save the review details and the action taken
        if (kind === "resolution") {
          const t = getTemplate(mergedData);
          if (!t.needsResolution) {
            alert(`⚠️ خطوة الريزوليوشن غير مطلوبة في (${t.name}). توجه مباشرة لصفحة الطلب.`);
            return;
          }

          const resData = extractResolutionText();
          if (!resData.reviewDetails) {
            alert(
              "❌ لم أتمكن من إيجاد نص الريزوليوشن.\nتأكد إنك عملت 'Save' والنص ظاهر قدامك في الصفحة مش جوه مربع التعديل.",
            );
            return;
          }

          mergedData.resolutionText = resData.reviewDetails;
          mergedData.takenAction = resData.takenAction || "لم يتم تسجيل إجراء";

          const isBranchCustomer =
            mergedData.customerType &&
            (mergedData.customerType.includes("عميل فرع") ||
              mergedData.customerType.trim() === "عميل فرع");

          if (isBranchCustomer) {
            saveAndOpenOutlook(mergedData, t);
          } else {
            chrome.storage.local.set({ csTicketData: mergedData }, () => {
              alert(
                "✅ تم سحب مراجعة الشكوى والإجراء المتخذ بنجاح!\n\nتوجه الآن إلى صفحة الطلب واضغط على نفس الزر لتجهيز الإيميل.",
              );
            });
          }
          return;
        }

        // Step 3 — order page: merge order data, build the e-mail, open Outlook
        if (kind === "orders") {
          mergedData = { ...mergedData, ...extractOTAData() };
          const t = getTemplate(mergedData);

          if (
            (t.kind === "complaint" || t.kind === "callcenter") &&
            (!mergedData.ticketId || mergedData.branch === "---")
          ) {
            const backup = extractTicketData();
            if (backup.ticketId && backup.ticketId !== "---") {
              mergedData = { ...backup, ...mergedData };
            }
          }
          saveAndOpenOutlook(mergedData, t);
        }
      });
    };

    clearBtn.onclick = () => {
      chrome.storage.local.remove("csTicketData");
      chrome.storage.local.remove("outlookTransferData");
      alert("تم مسح الذاكرة المؤقتة بنجاح 🧹");
    };

    menuBox.appendChild(mainBtn);
    menuBox.appendChild(clearBtn);
    container.appendChild(toggleBtn);
    container.appendChild(menuBox);
    document.body.appendChild(container);
  }

  // ==========================================
  // 🚀 Entry point — decide what to run based on which site we're on
  // ==========================================
  if (window.location.host.includes("outlook.office.com")) {
    setTimeout(initOutlookWidget, 2000);
  } else {
    setTimeout(injectComplaintRoutingWidget, 2000);
  }
})();
