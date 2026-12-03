# Questions and assumptions
Sent through the challenge portal on 2 December 2026:

> May invoice data leave the council’s environment for AI processing? For duplicate checks, what prior invoice records would a clerk have access to, and should a suspected match block approval or simply prompt review?

## Answer received on 3 December 2026

The hiring team's reply, as relayed by the applicant, permits third-party AI extraction under three conditions. The provider must commit to both no training and no retention. Only the input needed for extraction may be sent. Invoice content may persist outside the council environment only for the duration of the processing call.

**Implementation decision.** Invoice Desk uses bundled OCR on the clerk’s device. Its PDF reader, OCR worker, model and language data are served from the site. External AI calls are unnecessary for this implementation. For real council invoices, place the application, ledger and original-file storage inside the council environment. The hosted challenge demo is intended for fictional invoices.

If external extraction is introduced, verify the commitments for the exact service and account configuration, send only the necessary page region or fields, and exclude invoice payloads from external logs and retry storage. Local, hybrid and cloud deployments are all acceptable. We chose local OCR because it reads the supported scans without sending supplier details to another processor or depending on an external service during review.

| Decision | Working assumption | Question for the council |
|---|---|---|
| Processing | OCR runs locally. Use fictional data in the demo. | Which storage and retention rules apply on shared devices? |
| History | The council confirmed the complete processed-invoice store is the reference. Retain supplier, invoice number, date, currency, amount and SHA-256 of the source. Earlier field-only records have a metadata fingerprint instead. | No ERP integration is required. |
| Exact duplicate | An identical file hash or the same supplier and invoice number rejects the later submission. A rejected record is retained in history and cannot be approved. | How should suppliers issue corrected bills that reuse a number? |
| Suspected duplicate | Show both records. A clerk confirms the duplicate or dismisses each match, then makes a separate approval decision. | Seven days, one character edit or transposition, and 85% text-token overlap are prototype thresholds to validate on council examples. |
| Completeness | Require vendor, ID, issue date, currency, items and totals. Due date is optional. | Which fields are mandatory for posting? |
| Arithmetic | Support a single currency and simple subtotal plus tax. | How should credits, discounts, rounding and withholding be handled? |
| Ambiguity | Clerk verifies all values against the original. | Which languages, layouts and date conventions are common? |
