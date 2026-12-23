# Filing the UStVA through ELSTER (ERiC): how to do it

Status: 2026-10-11, analysis and proposal. Nothing implemented.

## What has been verified

Sources are listed at the end.

- **ERiC** — the tax authority's (BayLfSt) C library for validating and sending data to ELSTER.
  - Free of charge (§ 2 Lizenzvertrag).
  - Platforms: Windows, Linux x86_64, macOS, AIX, Linux ppc64le. No arm64.
  - **Publicly downloadable, no login:** `https://download.elster.de/download/eric/eric_43/ERiC-43.4.6.0-Linux-x86_64.jar`, 472 MB (HEAD 200, checked 2026-10-11).
- **Licence (2018):**
  - you may embed ERiC in your product and distribute it together with the product as a single whole (§ 4(1));
  - you may not pass the licence on to third parties or sublicense it (§ 4(2));
  - the manufacturer pays for and provides user support and updates (§§ 6–7);
  - no version older than the "Mindestversion" may be used (§ 5(6));
  - on a breach the tax authority may block the Hersteller-ID (§ 8);
  - the user must be shown the tax authority's data protection notice (§ 5(1–2)).
- **Hersteller-ID:** “Jeder Softwarehersteller braucht mindestens eine eigene Hersteller-ID … produktbezogen”. It is needed both for real submissions and for tests. The old test ID 74931 survives only in the documentation as an example (Entwicklerhandbuch 43.3, ch. 6.5.3). To get an ID: register as a manufacturer on elster.de (BayLfSt check, a few days), then file a request under “Anträge und Formulare”.
- **Tests:** the `Testmerker` flag (for example, 700000004) — the server accepts the data and deletes it at once. The flag must not be set on real data (ch. 6.5.5).
- **Releases:** two a year — the main one in mid-November and a technical one in early May. The minimum version is raised once a year, in April; the server rejects older versions. Hence at least two updates a year.
- **Authentication:** since 2013 the UStVA can only be filed authenticated. Options:
  1. The user's own certificate from Mein ELSTER (.pfx + PIN). This is what haben does.
  2. Lexware and sevdesk file with their own certificate as a data transmitter under § 87d AO. The transmitter must then identify the client, keep records for 5 years and present the data for review. That is a SaaS model, not self-hosted.
- **Precedent — `firsttris/haben`** (AGPL, self-hosted, bookkeeping for DE, works with the real ERiC 43):
  - ERiC is not part of the image; the operator downloads it with a button from download.elster.de into a separate volume;
  - every operator has their own Hersteller-ID (env `ELSTER_HERSTELLER_ID`), without it only test submission is available;
  - the certificate is stored encrypted in the database, the PIN is not stored;
  - each ERiC call runs in a separate short-lived child process with a timeout;
  - there are "validate only", "test submission" and "submit" buttons, the last with double confirmation;
  - the attempt log is append-only; after submission the Transfer-Ticket and the PDF protocol are saved, and the record is locked;
  - there is an amended return (Kz 10);
  - without ERiC a simulation runs.

## Proposed stages

**E0 — without ERiC, useful straight away.**
- Our VAT calculation is laid out over the boxes (Kennzahlen) of the official UStVA form for the given year. Each box can be expanded into its list of transactions, with "copy" buttons next to it for manual entry in Mein ELSTER.
- The mapping to boxes has to be checked against the BMF-Schreiben “Muster des Vordrucks UStVA 2026”, not taken from memory. At present only the boxes that haben generates for the simple case are known for certain: 81, 86, 66, 83, plus 10/21/45/48.
- A gap in the data: intra-EU supplies and acquisitions (41, 89/93, 61) and § 13b for services (46/47) versus other cases (84/85) require telling goods from services. Right now we only have the RC flag and the counterparty country.

**E1 — validation and test submission.**
- ERiC is downloaded into a separate volume with a button after the terms are accepted, x86_64 only.
- Called through FFI (`koffi`) in a child process.
- ElsterXML `UStVA_<year>` generation, a "validate only" button.
- Upload of the .pfx certificate: encrypted with the existing `INTEGRATIONS_ENCRYPTION_KEY`, the PIN is not stored.
- Test submission with the Testmerker flag.

**E2 — real submission.**
- Double confirmation.
- A successful submission files the return on our side (the rows are already locked then) and saves the Transfer-Ticket and the PDF protocol.
- The attempt log is append-only.
- Amended return (Kz 10).
- Certificate expiry reminder.

**Maintenance:**
- in November — the new ERiC and `UStVA_<year>` / box changes;
- in April — check that the minimum version is not newer than ours.

This goes into the yearly re-check (item 4 of the reference data plan).

## Decisions for Symon

1. **Whose Hersteller-ID.** The ID is tied to the product, so it makes sense for Stoic Budget to get one ID in Symon's name. Risks:
   - the tax authority blocks an ID for violations, and one bad-faith self-hoster could block submission for everyone;
   - a fork is a different product.

   Proposal: as in haben, the operator sets the ID (`ELSTER_HERSTELLER_ID`). The official cloud installation, if there ever is one, uses Symon's ID.
2. **Symon registering as a manufacturer.** Needed in any case: without an ID of one's own even test submissions do not work.
3. **The user's certificate only.** We deliberately do not do the § 87d model (filing for clients with our own certificate).

## Sources

- ELSTER, developer page: https://www.elster.de/eportal/infoseite/entwickler
- Lizenzvertrag ERiC (2018): https://rechtlogisch.de/wp-content/uploads/2018/04/Lizenzvertrag-Stand-20180419.pdf
- ERiC release cycle: https://www.elster.de/elsterweb/attachments/eric/releasezyklus_eric.pdf
- ERiC Entwicklerhandbuch 43.3 (ch. 6.5.3–6.5.5): https://instantview.org/data/CyberEnterprise/ERiC/ERiC-Entwicklerhandbuch.pdf
- § 87d AO: https://www.gesetze-im-internet.de/ao_1977/__87d.html
- haben: https://github.com/firsttris/haben (PR #59, docs/umsatzsteuer.md, docs/installation.md)
- erica (DigitalService, archived 2025-07): https://github.com/digitalservicebund/erica

## E0 — done (2026-10-11, not committed)

- **Source:** BMF letter of 29.12.2025, III C 3 - S 7344/00039/007/036: form USt 1 A 2026 and instructions USt 1 E. The Finance Ministry site is closed behind a bot check, so the text was taken from the IHK Hannover mirror and is in `docs/plans/ustva-2026-10-11/bmf-2025-12-29-ustva-2026.txt`. The 2025 form (a scan with no text layer) is not supported.
- **`modules/tax/ustva/ustva-form.ts`** — pure function `buildUstva(year, rows)`.
  - Distributes rows over the boxes: 81/86/35+36 (sales), 41/21 (EU sales, goods/services), 66 (input VAT), 46/47+67 (EU services, § 13b), 89/93/95+98+61 (acquisition of goods in the EU).
  - Bases are summed in cents and entered in whole euros, the cents are dropped. Kz 83 is computed the way the form does it: 19 %/7 % of the whole-euro base plus the entered taxes minus deductions.
  - Whatever cannot be placed goes into open items:
    - 0 % — line 15, 22 or 23, the user decides;
    - reverse charge for a counterparty that is not marked as "goods" or "services".
- **`UstvaService` + `GET /tax/returns/ustva`.** Works only for DE and only for VAT payers. The rows are the same as in the VAT return, plus the 0 % rows. Each amount is converted at the rate of the transaction date. The `sondervorauszahlungDue` flag is set for December with monthly filing and Dauerfristverlängerung.
- **`payees.supply_type`** (migration `1787150000000`, needs db-approved — this is the sixth such migration):
  - chosen in the counterparty's VAT form;
  - and with buttons right in the open item.
- **UI:** `UstvaCard` on the "Tax return" tab.
  - Form line, Kz, official German caption, amount in ELSTER format (“1251” / “57,01”).
  - "Copy" button, list of transactions per box, Kz 83, open items.
  - A note on the basis of the calculation and a link to the form.
  - Texts in 35 languages.
- **Verified:**
  - unit 8;
  - e2e 4;
  - vitest 38;
  - live on dev: Kz 66 = 190, after "Services" — Kz 46/47/67, Kz 83 = −190, matches our VAT return; 390 px with no horizontal scroll.
- **Not done:**
  - Ist/Soll: the figures are computed by transaction dates;
  - Kz 39 (the Sondervorauszahlung amount is unknown, only a hint is shown);
  - Kz 10 (amended return);
  - ZM (Zusammenfassende Meldung) for lines 19/35.
