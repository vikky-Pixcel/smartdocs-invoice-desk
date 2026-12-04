# The Invoice That Almost Got Paid: Vishnu

## The problem, in my words

The council receives hundreds of supplier invoices a week. When a clerk types each one into the payment system, a missing digit is easy to overlook. But the mistake that stood out to me was the invoice that got paid twice. Every number on the second copy could be correct and it would still be a mistake to approve it.

I built Invoice Desk around the decision a clerk has to make when opening a file. Can I trace these figures back to the original? Do they add up? Have we already seen this bill?

## Questions I asked (and the answers), and questions I'd still ask

**Can an invoice leave the council’s environment for AI processing?** SmartDocs said yes, under three conditions. The provider must commit to no training and no retention, receive only what it needs for extraction, and keep no invoice content outside the council’s environment after the call. The choice of provider and deployment model was up to me.

**What history can I use to check for duplicates?** The clerk has access to every invoice processed through this system, including invoices still under review. I use the app’s own history of suppliers, invoice numbers, dates, amounts and file fingerprints. An external finance system is unnecessary for this exercise.

**What should happen when two invoices match?** SmartDocs drew a distinction that changed the design. An identical file hash, or the same supplier and invoice number, means the later submission is rejected. A possible re-scan or a similar invoice number needs a person to decide. The clerk sees the two records side by side and can confirm or dismiss the match. Dismissing a warning still leaves approval as a separate decision.

I’d still ask the accounts team how they handle a corrected bill when the supplier reuses an invoice number. I’d also ask to see a recurring monthly bill from one supplier. That would help me judge how often a similar amount and date should trigger a review.

## Assumptions I made

I chose to read scans on the clerk’s device. The supported documents can be processed there, so there’s no reason to send supplier details to another AI service. The hosted demo saves fictional documents in private Supabase Storage and their review history in PostgreSQL. For real invoices, I’d deploy the app and its storage inside the council’s environment.

I assumed one English-language invoice and one currency per file. The prototype handles PDFs, PNGs and JPEGs up to 10 MB, with a limit of eight PDF pages. It expects a subtotal plus tax. Discounts, credit notes and unfamiliar layouts can need manual review.

For a possible duplicate, I treated “near date” as **within seven days** when supplier, currency and amount match. That’s my starting assumption. The council confirmed the review policy and left the threshold open.

## What I built and how to run it

A clerk starts on **Upload invoice**. PDF.js reads text from a digital PDF, and Tesseract.js reads scans in the browser. The **Review code** page shows the original beside editable fields and explains any discrepancy. **Invoice history** lets the clerk reopen a file, **Audit log** records what happened to it, and **Dashboard** shows the work still awaiting review. Recording approval saves the clerk’s decision inside Invoice Desk. Payments stay outside the prototype.

To run it locally, install Python 3 and a recent Node.js version with npm. From the repository root, run:

```sh
python scripts/build.py
npx wrangler dev dist/server/index.js --r2 BUCKET --compatibility-date 2026-01-01
```

On Windows, use `py scripts/build.py` if your Python launcher is `py`. Open the local URL printed by Wrangler, go to **Upload invoice**, and select **Clean invoice**. Wrangler supplies local storage for the original file and review history. This command uses Wrangler’s local R2 emulator. The live app uses Supabase. The private clerk backend retains its `BUCKET` binding for the migration from the earlier store.

## How I checked it works

I used six fictional invoices with known values, including a clean PDF, a skewed scan, a wrapped description, a missing invoice number, a totals mismatch and a renamed copy. For the mismatch, the supplier printed **₹1,850**, while the subtotal of **₹1,500** plus **₹150** tax came to **₹1,650**. The app kept the printed figure, showed the **₹200 difference**, and blocked approval. Silently correcting the total would have hidden the problem from the clerk.

One bug surfaced when an invoice had a subtotal but no printed total. The parser could fill both fields from the same figure. I added a regression test for that case. The invoice total now stays blank until the clerk can verify it.

I also tested the server’s decision on duplicates. A renamed copy was rejected even when the first invoice was still under review. For a suspected match, the tests checked that approval stayed blocked, that a dismissal required a separate approval, and that the audit log recorded the decision. The six samples and their observed results are in [the verification log](VERIFICATION.md).

To repeat the automated checks from the repository root:

```sh
python scripts/build.py
node tests/rules.mjs
node tests/duplicate-workflow.mjs
```

## How I used AI tools

I used OpenAI Codex to generate and revise code, create fictional test invoices, run browser and server checks, and help write the documentation. During review, I found that a two-page invoice opened in the viewer while several form fields stayed empty. I used that example to guide the fix and added checks for its supplier, five line items, tax and total.

Inside the app, the AI component is Tesseract’s pretrained OCR model. It reads text from an image. Arithmetic checks and duplicate decisions follow rules in the code, and a clerk makes the final decision on a suspected match.

## What I'd do next with more time

I’d start with a small set of authorised council invoices and measure which fields clerks actually have to correct. Then I’d add a way to click a field and highlight its source on the page. On a long invoice, that would make checking a questionable tax figure much quicker. I’d also review the duplicate warnings with a clerk to see whether the seven-day window catches repeat submissions without flagging too many routine bills.

## Demo: <link to a 3–5 minute video>

The video link is pending. [Open Invoice Desk on Vercel](https://invoice-desk-khaki.vercel.app/#upload).

### Live deployment and storage

Visitors at https://invoice-desk-khaki.vercel.app can upload without an account or a permission popup. The browser keeps a random submission-session key and shows only submissions from that browser. Clearing site data removes visitor access to past receipts. Staff use the Clerk workspace link to access shared history, duplicate comparisons, and approvals.

Supabase Storage holds the originals in the private invoice-originals bucket. Postgres holds one row per invoice, the audit events, and a hashed ownership key. Only the Edge Function can access these tables and files. Staff access comes from the existing authenticated clerk backend using a server-only credential. Original files are checked against their fingerprints during the initial copy from the prior R2 store.

The Vercel frontend uses the [Supabase endpoint configuration](web/supabase-config.mjs). The [Edge Function](supabase/edge.mjs) handles upload requests, and the [database schema](supabase/schema.sql) defines the invoice tables and private bucket.
