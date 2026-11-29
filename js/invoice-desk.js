import { AuditPolicies, createInitialInvoices } from "./invoice-data.js";

const VALID_STATUS_FILTERS = new Set([
  "all",
  "pending_review",
  "discrepancy_flagged",
  "approved_for_payment",
  "dispute_filed"
]);

function formatUsd(amount) {
  return `$${Number(amount).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

function cloneInvoice(inv) {
  return { ...inv };
}

/**
 * Deterministic 3-way PO/Receipt/Invoice audit desk powering both the UI and agentic tools.
 */
export class InvoiceDeskApp {
  constructor() {
    this.version = 1;
    this.invoices = createInitialInvoices();
    this.activeFilter = "all";
    this.selectedInvoiceId = "INV-2026-401";
    this.feedback = {
      type: "info",
      text: "Ready. Select an invoice or ask the assistant below to audit variances."
    };
    this.activityLog = [
      "Ledger initialized with 5 vendor invoices under Audit Policy v1 (0.00 USD tolerance)."
    ];
    this.domBound = false;
  }

  getAuditPolicies() {
    return {
      ...AuditPolicies,
      rules: [...AuditPolicies.rules]
    };
  }

  findInvoice(invoiceId) {
    if (!invoiceId || typeof invoiceId !== "string") {
      return null;
    }
    return this.invoices.find((item) => item.invoiceId === invoiceId.trim()) || null;
  }

  computeSummary() {
    let pendingCount = 0;
    let pendingTotalUsd = 0;
    let flaggedCount = 0;
    let flaggedVarianceUsd = 0;
    let approvedCount = 0;
    let approvedTotalUsd = 0;
    let disputedCount = 0;
    let disputedTotalUsd = 0;

    for (const inv of this.invoices) {
      if (inv.status === "pending_review") {
        pendingCount += 1;
        pendingTotalUsd += inv.invoicedTotalUsd;
      } else if (inv.status === "discrepancy_flagged") {
        flaggedCount += 1;
        flaggedVarianceUsd += inv.discrepancyUsd;
      } else if (inv.status === "approved_for_payment") {
        approvedCount += 1;
        approvedTotalUsd += inv.invoicedTotalUsd;
      } else if (inv.status === "dispute_filed") {
        disputedCount += 1;
        disputedTotalUsd += inv.discrepancyUsd;
      }
    }

    return {
      totalInvoices: this.invoices.length,
      pendingCount,
      pendingTotalUsd,
      flaggedCount,
      flaggedVarianceUsd,
      approvedCount,
      approvedTotalUsd,
      disputedCount,
      disputedTotalUsd
    };
  }

  getVisibleInvoices() {
    if (this.activeFilter === "all") {
      return this.invoices.map(cloneInvoice);
    }
    return this.invoices
      .filter((inv) => inv.status === this.activeFilter)
      .map(cloneInvoice);
  }

  getLedgerState() {
    return {
      version: this.version,
      activeFilter: this.activeFilter,
      selectedInvoiceId: this.selectedInvoiceId,
      summary: this.computeSummary(),
      invoices: this.invoices.map(cloneInvoice),
      activityLog: [...this.activityLog]
    };
  }

  searchInvoices({ status, vendorQuery, minVarianceUsd } = {}) {
    if (status !== undefined && status !== null && !VALID_STATUS_FILTERS.has(status)) {
      return {
        ok: false,
        reason: `Unsupported status filter: ${status}.`
      };
    }
    if (minVarianceUsd !== undefined && (typeof minVarianceUsd !== "number" || Number.isNaN(minVarianceUsd) || minVarianceUsd < 0)) {
      return {
        ok: false,
        reason: "minVarianceUsd must be a non-negative number."
      };
    }
    const query = typeof vendorQuery === "string" ? vendorQuery.trim().toLowerCase() : "";
    const statusTarget = status || "all";
    const threshold = typeof minVarianceUsd === "number" ? minVarianceUsd : 0;

    const matches = this.invoices
      .filter((inv) => {
        if (statusTarget !== "all" && inv.status !== statusTarget) {
          return false;
        }
        if (query && !inv.vendorName.toLowerCase().includes(query) && !inv.invoiceId.toLowerCase().includes(query)) {
          return false;
        }
        if (inv.discrepancyUsd < threshold) {
          return false;
        }
        return true;
      })
      .map(cloneInvoice);

    return {
      ok: true,
      version: this.version,
      count: matches.length,
      matches
    };
  }

  calculateDiscrepancy({ invoiceId }) {
    const inv = this.findInvoice(invoiceId);
    if (!inv) {
      return {
        ok: false,
        reason: `Unknown invoice ID: ${invoiceId || "(empty)"}.`
      };
    }

    const shortageUsd = Math.max(0, inv.poAuthorizedTotalUsd - inv.goodsReceivedTotalUsd);
    const overchargeUsd = Math.max(0, inv.invoicedTotalUsd - inv.poAuthorizedTotalUsd);
    const baselineUsd = inv.goodsReceivedTotalUsd > 0 ? inv.goodsReceivedTotalUsd : inv.poAuthorizedTotalUsd;
    const variancePct = baselineUsd > 0 ? Number(((inv.discrepancyUsd / baselineUsd) * 100).toFixed(2)) : 0;

    let recommendation = "clean_match_approve";
    if (inv.status === "approved_for_payment") {
      recommendation = "already_approved";
    } else if (inv.status === "dispute_filed") {
      recommendation = "dispute_already_open";
    } else if (inv.discrepancyUsd > 0) {
      recommendation = "hold_and_file_vendor_dispute";
    }

    return {
      ok: true,
      version: this.version,
      invoiceId: inv.invoiceId,
      vendorName: inv.vendorName,
      poNumber: inv.poNumber,
      orderedQty: inv.orderedQty,
      receivedQty: inv.receivedQty,
      poAuthorizedTotalUsd: inv.poAuthorizedTotalUsd,
      goodsReceivedTotalUsd: inv.goodsReceivedTotalUsd,
      invoicedTotalUsd: inv.invoicedTotalUsd,
      shortageUsd,
      overchargeUsd,
      totalVarianceUsd: inv.discrepancyUsd,
      variancePct,
      discrepancyType: inv.discrepancyType,
      requiresEscalation: inv.discrepancyUsd > AuditPolicies.escalationThresholdUsd,
      recommendation
    };
  }

  stageAuditFilter({ status, selectedInvoiceId, note } = {}) {
    if (status !== undefined && status !== null && !VALID_STATUS_FILTERS.has(status)) {
      const reason = `Unsupported status filter: ${status}.`;
      this.setFeedback("error", reason);
      return { ok: false, reason };
    }
    let target = null;
    if (selectedInvoiceId !== undefined && selectedInvoiceId !== null && selectedInvoiceId !== "") {
      target = this.findInvoice(selectedInvoiceId);
      if (!target) {
        const reason = `Unknown invoice ID: ${selectedInvoiceId}.`;
        this.setFeedback("error", reason);
        return { ok: false, reason };
      }
    }

    if (status) {
      this.activeFilter = status;
    }
    if (target) {
      this.selectedInvoiceId = target.invoiceId;
      if (typeof note === "string" && note.trim() !== "") {
        target.auditorMemo = note.trim();
      }
    }

    this.version += 1;
    const summaryParts = [`Filter=${this.activeFilter}`, `Selected=${this.selectedInvoiceId}`];
    if (target && typeof note === "string" && note.trim() !== "") {
      summaryParts.push(`Memo updated for ${target.invoiceId}`);
    }
    this.activityLog.unshift(`[v${this.version}] Staged audit workspace (${summaryParts.join(", ")}).`);
    this.setFeedback("ok", `Workspace updated: ${summaryParts.join(" · ")}.`);
    this.render();

    return {
      ok: true,
      version: this.version,
      activeFilter: this.activeFilter,
      selectedInvoiceId: this.selectedInvoiceId,
      selectedInvoice: cloneInvoice(this.findInvoice(this.selectedInvoiceId))
    };
  }

  checkApprovePayment({ invoiceId, expectedVersion, approverNote } = {}) {
    const inv = this.findInvoice(invoiceId);
    if (!inv) {
      return {
        ok: false,
        reason: `Unknown invoice ID: ${invoiceId || "(empty)"}.`
      };
    }
    if (inv.status === "approved_for_payment") {
      return {
        ok: false,
        reason: `Invoice ${inv.invoiceId} is already approved for payment.`
      };
    }
    if (inv.status === "dispute_filed") {
      return {
        ok: false,
        reason: `Invoice ${inv.invoiceId} already has an active vendor dispute.`
      };
    }
    if (inv.discrepancyUsd > AuditPolicies.maxAutoMatchVarianceUsd) {
      return {
        ok: false,
        reason: `Cannot approve payment for ${inv.invoiceId}: 3-way match variance is ${formatUsd(inv.discrepancyUsd)}. File a vendor dispute instead.`
      };
    }
    if (!Number.isInteger(expectedVersion) || expectedVersion !== this.version) {
      return {
        ok: false,
        reason: `Ledger version mismatch: expected ${expectedVersion ?? "none"}, current version is ${this.version}. Read the ledger state before approving.`
      };
    }
    return {
      ok: true,
      invoice: cloneInvoice(inv),
      approverNote: typeof approverNote === "string" && approverNote.trim() ? approverNote.trim() : "Verified 3-way PO/Receipt/Invoice match."
    };
  }

  approveInvoicePayment({ invoiceId, expectedVersion, approverNote } = {}) {
    const check = this.checkApprovePayment({ invoiceId, expectedVersion, approverNote });
    if (!check.ok) {
      this.setFeedback("error", check.reason);
      return check;
    }

    const inv = this.findInvoice(check.invoice.invoiceId);
    inv.status = "approved_for_payment";
    inv.approvedByNote = check.approverNote;
    this.selectedInvoiceId = inv.invoiceId;
    this.version += 1;
    this.activityLog.unshift(
      `[v${this.version}] Approved payment for ${inv.invoiceId} (${inv.vendorName}, ${formatUsd(inv.invoicedTotalUsd)}): ${inv.approvedByNote}`
    );
    this.setFeedback("ok", `Approved ${inv.invoiceId} (${formatUsd(inv.invoicedTotalUsd)}) for payment release.`);
    this.render();

    return {
      ok: true,
      version: this.version,
      invoice: cloneInvoice(inv)
    };
  }

  checkFileDispute({ invoiceId, expectedVersion, disputeReason } = {}) {
    const inv = this.findInvoice(invoiceId);
    if (!inv) {
      return {
        ok: false,
        reason: `Unknown invoice ID: ${invoiceId || "(empty)"}.`
      };
    }
    if (inv.status === "dispute_filed") {
      return {
        ok: false,
        reason: `A vendor dispute is already open for ${inv.invoiceId} (${inv.disputeTicket}).`
      };
    }
    if (inv.status === "approved_for_payment") {
      return {
        ok: false,
        reason: `Invoice ${inv.invoiceId} is already approved for payment and cannot be disputed.`
      };
    }
    if (inv.discrepancyUsd <= 0) {
      return {
        ok: false,
        reason: `Cannot file a vendor dispute for ${inv.invoiceId}: 3-way match has zero discrepancy.`
      };
    }
    const cleanReason = typeof disputeReason === "string" ? disputeReason.trim() : "";
    if (!cleanReason) {
      return {
        ok: false,
        reason: "A concise dispute reason is required to file a vendor dispute."
      };
    }
    if (!Number.isInteger(expectedVersion) || expectedVersion !== this.version) {
      return {
        ok: false,
        reason: `Ledger version mismatch: expected ${expectedVersion ?? "none"}, current version is ${this.version}. Read the ledger state before filing.`
      };
    }
    return {
      ok: true,
      invoice: cloneInvoice(inv),
      disputeReason: cleanReason
    };
  }

  fileVendorDispute({ invoiceId, expectedVersion, disputeReason } = {}) {
    const check = this.checkFileDispute({ invoiceId, expectedVersion, disputeReason });
    if (!check.ok) {
      this.setFeedback("error", check.reason);
      return check;
    }

    const inv = this.findInvoice(check.invoice.invoiceId);
    const nextVersion = this.version + 1;
    const ticket = `DSP-${inv.invoiceId}-V${nextVersion}`;
    inv.status = "dispute_filed";
    inv.disputeTicket = ticket;
    inv.disputeReason = check.disputeReason;
    this.selectedInvoiceId = inv.invoiceId;
    this.version = nextVersion;
    this.activityLog.unshift(
      `[v${this.version}] Filed dispute ${ticket} against ${inv.vendorName} (${formatUsd(inv.discrepancyUsd)} variance): ${inv.disputeReason}`
    );
    this.setFeedback("ok", `Dispute ${ticket} filed for ${inv.invoiceId} (${formatUsd(inv.discrepancyUsd)} variance).`);
    this.render();

    return {
      ok: true,
      version: this.version,
      disputeTicket: ticket,
      invoice: cloneInvoice(inv)
    };
  }

  setFeedback(type, text) {
    this.feedback = { type, text };
    const el = this.el("action-feedback");
    if (el) {
      el.textContent = text;
      const cls = type === "ok" ? "feedback is-ok" : type === "error" ? "feedback is-error" : "feedback";
      el.setAttribute("class", cls);
    }
  }

  el(id) {
    if (typeof document === "undefined") {
      return null;
    }
    return document.getElementById(id);
  }

  bindDom() {
    if (this.domBound || typeof document === "undefined") {
      return;
    }
    this.domBound = true;

    const filterForm = this.el("filter-form");
    const resetBtn = this.el("filter-reset-btn");
    const statusSelect = this.el("invoice-filter-status");
    const invoiceSelect = this.el("invoice-select-id");
    const memoInput = this.el("invoice-memo");
    const approveForm = this.el("approve-form");
    const approveInvoiceInput = this.el("approve-invoice-id");
    const approveNoteInput = this.el("approve-note");
    const disputeForm = this.el("dispute-form");
    const disputeInvoiceInput = this.el("dispute-invoice-id");
    const disputeReasonInput = this.el("dispute-reason");

    if (filterForm) {
      filterForm.addEventListener("submit", (event) => {
        event?.preventDefault?.();
        const status = statusSelect?.value || "all";
        const selectedId = invoiceSelect?.value || this.selectedInvoiceId;
        const note = memoInput?.value || "";
        const res = this.stageAuditFilter({
          status,
          selectedInvoiceId: selectedId,
          note
        });
        if (res.ok && memoInput) {
          memoInput.value = "";
        }
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        this.stageAuditFilter({ status: "all", selectedInvoiceId: this.selectedInvoiceId });
      });
    }

    if (invoiceSelect) {
      invoiceSelect.addEventListener("change", () => {
        if (invoiceSelect.value) {
          this.selectedInvoiceId = invoiceSelect.value;
          this.render();
        }
      });
    }

    if (approveForm) {
      approveForm.addEventListener("submit", (event) => {
        event?.preventDefault?.();
        const invoiceId = approveInvoiceInput?.value || "";
        const approverNote = approveNoteInput?.value || "";
        const res = this.approveInvoicePayment({
          invoiceId,
          expectedVersion: this.version,
          approverNote
        });
        if (res.ok && approveForm.reset) {
          approveForm.reset();
        }
      });
    }

    if (disputeForm) {
      disputeForm.addEventListener("submit", (event) => {
        event?.preventDefault?.();
        const invoiceId = disputeInvoiceInput?.value || "";
        const disputeReason = disputeReasonInput?.value || "";
        const res = this.fileVendorDispute({
          invoiceId,
          expectedVersion: this.version,
          disputeReason
        });
        if (res.ok && disputeForm.reset) {
          disputeForm.reset();
        }
      });
    }
  }

  render() {
    if (typeof document === "undefined") {
      return;
    }
    const summary = this.computeSummary();
    const visible = this.getVisibleInvoices();
    const selected = this.findInvoice(this.selectedInvoiceId) || this.invoices[0];

    const setText = (id, value) => {
      const node = this.el(id);
      if (node) {
        node.textContent = String(value);
      }
    };

    setText("ledger-version", this.version);
    setText("kpi-pending-count", summary.pendingCount);
    setText("kpi-pending-total", `${formatUsd(summary.pendingTotalUsd)} awaiting sign-off`);
    setText("kpi-variance-total", formatUsd(summary.flaggedVarianceUsd));
    setText("kpi-flagged-count", `${summary.flaggedCount} invoices blocked`);
    setText("kpi-approved-total", formatUsd(summary.approvedTotalUsd));
    setText("kpi-approved-count", `${summary.approvedCount} invoices cleared`);
    setText("kpi-disputed-count", summary.disputedCount);
    setText("kpi-disputed-total", `${formatUsd(summary.disputedTotalUsd)} under recovery`);
    setText("visible-count-badge", `${visible.length} shown`);

    const statusSelect = this.el("invoice-filter-status");
    if (statusSelect) {
      statusSelect.value = this.activeFilter;
    }
    const invoiceSelect = this.el("invoice-select-id");
    if (invoiceSelect && selected) {
      invoiceSelect.value = selected.invoiceId;
    }

    if (selected) {
      setText("detail-invoice-id", selected.invoiceId);
      setText("detail-vendor", selected.vendorName);
      setText("detail-po-number", selected.poNumber);
      setText("detail-po-amount", formatUsd(selected.poAuthorizedTotalUsd));
      setText("detail-receipt-amount", `${formatUsd(selected.goodsReceivedTotalUsd)} (${selected.receivedQty}/${selected.orderedQty} units)`);
      setText("detail-invoiced-amount", formatUsd(selected.invoicedTotalUsd));
      setText("detail-variance", selected.discrepancyUsd > 0 ? `+${formatUsd(selected.discrepancyUsd)} (${selected.discrepancyType})` : "$0.00 (Clean Match)");
      setText("detail-notes", selected.auditorMemo);
      const resolution = selected.disputeTicket
        ? `${selected.disputeTicket}: ${selected.disputeReason}`
        : selected.approvedByNote
          ? selected.approvedByNote
          : "Pending decision";
      setText("detail-resolution", resolution);

      const badge = this.el("detail-status-badge");
      if (badge) {
        badge.textContent = selected.status;
        badge.setAttribute("class", `badge badge-${selected.status}`);
      }

      const approveInput = this.el("approve-invoice-id");
      if (approveInput && selected.discrepancyUsd === 0 && selected.status === "pending_review") {
        approveInput.value = selected.invoiceId;
      }
      const disputeInput = this.el("dispute-invoice-id");
      if (disputeInput && selected.discrepancyUsd > 0 && selected.status === "discrepancy_flagged") {
        disputeInput.value = selected.invoiceId;
      }
    }

    const tbody = this.el("invoice-table-body");
    if (tbody) {
      const rows = visible.map((inv) => {
        const tr = document.createElement("tr");
        if (selected && inv.invoiceId === selected.invoiceId) {
          tr.setAttribute("class", "is-selected");
        }
        tr.addEventListener("click", () => {
          this.selectedInvoiceId = inv.invoiceId;
          const approveInput = this.el("approve-invoice-id");
          const disputeInput = this.el("dispute-invoice-id");
          if (approveInput && inv.discrepancyUsd === 0) {
            approveInput.value = inv.invoiceId;
          }
          if (disputeInput && inv.discrepancyUsd > 0) {
            disputeInput.value = inv.invoiceId;
          }
          this.render();
        });

        const cells = [
          `${inv.invoiceId} (${inv.poNumber})`,
          inv.vendorName,
          `${formatUsd(inv.poAuthorizedTotalUsd)} / ${formatUsd(inv.goodsReceivedTotalUsd)}`,
          formatUsd(inv.invoicedTotalUsd),
          inv.discrepancyUsd > 0 ? `+${formatUsd(inv.discrepancyUsd)}` : "$0.00",
          inv.status
        ];
        cells.forEach((cellText, idx) => {
          const td = document.createElement("td");
          if (idx === 5) {
            const pill = document.createElement("span");
            pill.setAttribute("class", `badge badge-${inv.status}`);
            pill.textContent = cellText;
            td.append(pill);
          } else {
            td.textContent = cellText;
          }
          tr.append(td);
        });
        return tr;
      });
      tbody.replaceChildren(...rows);
    }

    const logList = this.el("activity-log-list");
    if (logList) {
      const items = this.activityLog.slice(0, 12).map((entry) => {
        const li = document.createElement("li");
        li.textContent = entry;
        return li;
      });
      logList.replaceChildren(...items);
    }

    const feedbackEl = this.el("action-feedback");
    if (feedbackEl) {
      feedbackEl.textContent = this.feedback.text;
      const cls = this.feedback.type === "ok" ? "feedback is-ok" : this.feedback.type === "error" ? "feedback is-error" : "feedback";
      feedbackEl.setAttribute("class", cls);
    }
  }
}

export const invoiceDesk = new InvoiceDeskApp();
invoiceDesk.bindDom();
invoiceDesk.render();
