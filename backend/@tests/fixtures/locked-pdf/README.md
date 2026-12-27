# Locked PDF statements

One invented statement ("ACME Bank", Member One, two rows: ACME Store - Wireless Buds 12.50 out,
Salary Member One 100.00 in), drawn with pdf-lib in Helvetica, then locked with qpdf 12:

| File | How it is locked | Opens without a password |
|---|---|---|
| `statement-locked.pdf` | AES-256, user password `open-sesame` | no |
| `statement-locked-rc4.pdf` | 128-bit RC4 (older banks), user password `open-sesame` | no |
| `statement-owner-locked.pdf` | AES-256, owner password only, copying and editing off | yes |

```sh
qpdf --encrypt --user-password=open-sesame --owner-password=owner-secret --bits=256 -- plain.pdf statement-locked.pdf
qpdf --allow-weak-crypto --encrypt --user-password=open-sesame --owner-password=owner-secret --bits=128 --use-aes=n -- plain.pdf statement-locked-rc4.pdf
qpdf --encrypt --user-password= --owner-password=owner-secret --bits=256 --modify=none --extract=n -- plain.pdf statement-owner-locked.pdf
```

qpdf is not in the backend image, so the locked files are kept here rather than made in the test.

`statement-truncated.pdf` is not locked: the same statement packed by qpdf, then cut off after 900 of its
1390 bytes, so pdfplumber stops with "Unexpected EOF" while opening it (exit 11, a damaged file, not the
locked file's 10). The damaged-PDF e2e reads it.

```sh
qpdf --object-streams=generate --compress-streams=y plain.pdf packed.pdf
head -c 900 packed.pdf > statement-truncated.pdf
```

The rest are made from the same statement, recovered from the owner-locked file, by the short script
`break-pdf.py` printed at the end (it changes only the numbers and names shown):

| File | What is wrong | Read as |
|---|---|---|
| `statement-xref-table-shifted.pdf` | `startxref` 7 bytes off (plain cross-reference table) | whole: pdfminer rebuilds the table itself |
| `statement-xref-stream-shifted.pdf` | `startxref` 7 bytes off (packed, cross-reference stream) | whole: pdfminer stops, PDFium opens it and writes a copy that is read |
| `statement-no-startxref.pdf` | no `startxref` line at all (packed) | whole, through PDFium's copy |
| `statement-locked-xref-shifted.pdf` | locked like `statement-locked.pdf`, packed, `startxref` 7 bytes off | locked (exit 10): PDFium asks for the password |
| `statement-unknown-security.pdf` | locked, then `/Filter /Standard` renamed `/Filter /Adobe.PS`, a handler nobody has | a server failure (exit 1), never damaged |
| `statement-unknown-crypt.pdf` | locked, then `/CFM /AESV3` renamed `/CFM /AESV9`, a crypt method nobody has | a server failure (exit 1), never damaged or locked |
| `statement-owner-locked-xref-shifted.pdf` | owner-locked like `statement-owner-locked.pdf`, packed, `startxref` 7 bytes off | whole but unreadable here (exit 12): pdfminer and PDFium give up, a PDF viewer opens it |
| `statement-linearized-cut.pdf` | three copies of the page, linearized ("Fast Web View"), cut at 70 % | damaged (exit 11): PDF objects after its last `%%EOF` (the first page's) |
| `statement-linearized-packed-cut.pdf` | the same, linearized and packed, cut at 70 % | damaged (exit 11): it ends before its main cross-reference table (`/T`); before, PDFium read page 1 of 3 from it |
| `statement-linearized-first-page.pdf` | the linearized file cut just after its first page's `%%EOF` | damaged (exit 11): it ends like a whole file, but before its main cross-reference table (`/T`) |
| `statement-linearized-stale-length.pdf` | the linearized file whole, its `/L` 500 bytes too large (as a tool that saves a file again may leave it) | whole: read in full |
| `statement-linearized-packed-no-startxref.pdf` | the linearized, packed file whole, with no `startxref` line (so 14 bytes short of its `/L`) | whole, through PDFium's copy |
| `statement-update-cut.pdf` | the one-page statement with the three pages added as an update (an incremental save), cut at 50 % | damaged (exit 11): PDF objects after its last `%%EOF` (the first part's) |
| `statement-update-no-final-eof.pdf` | the same update, whole but for its last line (`%%EOF`) | whole: all four pages read; it ends with the update's `startxref <offset>`, and the offset leads to its table |
| `statement-hole-in-middle.pdf` | the three pages packed, 100 bytes missing in the middle | damaged (exit 11): its cross-reference table no longer leads to its objects |
| `statement-crlf-endings.pdf` | the same, every LF turned into CRLF | damaged (exit 11), for the same reason |
| `statement-stale-linearized-dict.pdf` | the one-page statement linearized, then saved again with PyMuPDF, which keeps the old dictionary | whole: read in full |
| `statement-html-after-eof.pdf` | `statement-owner-locked.pdf` with a 2 KiB HTML download page after its `%%EOF` | whole: read in full |

```sh
qpdf --decrypt statement-owner-locked.pdf plain.pdf
qpdf --object-streams=generate --compress-streams=y plain.pdf packed.pdf
qpdf --object-streams=generate --compress-streams=y --encrypt --user-password=open-sesame --owner-password=owner-secret --bits=256 -- plain.pdf locked-packed.pdf
qpdf --object-streams=disable --encrypt --user-password=open-sesame --owner-password=owner-secret --bits=256 -- plain.pdf locked-plain.pdf
python3 break-pdf.py plain.pdf shift7 statement-xref-table-shifted.pdf
python3 break-pdf.py packed.pdf shift7 statement-xref-stream-shifted.pdf
python3 break-pdf.py packed.pdf nostartxref statement-no-startxref.pdf
python3 break-pdf.py locked-packed.pdf shift7 statement-locked-xref-shifted.pdf
python3 break-pdf.py locked-plain.pdf adobeps statement-unknown-security.pdf
python3 break-pdf.py locked-plain.pdf aesv9 statement-unknown-crypt.pdf
qpdf --object-streams=generate --compress-streams=y --encrypt --user-password= --owner-password=owner-secret --bits=256 --modify=none --extract=n -- plain.pdf owner-packed.pdf
python3 break-pdf.py owner-packed.pdf shift7 statement-owner-locked-xref-shifted.pdf
qpdf --empty --pages plain.pdf plain.pdf plain.pdf -- three.pdf
qpdf --linearize three.pdf lin.pdf && head -c $(( $(stat -c%s lin.pdf) * 70 / 100 )) lin.pdf > statement-linearized-cut.pdf
qpdf --linearize --object-streams=generate three.pdf linos.pdf && head -c $(( $(stat -c%s linos.pdf) * 70 / 100 )) linos.pdf > statement-linearized-packed-cut.pdf
head -c $(( $(grep -abo '%%EOF' lin.pdf | head -1 | cut -d: -f1) + 6 )) lin.pdf > statement-linearized-first-page.pdf
sed 's|/L 3450 |/L 3950 |' lin.pdf > statement-linearized-stale-length.pdf   # use lin.pdf's own /L; keep the digit count
python3 break-pdf.py linos.pdf nostartxref statement-linearized-packed-no-startxref.pdf
python3 -c "import pypdfium2 as p, pypdfium2.raw as r; d = p.PdfDocument('plain.pdf'); d.import_pages(p.PdfDocument('three.pdf')); d.save(open('update.pdf', 'wb'), flags=r.FPDF_INCREMENTAL)"
head -c $(( $(stat -c%s update.pdf) / 2 )) update.pdf > statement-update-cut.pdf
head -c $(grep -abo '%%EOF' update.pdf | tail -1 | cut -d: -f1) update.pdf > statement-update-no-final-eof.pdf
qpdf --object-streams=generate --compress-streams=y three.pdf packed3.pdf
{ head -c 700 packed3.pdf; tail -c +801 packed3.pdf; } > statement-hole-in-middle.pdf
sed 's/$/\r/' packed3.pdf > statement-crlf-endings.pdf
qpdf --linearize plain.pdf lin1.pdf
python3 -c "import pymupdf; pymupdf.open('lin1.pdf').save('statement-stale-linearized-dict.pdf')"
{ cat statement-owner-locked.pdf; head -c 2048 download-page.html; } > statement-html-after-eof.pdf   # any HTML page
```

```python
# break-pdf.py <in> shift7|nostartxref|adobeps|aesv9 <out>
import re, sys
src, mode, out = sys.argv[1:4]
b = open(src, 'rb').read()
m = list(re.finditer(rb'startxref\s+(\d+)\s*', b))[-1]
if mode == 'shift7':
    b = b[:m.start(1)] + str(int(m.group(1)) + 7).encode() + b[m.end(1):]
elif mode == 'nostartxref':
    b = b[:m.start()] + b[m.end():]
elif mode == 'adobeps':  # the same length, so every offset stays right
    b = b.replace(b'/Filter /Standard', b'/Filter /Adobe.PS')
elif mode == 'aesv9':
    b = b.replace(b'/CFM /AESV3', b'/CFM /AESV9')
open(out, 'wb').write(b)
```
