# InvoiceGuard Agentic Desk

**InvoiceGuard Agentic Desk** is an Open Agentic Web (MVP Profile 0.3 / `nsdeploy`) B2B accounts-payable and 3-way purchase-order audit workbench built for the **Open Agentic Web Challenge**.

It embeds a client-side multi-agent runtime directly into a zero-backend static web application so an auditor can inspect vendor invoices, verify PO contract terms vs. goods receipt tallies, calculate deterministic variances, organize the queue, and approve clean payments or file vendor disputes behind domain-specific human confirmation dialogs.

## Agentic Architecture & Compliance

- **Agent Network (`invoiceguard_desk.hocon` -> `invoiceguard_desk.network.json`)**:
  - `invoice_auditor` front agent grounded strictly on live page state (`no demo_mode`, CRUSE rich UI support, explicit tool-boundary refusals).
- **Discovery & Manifest (`agent-manifest.json`, `.well-known/nsdeploy*.json`, `agent-mcp.json`)**:
  - Generated and validated with the official `build_network.mjs` pipeline under `nsdeploy-agent-mcp/v1` and `nsdeploy-link/v1`.
  - Default BYOK router pointed to hosted Otari (`https://api.otari.ai/api/v1`) with `alibaba/qwen3.8-flash`.
- **Browser Actions (`site-actions.js`)**:
  - **Read tools (`effect: "read"`)**: `get_ledger_state`, `get_audit_policies`, `search_invoices`, `calculate_discrepancy`.
  - **Write tool (`effect: "write"`)**: `stage_audit_filter` (updates queue filter, inspector selection, or working memo only when requested).
  - **Irreversible tools (`effect: "irreversible"`)**: `approve_invoice_payment`, `file_vendor_dispute` — protected by optimistic `expectedVersion` locking, strict 3-way match validation rules, and custom `AssistantMount.DIALOGS` confirmation modals.
- **Cross-Origin Bridge (`bridge/bridge-actions.js`, `bridge/action-bridge.html`)**:
  - Safely exposes public read-only audit actions (`callerOrigins: ["*"]`) so peer agentic sites can query invoice discrepancy metrics without exposing write or payment actions.

## Verification

Compiled and tested with Node 22+:

```bash
node --test "tests/*.test.mjs"
```
