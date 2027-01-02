# Brand recognition and merchant icons: what exists in open source and what we should do

Date: 2026-10-03. Status: research + plan, nothing implemented.
Trigger: the "Top spenders" list shows `other`, `1 / 4`, `WeWork Kurfürstendamm`, `Nobelhart & Schmutzig` — names exactly as they are on the receipt/statement, with no canonical name and no icon.

## 1. Main conclusion

**There is no ready-made "statement line → brand + logo" engine in open source that can be installed as a dependency.** Everything sold as "transaction enrichment" (logo.dev, Brandfetch, Context.dev, Ntropy) is a closed API: we would be sending them the merchant list of every self-hosted user. For Stoic Budget that is unacceptable by default.

**But there is ready-made, industrial-quality data from which such an engine can be assembled in a few days:**

| Source | What it gives | Volume | License |
|---|---|---|---|
| **name-suggestion-index** (osmlab/NSI) | canonical brand and operator names, aliases (`matchNames`), names in different languages, `brand:wikidata`, a set of countries (`locationSet`), OSM tags (= category hint) | 19 119 brands + 24 157 operators, 80 364 spelling variants | BSD-3-Clause |
| **NSI `wikidata.json`** (in the same package) | the brand's official website and logo URL from Wikimedia Commons | 23 677 websites, 19 838 logos across 27 582 QIDs | BSD-3-Clause (data — from Wikidata, CC0) |
| **openenrichment** (steveharrison) | regexes "transaction text → merchant" + MCC + examples of real descriptors | ~550 merchants (AU-centric) | data CC0, code MIT |
| **simple-icons** | SVG paths of online brands (Netflix, Spotify, PayPal…) that are not in NSI | ~3 300 brands | CC0-1.0 (the logos themselves are their owners' trademarks) |
| **Nominatim** (we already self-host it) | POI by receipt coordinates → `brand`, `brand:wikidata`, `website` from OSM | all of OSM | ODbL (attribution) |

Our resolver = **a descriptor cleaner (our own) + an index over NSI + the already existing icon proxy**. None of this requires paid external APIs or sends a single transaction line outside (apart from the domain when requesting a favicon — see §7).

## 2. What Stoic Budget already has (we build on this)

- `backend/src/modules/vendor-icons/` — icon proxy: domain → favicon from DuckDuckGo, cache in Redis (7 days hit / 1 day miss), domain validation against SSRF, an honest 404 → the frontend falls back to initials. **Domain → icon is already solved, what is missing is "merchant → domain".**
- `frontend/app/vendor-icons/index.ts` — 36 pasted-in simple-icons paths (the whole package is 16 MB, it was deliberately not installed).
- `frontend/app/components/VendorIcon.tsx` — the ladder "pasted-in icon → proxy by domain → initials". A ready UI contract.
- `transactions.vendor_normalized` — **the only thing that currently resembles brand recognition**: it is filled by the LLM in `ai-category-classifier.helper.ts` (prompt "ТОО Магнум Кэш энд Кэрри → Magnum", a Kazakh retailer's legal name → its brand). Non-deterministic, works only when AI is enabled, gives no domain, no QID, no icon. Reports already depend on it: `spend-flow.service.ts:53`, `goal-flow.service.ts:499`, the subscription detector.
- `subscriptions.vendor_domain` — filled only by hand, so most subscriptions have no icon.
- `backend/src/modules/geocoding/geocoding.service.ts` — self-hosted Nominatim (optional, `GEOCODER_URL`), so far only `/search` (address → point).
- `receipts.metadata.captureLocation` (lat/lng from EXIF or the device) and `parsedData.merchantAddress` — for receipts we often have coordinates.
- `transaction-categorizer.ts` — local embeddings (`@huggingface/transformers`, MiniLM) already in prod: there is something to cover a fuzzy layer with, if needed.
- `categorization-rule` + `category-learning` — a ready precedent of "a user's correction turns into a rule".

## 3. What I checked by hand (not from descriptions)

The NSI data was downloaded and run locally (`dist/json/nsi.min.json` 12.2 MB, `dist/wikidata/wikidata.min.json` 9.9 MB, the whole npm package — 98 MB unpacked).

**Fact 1. NSI has its own `Matcher`, but it is not for our strings.** It requires (a) a clean name and (b) a known pair of OSM tags:

```
match('office','coworking','WeWork')                 -> wework-cfb41b   ✅
match('office','coworking','WeWork Kurfürstendamm')  -> null            ❌
match('shop','supermarket','LIDL SAGT DANKE 12345')  -> null            ❌
match('amenity','cafe','Starbucks Coffee')           -> starbucks (alternate) ✅
```

So `Matcher` is suitable as a final check, but candidate generation will have to be written by us.

**Fact 2. A naive substring search over NSI gives confident false positives.** A run over our own names from the screenshot:

| Input | Naive match | Verdict |
|---|---|---|
| `WeWork Kurfürstendamm` | WeWork (wework.com, logo present) | ✅ |
| `The Barn Coffee Roasters` | The Barn (thebarn.de) | ✅ |
| `LIDL SAGT DANKE 12345` | Lidl (lidl.de) | ✅ |
| `MCDONALDS 1234` | McDonald's | ✅ |
| `Deutsche Telekom AG` | Deutsche Telekom | ✅ |
| `Nobelhart & Schmutzig` | **HART** (a bus route) | ❌ |
| `Five Elephant` | **Le Five** (a gym in France) | ❌ |
| `SpaceShip` | **Spaces** (coworking) | ❌ |
| `PAYPAL *SPOTIFY` | **Spot** (a little shop) | ❌ |
| `Café Einstein Stammhaus` | **Haus!** (a café in Indonesia) | ❌ |
| `AMZN Mktp DE*1A2B3`, `SBUX 0421`, `Netflix.com`, `Uber BV` | no match | ❌ (needs a cleaning layer and online brands) |

Conclusion for the architecture: **matching only on token boundaries, a mandatory country filter (`locationSet`), priority of `brands/*` over `operators/*`, a confidence threshold — and "I don't know" as a normal answer.** A wrong brand is worse than a missing one: it will travel into reports, subscriptions and categories.

**Fact 3. Berlin's independent food scene does not live in NSI.** `Nobelhart & Schmutzig`, `Five Elephant`, `Café Einstein` are POIs in OSM, not chains. Only the geo path covers them (receipt coordinates → Nominatim/Overpass), and it is precisely for receipts that we have coordinates.

**Fact 4. The size suits us.** A compressed index (brands + operators, all name variants, QID, website, logo URL) is **43 276 records, 10,6 MB JSON / 1,9 MB gzip**. That is not a 98 MB dependency, but a Postgres table of ~80 thousand name rows.

## 4. Candidates I considered and rejected

- **logo.dev / Brandfetch / Context.dev / Hunter Logo API** — technically the best (descriptor → brand + logo + category in one call, free tiers up to 500k/month), but that means sending the user's merchants to a third party, and logo.dev also has mandatory attribution in the UI. Suitable only as **opt-in** for a cloud installation, not as the base.
- **openenrichment** — exactly our task and the right schema (`transaction_text_regexp`, `mcc`, `icon_url`, `transaction_text_examples`), but 3 stars and ~550 merchants, of which 404 are Australian. **We take it not as a dependency but as a donor:** the CC0 regexes into the seed and, above all, their `transaction_text_examples` — a ready set for testing the cleaner.
- **SVGL** — a nice SVG gallery, but it is a UI resource with no name-matching API; it adds no value on top of simple-icons.
- **banks-db** — BIN → bank and brand colours, CC-BY-4.0, but not updated since 2023 and solves a different task (card issuer, not merchant). Can be remembered later for wallets.
- **Wikidata SPARQL live** — the same content that is already in the NSI dump, but with a network call for every row. The dump is better.
- **tranx / transaction-enrichment-engine** (ML repositories with LoRA Qwen and embeddings) — research harnesses, not libraries. Useful as a reference point if we grow into an ML layer; we already have MiniLM for that.
- **MCC datasets (ISO 18245)** — will be useful for the category when the bank feed returns MCC (SimpleFIN/OFX often do not). A separate small task, not part of this plan.

## 5. Resolver architecture

One service, `brand-resolution`, called on transaction/receipt import and from the backfill. The layers go in order of decreasing precision, each returns `{brandId, confidence, source}`; the first confident answer wins.

- **L0. User correction.** `merchant_aliases` per workspace: normalized descriptor → brand (or an explicit "this is not a brand"). Always wins, confidence = 1.
- **L1. Descriptor cleaner** (our own code, no dependencies). Strips: processor prefixes (`PAYPAL *`, `SQ *`, `SUMUP *`, `IZ *`, `TST*`), terminal and store number tails, dates and amounts, city/country, legal forms (`GmbH`, `AG`, `BV`, `Ltd`, `Inc`, `ТОО`, `ООО` (Kazakh/Russian LLC), `S.L.`), card junk (`KARTENZAHLUNG`, `SAGT DANKE`, `//`, `NR.`). Along the way it extracts a **domain**, if one is right there in the string (`help.uber.com`, `netflix.com`) — that goes straight to L4.
- **L2. Exact match against the NSI index.** NSI's `simplify()` (removes diacritics, punctuation, `&`→`and`) over all name variants; then a prefix match **on a token boundary** (`wework kurfurstendamm` → `wework`), a filter by the workspace/receipt country via `locationSet`, priority of `brands/*` over `operators/*`, minimum length of 4 characters, no matching on generic words from `properties.exclude`. A final re-check through the native `nsi.Matcher` with the tags of the found candidate.
- **L3. Geo path for receipts.** There is a `captureLocation` or `merchantAddress` → Nominatim `/reverse?extratags=1&namedetails=1&layer=poi` → `brand` / `brand:wikidata` / `website` of the POI. This is the only way to identify `Nobelhart & Schmutzig`. Requires `GEOCODER_URL`; without it the layer is silently off.
- **L4. Domain.** A domain from L1 or from NSI's `officialWebsites` → a brand record without an NSI ID (source `domain`).
- **L5. Fuzzy, optional.** `pg_trgm` over the names table (threshold ~0.45) and only as a **hint in review**, never auto-applied. MiniLM embeddings — later, if trgm is not enough.
- **L6. LLM — last, and only where AI enrichment already runs.** The current `vendorNormalized` stays, but becomes a fallback rather than the primary source.

The icon is resolved by a separate ladder already familiar to the frontend: pasted-in simple-icon by slug → logo from Wikimedia Commons from NSI (through our own proxy, with a cache) → domain favicon → initials.

### Data schema

```
brands                 -- reference data, NOT tenant data (like exchange_rates)
  id, source('nsi'|'simple-icons'|'osm'|'domain'|'manual')
  nsi_item_id, wikidata_qid, name, domain, logo_url,
  osm_tags jsonb, countries text[], icon_slug
brand_names            -- 80k rows, pg_trgm index on simplified
  brand_id, name, simplified, kind('primary'|'alternate'|'localized')
merchant_aliases       -- tenant data: corrections and auto decisions
  workspace_id, descriptor_simplified, brand_id NULL, decision('matched'|'rejected'),
  source('user'|'auto'), confidence, created_by
transactions.brand_id, receipts.brand_id, subscriptions.brand_id   -- nullable FK
```

The reference data is filled by the script `scripts/build-brand-index.ts`: it downloads two JSON files from NSI at a fixed version, compresses them into our format, writes to the DB. It is run by a migration on the first deploy and by hand when NSI is updated. The compressed artifact (1,9 MB) goes into the Docker image; we do not install the 98 MB npm dependency.

## 6. Phases (each one verifiable)

**Phase 0. Golden set — before any code.**
Export 300–500 real `counterparty_name` / `parsedData.vendor` values from the dev database (anonymize the amounts), label the expected brand by hand, add `transaction_text_examples` from openenrichment. File `backend/@tests/golden/brands/cases.json`.
→ Check: the test runs under `GOLDEN_ENABLED=1`, prints precision/recall/"don't know". Before the resolver, baseline = 0 %.

**Phase 1. Reference data and index.**
`scripts/build-brand-index.ts`, tables `brands` / `brand_names`, a migration (**needs the `db-approved` label**), seed.
→ Check: the DB has ≥ 40 000 brands and ≥ 78 000 names; a `SELECT` on `simplified = 'wework'` returns wework.com in < 5 ms.

**Phase 2. Cleaner + L2 + L0.**
`merchant-descriptor.util.ts` (pure, no I/O, unit tests for every rule), `brand-resolution.service.ts`, table `merchant_aliases`.
→ Check on the golden set: **precision ≥ 98 %** among auto-applied, recall ≥ 60 %, zero matches from the false-positive list in §3 (these are separate regression cases).

**Phase 3. Icons and UI.**
`brand_id` on transactions/receipts/subscriptions; `VendorIcon` gets `brandId`; the icon proxy learns to serve the logo from Commons; in "Top spenders", the statements table and subscriptions — canonical name + icon; in the merchant row — "change brand" (this writes an L0 alias).
→ Check: a live run on a stand, a screenshot of the same "Top spenders" screen with icons; `npm --prefix frontend run lint:fix` (Biome **and** ESLint) and type-check green.

**Phase 4. Geo path for receipts.**
`geocoding.service` gets `reverse()`; the resolver uses it for receipts with coordinates.
→ Check: on receipts with GPS from the demo data, independent cafés are identified; without `GEOCODER_URL` everything works as before (a test for the disabled layer).

**Phase 5. Backfill and learning.**
A background task "re-resolve the workspace", a "Merchants" screen with merge/rename, a user's correction becomes an alias and overrides the auto decision for future imports.
→ Check: the backfill on the demo workspace is idempotent (a second run changes no rows), a correction survives a repeat import of the same file.

**Not in the plan:** MCC categorization, bank logos by BIN, replacing the existing LLM categorization, paid APIs.

## 7. Risks and decisions that need to be made

1. **Favicon privacy.** Right now the proxy goes to DuckDuckGo only for subscriptions (a handful of domains). If we enable icons on all transactions, DuckDuckGo will over time learn the user's merchant list (without amounts, but it is still a spending profile). I propose an instance setting: `offline` (only simple-icons + Commons) / `favicons` (as now) — by default, ask on first enabling. **Your decision is needed on what to set as the default.**
2. **Trademarks.** Showing a logo next to a merchant's name is nominative use, which is fine. What we do not do: we do not serve our logo directory as a public API and do not cache images longer than needed for display.
3. **Attribution.** OSM/Nominatim — ODbL, a "© OpenStreetMap contributors" line is needed wherever a geo result is shown (the receipt map already has it). NSI — BSD-3, a license line is needed in `docs/`/NOTICE.
4. **A wrong brand costs more than a missing one.** So the threshold is high, fuzzy is only a hint, and an "Uncategorized"-like state "brand not identified" remains legitimate. In the review inbox (phase 1 of the previous cycle) it is a natural place for confirmations.
5. **NSI updates.** Releases come every few weeks. We update by an explicit script run + a golden set run, not automatically: a change of `itemID` can re-label brands.

## 8. Open questions

- The default for §7.1 (offline / favicons)?
- Should the canonical name **replace** the displayed one (`WeWork Kurfürstendamm` → `WeWork`), or should the brand be shown as an icon and tooltip while the string stays original? This determines whether the familiar groupings in reports break.
- Do we make the reference data shared by all workspaces of the instance (cheaper and more accurate that way) — confirm that this does not conflict with the tenant isolation rule: the brands themselves are anonymous, only `merchant_aliases` remain tenant data.

## Sources

- [osmlab/name-suggestion-index](https://github.com/osmlab/name-suggestion-index), [npm](https://www.npmjs.com/package/name-suggestion-index), [nsi.guide](https://nsi.guide)
- [steveharrison/openenrichment](https://github.com/steveharrison/openenrichment)
- [simple-icons](https://simpleicons.org)
- [Nominatim Reverse API](https://nominatim.org/release-docs/latest/api/Reverse/)
- [Logo.dev Transaction Enrichment](https://www.logo.dev/products/merchant-transaction-api), [Context.dev](https://www.context.dev/data/transaction-identification-api), [Brandfetch](https://brandfetch.com/developers/clearbit) — commercial reference points
- [An Overview of Building a Merchant Name Cleaning Engine](https://towardsdatascience.com/an-overview-of-building-a-merchant-name-cleaning-engine-with-sequencematcher-and-spacy-9d8138b9aace/), [aeoxyz-jpg/tranx](https://github.com/aeoxyz-jpg/tranx-transaction-standardization) — approaches
