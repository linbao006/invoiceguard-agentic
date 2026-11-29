import { invoiceDesk } from "../js/invoice-desk.js";

/**
 * Shared read-only bridge actions allowing peer agentified sites to query InvoiceGuard
 * audit policies, queue summaries, and 3-way match calculations via cross-origin RPC.
 */
export function registerActions(registry) {
  const sharedReads = [
    {
      name: "get_ledger_state",
      description: "Read-only snapshot of the InvoiceGuard accounts-payable queue and summary totals.",
      effect: "read",
      availability: "bridge",
      callerOrigins: ["*"],
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false
      },
      execute: () => invoiceDesk.getLedgerState()
    },
    {
      name: "get_audit_policies",
      description: "Read-only 3-way PO match tolerance policies and escalation threshold rules.",
      effect: "read",
      availability: "bridge",
      callerOrigins: ["*"],
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false
      },
      execute: () => invoiceDesk.getAuditPolicies()
    },
    {
      name: "search_invoices",
      description: "Read-only filtered search across vendor invoices in InvoiceGuard.",
      effect: "read",
      availability: "bridge",
      callerOrigins: ["*"],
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
            description: "Optional vendor name or invoice ID substring."
          },
          minVarianceUsd: {
            type: "number",
            description: "Optional minimum 3-way variance in USD."
          }
        },
        additionalProperties: false
      },
      execute: (args = {}) => invoiceDesk.searchInvoices(args)
    },
    {
      name: "calculate_discrepancy",
      description: "Read-only line-by-line 3-way match variance calculation for a specific invoice ID.",
      effect: "read",
      availability: "bridge",
      callerOrigins: ["*"],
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
    }
  ];

  for (const action of sharedReads) {
    registry.register(action);
  }
}
