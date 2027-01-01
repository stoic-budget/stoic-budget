---
title: Parsing Pipeline
description: Upload -> parse -> review -> commit
---

The parsing pipeline is designed for reliability and repeatability. Every import is tracked as a session and can
be previewed, audited, or reprocessed.

## Pipeline stages

1. **Upload**
   - Files go to the uploads directory: `UPLOADS_DIR`, otherwise `./uploads` (`/app/uploads` in Docker)
   - A SHA-256 hash is computed to catch duplicate uploads
   - Up to 10 MB per file

2. **Queue**
   - Parsing runs asynchronously in the BullMQ statement parsing queue (`parsing/queue`)
   - `STATEMENT_PARSING_CONCURRENCY` (default 2) limits how many statements are parsed at once

3. **Parser selection**
   - `ParserFactoryService` detects the bank from the document text (bank name, then BIC) and holds the parsers
     from `parser-registry.ts`: one per [supported bank](../reference/supported-banks), generic PDF, Excel, CSV, DOCX,
     OFX, QIF, CAMT.053, and MT940
   - `OcrService` (tesseract.js) extracts text from images and scans

4. **Quality gate**
   - `StatementQualityGateService` rates the parsed statement `ready`, `review`, or `blocked`

5. **Import session: preview and commit**
   - An `import_sessions` record tracks the status: `pending`, `processing`, `preview`, `completed`, `failed`,
     or `cancelled`
   - `GET /statements/:id/import-preview` shows the parsed rows and their conflicts with existing transactions
   - `POST /statements/:id/import-commit` saves them; each conflict is resolved as `skip`, `force_import`, or
     `mark_duplicate`

6. **Categorization**
   - Your categorization rules apply first, in priority order
   - Payee history fills the rest: a payee's default category moves only when two of its three most recent
     confirmed rows agree; anything left is *Uncategorized* and goes to **Review** — see
     [Categorization](../guides/categorization)

7. **Deduplication**
   - Transaction fingerprints plus fuzzy matching on date, amount, and text
   - Uncertain matches are flagged for manual review

8. **Transfer pairing**
   - After deduplication and saving the rows, account details, and final statement status, uploads and import
     commits automatically pair matching transfers between your own accounts
   - Statements held for review are eligible; statements in the trash, still processing, or failed are excluded
   - Pairing counts are recorded in the statement's parsing details when transfers are paired; a pairing failure
     is logged without failing the import

## Receipt photos

A receipt's photo, and a receipt PDF without a text layer, is read by PP-OCR
(`backend/src/common/utils/photo-reader`), not by Tesseract. Statements are not: their scans keep `OcrService`.

- **One process per photo.** The backend starts a child process, the only place that loads `onnxruntime-node`,
  and it gives its memory back when it ends. The kernel stops the child first when memory runs out, and a read
  stops after 120 seconds
- **One photo at a time** in the whole backend: PP-OCR and Tesseract reads of receipts and HEIC conversion share
  one queue
- **The answer is one of five**: the text with its places, a script or a picture format it does not know, no text,
  a reader that does not run on this system, or not read
  - Arabic, Hebrew, Hindi and Korean receipts, formats such as BMP, and photos with no text found go to Tesseract
  - A read that was killed, timed out or crashed, or a file neither reader finds text in, leaves the receipt in
    Review with the `scan_not_read` note, to be filled in by hand. Uploading the same file again reads it again:
    the unread document goes to the trash once the new read succeeds, unless someone has filled it in
- **Without the models** (`RECEIPT_OCR_MODELS_PATH`), or where `onnxruntime-node` does not load, Tesseract reads
  every receipt and the backend logs one warning. The combined image (root `Dockerfile`) always does: the library
  has no build for Alpine Linux
- **The total** is stored when the list and the words of the receipt agree on it, or when the goods add up to it, it
  is printed with cents, its currency is plain and the receipt names no larger total. Otherwise it stays empty: a
  wrong total is worse than none
- **Item lines are a draft.** `parsing/receipt-lines` rebuilds the lines from the places of the words. They are
  stored in `parsedData.draftLineItems`, also when they add up to the total; `parsedData.lineItems` is never filled
  from a photo or a scan. Splitting, exports and the MCP tools use `lineItems` only
- Receipts from e-mails and PDFs with a text layer are read from their text and fill `lineItems` as before

## Error handling

- Parsing errors are captured on the statement and its import session
- `POST /statements/:id/reprocess` reruns parsing without re-uploading
- Logs are structured JSON with request and trace IDs; parsers log volumes and outcomes, never transaction
  contents

## Related code

- `backend/src/modules/parsing`
- `backend/src/common/utils/photo-reader`
- `backend/src/modules/import`
- `backend/src/modules/classification`

Next: [Importing Statements](../guides/importing-statements)
