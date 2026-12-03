# Verification log
Run on 2 December 2026 in the browser preview. Each sample followed the same file-reading function as a user-selected file. Expected values came from the synthetic source documents. These six fixtures cover defined scenarios and do not establish general extraction accuracy.

| Input | Expected from source or history | Observed in clerk review |
|---|---|---|
| 01-clean.pdf | Juniper Stationery, JS-104, 3 × 500, tax 150, total 1650 | Correct fields and arithmetic. Editing total to 1658 immediately reported 8 difference. Restoring 1650 and checking the visual confirmation allowed approval. |
| 02-scan.png | Slightly rotated and blurred image, Riverbend Signs, RS-209, 2 × 800, tax 160 | Browser OCR extracted the supplier, number, both dates, currency, Street signs row and total 1760. No manual repair required. |
| 03-wrapped.pdf | Two lines of description for the 700 service, plus a separate 240 valve | Joined the wrapped description, preserved both line items and read the total of 1034. |
| 04-missing.pdf | Invoice number absent, total 528 | Left the number blank and requested the field. Missing source information needs supplier follow-up. |
| 05-mismatch.pdf | Printed total 1850, subtotal plus tax 1650 | Preserved the printed amount, reported a 200 difference and held approval. The inconsistency is in the source document. |
| 06-resubmitted.pdf | Same vendor and number as the approved first case, different filename | Identified the prior JS-104 record with date and amount. Arithmetic passed while the duplicate still paused approval. |

The checked samples did not expose an incorrect extracted field. Two samples contain deliberate source problems. Further checks below demonstrate an extraction limitation and validation edge cases.

## Rule regression tests
Run node tests/rules.mjs. The unsupported Bill ID label leaves the invoice number empty. The ambiguous date, malformed amount, line mismatch and normalized duplicate tests exercise the review rules without editing the source invoices. File-picker opening, mobile browsers, production deployment and a shared council ledger were outside this browser test session.

## Council duplicate-policy acceptance checks, 3 December 2026
After building with python scripts/build.py, run node tests/duplicate-workflow.mjs. The test invokes the packaged Worker HTTP handler with isolated in-memory object storage. It checks a byte-identical copy and a different file carrying the same supplier and invoice number against an earlier, unapproved invoice. Both became Rejected. An approval request for a similar invoice number was blocked. Dismissing each candidate returned the invoice to ordinary review; a separate request recorded approval. Confirming another candidate rejected it. Both decisions appeared in the audit log. These checks used test records and made no changes to the live ledger.
