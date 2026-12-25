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

`statement-xref-table-shifted.pdf` is the same statement, recovered with `qpdf --decrypt` from the owner-locked
file, with the number after `startxref` raised by 7, so its cross-reference table is not where the file says.
pdfminer rebuilds the table itself and reads it whole; the damaged-PDF e2e puts a fault into that rebuild.
