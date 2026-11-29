import { invoiceDesk } from "./js/invoice-desk.js";

/**
 * Register browser-side agent tools for InvoiceGuard Agentic Desk.
 */
export function registerActions(registry) {
  const actions = [
    {
      name: "get_ledger_state",
      description: "Read the live accounts-payable queue, KPI summary totals, active filter, selected invoice, activity log, and current ledger version. Never invent invoice IDs or totals.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false
      },
      execute: () => invoiceDesk.getLedgerState()
    },
    {
      name: "get_audit_policies",
      description: "Read the organization's 3-way match tolerance rules, senior escalation threshold, and vendor dispute SLA terms.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false
      },
      execute: () => invoiceDesk.getAuditPolicies()
    },
    {
      name: "search_invoices",
      description: "Search or filter vendor invoices by audit status, vendor name fragment, or minimum variance USD without altering workspace UI state.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {
          status: {
            type: "string",
            enum: [
              "all",
              "pending_review",
              "discrepancy_flagged",
              "approved_for_payment",
              "dispute_filed"
            ],
            description: "Optional audit status filter."
          },
          vendorQuery: {
            type: "string",
            description: "Optional case-insensitive vendor name or invoice ID substring."
          },
          minVarianceUsd: {
            type: "number",
            description: "Optional minimum 3-way match variance in USD (default 0)."
          }
        },
        additionalProperties: false
      },
      execute: (args = {}) => invoiceDesk.searchInvoices(args)
    },
    {
      name: "calculate_discrepancy",
      description: "Compute deterministic line-by-line 3-way match math (PO authorized total vs goods receipt accepted total vs invoiced total) and return variance breakdown and recommendation.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {
          invoiceId: {
            type: "string",
            description: "Exact invoice ID such as INV-2026-402."
          }
        },
        required: ["invoiceId"],
        additionalProperties: false
      },
      execute: (args) => invoiceDesk.calculateDiscrepancy(args)
    },
    {
      name: "stage_audit_filter",
      description: "Update the UI status filter, highlight an invoice in the inspector, or save an auditor working note — call only when the visitor asks to filter, select an invoice, or record a working note.",
      effect: "write",
      inputSchema: {
        type: "object",
        properties: {
          status: {
            type: "string",
            enum: [
              "all",
              "pending_review",
              "discrepancy_flagged",
              "approved_for_payment",
              "dispute_filed"
            ],
            description: "Queue status filter to display in the UI."
          },
          selectedInvoiceId: {
            type: "string",
            description: "Optional invoice ID to open in the inspector panel."
          },
          note: {
            type: "string",
            description: "Optional working audit note attached to selectedInvoiceId."
          }
        },
        additionalProperties: false
      },
      execute: (args = {}) => invoiceDesk.stageAuditFilter(args)
    },
    {
      name: "approve_invoice_payment",
      description: "Approve a zero-variance pending invoice for payment release — call only when the visitor explicitly asks to approve payment. Call get_ledger_state again in the same turn to obtain the current expectedVersion before calling this action.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        properties: {
          invoiceId: {
            type: "string",
            description: "Exact invoice ID with $0.00 3-way match variance."
          },
          expectedVersion: {
            type: "integer",
            description: "Current ledger version from get_ledger_state."
          },
          approverNote: {
            type: "string",
            description: "Optional AP approval note."
          }
        },
        required: ["invoiceId", "expectedVersion"],
        additionalProperties: false
      },
      execute: (args) => invoiceDesk.approveInvoicePayment(args)
    },
    {
      name: "file_vendor_dispute",
      description: "File an immutable formal dispute ticket against a vendor invoice with non-zero 3-way match variance — call only when the visitor explicitly asks to file or open a dispute. Call get_ledger_state again in the same turn to obtain the current expectedVersion before calling this action.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        properties: {
          invoiceId: {
            type: "string",
            description: "Exact invoice ID exhibiting a non-zero discrepancy."
          },
          expectedVersion: {
            type: "integer",
            description: "Current ledger version from get_ledger_state."
          },
          disputeReason: {
            type: "string",
            description: "Concise reason citing the PO/receipt discrepancy amount and cause."
          }
        },
        required: ["invoiceId", "expectedVersion", "disputeReason"],
        additionalProperties: false
      },
      execute: (args) => invoiceDesk.fileVendorDispute(args)
    }
  ];

  for (const action of actions) {
    registry.register(action);
  }
}
