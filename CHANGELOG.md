# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## 1.0.0 (2026-12-12)


### Features

* a new yen e-invoice writes whole-yen amounts (EN 16931 allows up to two decimals) ([cf6c661](https://github.com/stoic-budget/stoic-budget/commit/cf6c66156eb45de5227a67d8dfecb062f853a454))
* a new yen invoice refuses half a yen; one credit note refuses invoices priced under different rounding ([d0d6bff](https://github.com/stoic-budget/stoic-budget/commit/d0d6bff9eb2d75b607a1da85d672e2f121743a2e))
* **contracts:** a response that can lack a rate carries the gaps with their first day ([e19107d](https://github.com/stoic-budget/stoic-budget/commit/e19107d1a4984c45a5f229413479c58dd4bf3a4e))
* **dashboard:** running totals with a hover hint on the tile lines ([04db003](https://github.com/stoic-budget/stoic-budget/commit/04db00312bcde2b3826b1f9e46981a6e90ed6b3b))
* **dashboard:** running totals with a hover tooltip on the tile lines ([b232935](https://github.com/stoic-budget/stoic-budget/commit/b23293584336f04b66a80973245bd4dfd66ca23b))
* **images:** fill photo search with the name already typed ([6b925d9](https://github.com/stoic-budget/stoic-budget/commit/6b925d9d7401b0cbddcafd612fb7887325c4dd64))
* **images:** fill photo search with the name already typed ([a28f305](https://github.com/stoic-budget/stoic-budget/commit/a28f30538867462122414b6ffb9e1467ea81e8c5))
* keep balance snapshots and data entries to the fils (plan D3) ([04632ac](https://github.com/stoic-budget/stoic-budget/commit/04632acb2377f69f666109f61204a4c3a66362f0))
* **money:** words for the unknown-total tails, in all 35 locales ([b9277cb](https://github.com/stoic-budget/stoic-budget/commit/b9277cb42be156512906c6f6754248f68b812917))
* pick the workspace time zone in Settings, refuse offsets and abbreviations, clear it with null ([0cf6e15](https://github.com/stoic-budget/stoic-budget/commit/0cf6e15d82b54500bba282fdec5dcdd4bf4fff42))
* record the currency of a foreign amount (plan D4) ([0eae333](https://github.com/stoic-budget/stoic-budget/commit/0eae333ce4497fbc2c0c1814560408bdff38c93e))
* store exchange rates to twelve decimals (plan D2) ([c0cbb16](https://github.com/stoic-budget/stoic-budget/commit/c0cbb1636b3ae8abc90114adffb970c1731cb2fb))
* store tax rates to four decimals (plan D1) ([aaba63b](https://github.com/stoic-budget/stoic-budget/commit/aaba63b8bc9acc0e9a0acab6d85656e2f44c891f))
* the Receipts tile of the Top tables shows the part of the total a receipt documents ([02bf63c](https://github.com/stoic-budget/stoic-budget/commit/02bf63cbbab30656772fa72026d56488f1c04057))


### Bug Fixes

* a bank pull put back settings and credentials changed while it ran ([3b7a154](https://github.com/stoic-budget/stoic-budget/commit/3b7a15456450ee87a142967ecc563e52f44b3c2c))
* a committed import was marked failed when saving its session failed ([3026b31](https://github.com/stoic-budget/stoic-budget/commit/3026b3156610ed409a52146b87e29abe3ce5fe61))
* a currency sign alone names no foreign currency in the Hapoalim parser ([3c044d2](https://github.com/stoic-budget/stoic-budget/commit/3c044d2478bb79f2d908d67bdb0e53082199a8ed))
* a dateless rate lookup is asked for the workspace's day, and no provider for a day not begun in UTC ([9f6cd07](https://github.com/stoic-budget/stoic-budget/commit/9f6cd07d8d9fee35fe03299abcd14e221a5a55f2))
* a document's icon is as thin as the icons around it ([8010de6](https://github.com/stoic-budget/stoic-budget/commit/8010de61c5e01d4f53d26abc145441d8dd644e5c))
* a failed date check names the row's own day; zone-proof fixtures take the workspace's UTC day ([795f373](https://github.com/stoic-budget/stoic-budget/commit/795f373d197539e7200252e486a30759f5eb5110))
* a long Telegram message could be cut inside an emoji ([34aadd2](https://github.com/stoic-budget/stoic-budget/commit/34aadd233e557f47813a94489499b32fd5d085ba))
* a new shared link read "undefined/shared/…" without FRONTEND_URL ([3986cc3](https://github.com/stoic-budget/stoic-budget/commit/3986cc38489725915a826a812933f5e9b7692fa9))
* a receipt with an unreadable date is booked on the workspace's today ([eda797a](https://github.com/stoic-budget/stoic-budget/commit/eda797ab28a6307f47b6fa04c9d810cb6b129532))
* a recurring copy keeps its template's pricing version, finer unit prices are refused, UTC is always a zone option ([8321948](https://github.com/stoic-budget/stoic-budget/commit/8321948aec09ebb2bf54bf71af12a93fd0f128d0))
* a row or receipt with no currency code is in the workspace currency in every view and rounding ([ac1484d](https://github.com/stoic-budget/stoic-budget/commit/ac1484d561d10bb8fb84daffabceb3069a14374a))
* a storage error no longer restarts the profile request, and navigation does not stack retries ([67b2b85](https://github.com/stoic-budget/stoic-budget/commit/67b2b85223609db28452bf20b2d51a0839086840))
* a stored receipt suggestion reads the workspace currency strictly; a non-currency code stays as scanned ([06d90f2](https://github.com/stoic-budget/stoic-budget/commit/06d90f28de5ada0ad52f3fab673c4de1df64f8ba))
* a subscription moved one cycle a day, and one bad row stopped the rest ([a0c3ff3](https://github.com/stoic-budget/stoic-budget/commit/a0c3ff3998f0276d5da2bfc505ec2c527f0e1f1b))
* a Top drill-down shows a busy placeholder while its operations load; the tag-links query is tested against another workspace ([0a1c325](https://github.com/stoic-budget/stoic-budget/commit/0a1c32516671cd34396eb4307e17f7a597d07711))
* a Top table never shows another tab's or type's rows while loading ([9bb0937](https://github.com/stoic-budget/stoic-budget/commit/9bb09378d1b14484f73f8397e902fed2daa4af68))
* a Top table shows its loading state, never another month's or type's figures ([e400445](https://github.com/stoic-budget/stoic-budget/commit/e400445550ddb8e45d1764906227017893deaf8b))
* a webhook whose outcome could not be saved was sent every 15 minutes for good ([1d40e8d](https://github.com/stoic-budget/stoic-budget/commit/1d40e8de1d9f0fad50593ce98ff220bb73568775))
* a write during a queued recalc was left uncalculated ([2305637](https://github.com/stoic-budget/stoic-budget/commit/2305637b58d862444b1584b1de4e36c093478dda))
* **api-keys:** a failed lastUsedAt write exited the backend ([fc08f9b](https://github.com/stoic-budget/stoic-budget/commit/fc08f9b7657cb8f44442ed9fe4cf2cf8bbc2eaa8))
* areas marked on one statement stayed on the next one taught ([dda0306](https://github.com/stoic-budget/stoic-budget/commit/dda0306cdbcdd0182771d521f1904c8dc90ed374))
* audit slice 1: digest day, search wildcards, webhook stalls, backup restore size, table summary edit ([cbc40d0](https://github.com/stoic-budget/stoic-budget/commit/cbc40d009fde850595d33038eda31f7d25029323))
* **auth:** a server that cannot answer no longer signs the user out ([8753dd4](https://github.com/stoic-budget/stoic-budget/commit/8753dd4d23bf44ff6fb623e52446ec5daae09693))
* **auth:** logout kept the open workspace id for the next person ([8d154aa](https://github.com/stoic-budget/stoic-budget/commit/8d154aa8c2b9234a4e856d73d1a6dc6fece40b85))
* **auth:** setting JWT_ACCESS_SECRET rejected every sign-in ([d0db028](https://github.com/stoic-budget/stoic-budget/commit/d0db0289ea80cd67522840a4fb85147ba3eacab0))
* **auth:** spent password reset tokens were never deleted ([395034e](https://github.com/stoic-budget/stoic-budget/commit/395034ea2a86fa6dbacc4d1f44db74b3cb4516f5))
* backend audit: queues, bank sync, Telegram, storage copies, subscriptions, shutdown ([2e5fee5](https://github.com/stoic-budget/stoic-budget/commit/2e5fee59a502975e5c624665b71d242de34bfd3f))
* backup history showed dead runs as running and pruned archives as downloadable ([e0a983f](https://github.com/stoic-budget/stoic-budget/commit/e0a983fc4842f2ed7bff06abd470b5ef83279023))
* backup restore failed above about 800 transactions ([bc80f87](https://github.com/stoic-budget/stoic-budget/commit/bc80f8764c7d5bf81468ff8b894fc9cb1558e3e0))
* balance digits through the stored locale, token colours in the time-zone test ([ac34a1e](https://github.com/stoic-budget/stoic-budget/commit/ac34a1e34ab402a85f29b1a6e12fdcad8847d871))
* cache in Redis with real lifetimes, uncached category list, MCP confirm queue, large backups ([26967fc](https://github.com/stoic-budget/stoic-budget/commit/26967fca6d8c701c7062670c87cd60a4f5162cda))
* calendar days hold in every time zone ([296959e](https://github.com/stoic-budget/stoic-budget/commit/296959e98728abd9de88177243f6f0105cf879a5))
* calendar days in specs and the hand-booked duplicate match outside UTC ([0d13022](https://github.com/stoic-budget/stoic-budget/commit/0d130223dc8b1d2056dfcee1608b585d588219e9))
* carry the missing rates of a ledger report in the contract the app reads ([7901ced](https://github.com/stoic-budget/stoic-budget/commit/7901cedce889fa07cc4c20369efb1d7aa69845d0))
* cast intlayer dictionaries through unknown for next-intlayer 9.11 ([37f1f59](https://github.com/stoic-budget/stoic-budget/commit/37f1f592ab110c151ebe753c5d92f9717a950354))
* category list could stay stale for an hour ([3fbaf8d](https://github.com/stoic-budget/stoic-budget/commit/3fbaf8d82963f30abe53e0082ced19c3c167aef3))
* chunked restore broke tables that point at themselves ([8988503](https://github.com/stoic-budget/stoic-budget/commit/8988503b8f3e3bba3814c8d47f8650b3206fbd0b))
* **ci:** fail the licence check on an empty tree in CI ([2b4da4d](https://github.com/stoic-budget/stoic-budget/commit/2b4da4da7270bd9f3ccbfe200b0fc0a175b1019d))
* **ci:** fail the licence check on an empty tree in CI and read BOM manifests ([a4a38ea](https://github.com/stoic-budget/stoic-budget/commit/a4a38eabdf9eb2232807f90d9172cc3c66adb32f))
* claim no statement movement mismatch from rows of several currencies ([51ee711](https://github.com/stoic-budget/stoic-budget/commit/51ee7115a205c837a628c241cff4683d7291f843))
* **contracts:** a currency named without its first day is a contract drift ([bd2b071](https://github.com/stoic-budget/stoic-budget/commit/bd2b071dc790fb6d3264f560499e1ab8c6c328e6))
* copy buttons and adding a payment by hand did nothing on plain-http instances ([6356699](https://github.com/stoic-budget/stoic-budget/commit/635669925c11f598b8b9fea0799ad5c7a799e3b1))
* **crypto:** booking a waiting row keeps unpriced coins, and a provider rate books it hourly ([581e079](https://github.com/stoic-budget/stoic-budget/commit/581e0790a73a8a2f29cf85020780ca6c1e94a9a6))
* **crypto:** no gain or cost is stated while a row it rests on waits for a rate ([f51d26c](https://github.com/stoic-budget/stoic-budget/commit/f51d26c86d5e5ea48ec4198eeeb6a686156979a6))
* **crypto:** the Returns line names the currency a waiting movement lacks ([219ac14](https://github.com/stoic-budget/stoic-budget/commit/219ac140aa1edd8dcf27c620b5c787466efd3297))
* **custom-tables:** a cached total keeps the day its missing rate is needed from ([3725bac](https://github.com/stoic-budget/stoic-budget/commit/3725bac685fad53b71518633f69c91ff6c06402a))
* dashboard anchor and weekly buckets, Excel serial dates and zone-proof specs on a server not on UTC ([d1e6519](https://github.com/stoic-budget/stoic-budget/commit/d1e6519170366f23ce17de523353719e2ddb7000))
* **dashboard:** hang the chart hints from the point, redact month amounts ([4654abd](https://github.com/stoic-budget/stoic-budget/commit/4654abd2af596cb29677c4f227a1c9b150cb47ef))
* date a filed VAT return on the workspace's calendar ([088fb8f](https://github.com/stoic-budget/stoic-budget/commit/088fb8ff72722378b11bc4a674c7038704e96ee7))
* days written without a zone keep their day; move day cuts and rate lookups to the core ([073c97b](https://github.com/stoic-budget/stoic-budget/commit/073c97b1d868828ddeab09bb6f26a41c7b70c14d))
* **deps:** bump next to 16.4.5 ([cd5dfd6](https://github.com/stoic-budget/stoic-budget/commit/cd5dfd666bff92ca8710759138e1bc612f67dfa0))
* **deps:** bump next to 16.4.5 ([0278604](https://github.com/stoic-budget/stoic-budget/commit/02786045596c4f7d994f7bac1e5fc667b6065dfc))
* **deps:** bump terser to 5.51.4 in frontend and website ([92ba6b0](https://github.com/stoic-budget/stoic-budget/commit/92ba6b0ad106d623c9aaf89b3282348023098e0e))
* **deps:** bump terser to 5.51.4 in frontend and website ([6f19582](https://github.com/stoic-budget/stoic-budget/commit/6f19582478b0c62700eca9da48a3f72f3a088a4f))
* **deps:** override css-what to 8.1.0 in the website ([c38262a](https://github.com/stoic-budget/stoic-budget/commit/c38262afe925a1892927a7888caaff078153178b))
* **deps:** override css-what to 8.1.0 in the website ([cf20529](https://github.com/stoic-budget/stoic-budget/commit/cf20529b1b068f025c5926bf9cb95c09b0aeaf6a))
* **deps:** read dependency licenses without license-checker-rseidelsohn ([c841d7e](https://github.com/stoic-budget/stoic-budget/commit/c841d7e6ee4c6cd238c18ebe46b6d34a3dc5d0c9))
* **deps:** read dependency licenses without license-checker-rseidelsohn ([c72b7fd](https://github.com/stoic-budget/stoic-budget/commit/c72b7fd1be4d225d0fb5101ac2d918905bf69ba1))
* digest day in the user's zone, digest mail per workspace, search wildcards, Telegram webhook errors ([4c020d5](https://github.com/stoic-budget/stoic-budget/commit/4c020d5bd70794fc4cbbc292b443412c906f450a))
* e-invoice validator scripts generate their samples with Vitest ([a2b9ad0](https://github.com/stoic-budget/stoic-budget/commit/a2b9ad05ddc1b0a5aae8cd8b212c47d8bbba3cac))
* editing a table summary was refused, goal page stale after a change on the list ([7262b3e](https://github.com/stoic-budget/stoic-budget/commit/7262b3e0fcfc7a058c3abeb1d8c89a843ee33d12))
* exchange rate settings list currencies held outside transactions ([9687d14](https://github.com/stoic-budget/stoic-budget/commit/9687d14232890fcb9886e7adc78b21a921c90cf9))
* expired idempotency keys, expired insights and old webhook deliveries piled up ([b2bc6cf](https://github.com/stoic-budget/stoic-budget/commit/b2bc6cf55f1f72853ca5bfe983e9fc854d39da6e))
* fill a waiting invoice payment when its rate arrives from the feed, and survive a failing rate lookup ([c4790d8](https://github.com/stoic-budget/stoic-budget/commit/c4790d85f68d9e01e050b80d8c3a5eb74e58cd5c))
* frontend audit: statement rows, session on server errors, stale lists, plain-http copy, mouse-only actions ([ede812a](https://github.com/stoic-budget/stoic-budget/commit/ede812a02050295eb68742dd4dcf9e329716d8bb))
* give no budgeted share or entry amount where a rate is missing ([68ac1f1](https://github.com/stoic-budget/stoic-budget/commit/68ac1f13110c9e485f03beae56d401e0904d7f42))
* give no Stoic figure for a class or category holding money without a rate ([c8d8931](https://github.com/stoic-budget/stoic-budget/commit/c8d893109d5e336972448542276f139a256a16a5))
* give no total, series, ranking or cut in reports while a row has no rate, and name the currency in exports ([c445bd8](https://github.com/stoic-budget/stoic-budget/commit/c445bd8379c5c41076b03052e74612348359743e))
* give no VAT advance return figures while an invoice payment waits for a rate ([2ca691d](https://github.com/stoic-budget/stoic-budget/commit/2ca691d9d6c37d7305f41c2c2f36b48b5ba6c5fb))
* give no waiting-for-review total while one of its rows has no rate ([cb42346](https://github.com/stoic-budget/stoic-budget/commit/cb42346bcf1d102fed8ce25c9d71feca50c7e6df))
* **goals:** drop the old photos when the cover search takes a new name ([e0eca1d](https://github.com/stoic-budget/stoic-budget/commit/e0eca1dd8bcb81626d4426a840acc1e6f048c60a))
* habits count today on the workspace calendar; one test per converter cluster fails when the zone is ignored ([be1cc5c](https://github.com/stoic-budget/stoic-budget/commit/be1cc5caee3c84e04eeb54236f32ac22866bd829))
* holdings report and tax return document print their day on the workspace clock ([7a73fe1](https://github.com/stoic-budget/stoic-budget/commit/7a73fe11a1503cfe19cd87d10331eeacef8ed149))
* **images:** take the unsaved name, keep a typed search term ([8797dd8](https://github.com/stoic-budget/stoic-budget/commit/8797dd8fd636bf0048fc287adcbf57c187691590))
* **import:** pick the app-import currency from the currency drawer ([edbf33f](https://github.com/stoic-budget/stoic-budget/commit/edbf33f3d916b66865813813079c76606aeb5a12))
* **import:** pick the app-import currency from the currency drawer ([270cd96](https://github.com/stoic-budget/stoic-budget/commit/270cd96e10f671e58136e031b917ca827c0d1b21))
* **import:** pick the spreadsheet-import currency from the currency drawer ([ddf1a85](https://github.com/stoic-budget/stoic-budget/commit/ddf1a85ea653479cc5cacaced54c23d53465250f))
* **import:** pick the spreadsheet-import currency from the currency drawer too ([245047b](https://github.com/stoic-budget/stoic-budget/commit/245047bc2de67de7dd0a255aeeebb8c1389ea71c))
* investment and coin lot figures round through the money core; guard reads a marker on the line above ([63aa7e6](https://github.com/stoic-budget/stoic-budget/commit/63aa7e6868868a09fc213c1d7334190987567270))
* keep a budget and its subscription reserve unknown, not smaller, without a rate ([cab644f](https://github.com/stoic-budget/stoic-budget/commit/cab644f5a83420cc598c561b96bc5ceae11082a6))
* keep a past month's crypto gain unknown and the returns crypto line while a rate is awaited ([b935915](https://github.com/stoic-budget/stoic-budget/commit/b93591533ac3d73f13d70cc24ddec4018ff9f8fd))
* keep a refused filter amount's border whole, resolve a split row's currency like the workspace does, name the PgBouncer floor ([1910e07](https://github.com/stoic-budget/stoic-budget/commit/1910e073faf3d230107d7d1127bc1e148afd38ff))
* keep a row with tax and no tax rate on the VAT advance return ([6e1917a](https://github.com/stoic-budget/stoic-budget/commit/6e1917ac61a6b830fd1ad62a44e3ed2deec146e7))
* keep a sum unknown for blank or padded currencies and a ledger report alive when a rate lookup fails ([7556b4e](https://github.com/stoic-budget/stoic-budget/commit/7556b4e4dece9481028fa78a398263809fcc6f2a))
* keep crypto figures unknown while a movement waits for a rate, and book it when the rate is entered ([424cd3b](https://github.com/stoic-budget/stoic-budget/commit/424cd3bc07b696917f93717472a0163ea8c82797))
* keep database sessions in UTC and never guess an ambiguous typed amount ([c5df0a1](https://github.com/stoic-budget/stoic-budget/commit/c5df0a12bebfb21e0dc6ef73c2ebcf00790f0234))
* keep investment returns and holding history from reading a missing rate as 0 ([4c37e12](https://github.com/stoic-budget/stoic-budget/commit/4c37e122063a1b5332edc169c046f36c694a41be))
* keep money in for a metal lot that only its value lacks a rate ([ca5351f](https://github.com/stoic-budget/stoic-budget/commit/ca5351fe7b6c866b7af7ae75c78d874e0951f54a))
* keep native number inputs as they were, mark non-money parsers, and open a duplicate in the workspace currency ([1fd41ed](https://github.com/stoic-budget/stoic-budget/commit/1fd41ed5ae5cd8c7c545331d6652a032cb51651b))
* keep the forecast and pay-period plan unknown for a reserve, goal or payer without a rate ([519d7be](https://github.com/stoic-budget/stoic-budget/commit/519d7be28b5f4d7fb45d5ad79bc2a3362faca95b))
* keep the rated salary selected in the paycheck plan beside a payer with no rate ([fde1bff](https://github.com/stoic-budget/stoic-budget/commit/fde1bff97be037ba326f2ac5c6deff8946a9cbab))
* keep the tag page and statements summary rows, with null only on figures holding an unrated row ([4c921cd](https://github.com/stoic-budget/stoic-budget/commit/4c921cd1799603f6a906c701e73a29dcd7760a85))
* keep the transactions table within its line budget ([71c0456](https://github.com/stoic-budget/stoic-budget/commit/71c0456a78f27eeb86e08f49cba2ac7dc355f743))
* keep UTC sessions when the database URL carries options, and a receipt with no code in the workspace currency ([f0c6113](https://github.com/stoic-budget/stoic-budget/commit/f0c6113dbc37cc1fb4fa834aea926bb4e6f6c64f))
* large backups failed or could not be imported back ([2fccfa6](https://github.com/stoic-budget/stoic-budget/commit/2fccfa632d44e546fa9099d29c3dd80aec98ba7e))
* leave an invoice payment unassessed while its day has no rate and state its VAT once one is entered ([29c7f4f](https://github.com/stoic-budget/stoic-budget/commit/29c7f4f39b9491be514c53fa1f59f6e2e38c7547))
* leave an invoice payment waiting for a rate out of DATEV and name the day ([15a42c6](https://github.com/stoic-budget/stoic-budget/commit/15a42c6a202571faee45e99e2b9a8100ae6db1b1))
* leave an invoice payment waiting for a rate out of turnover and the tax reserve, and name it ([db3dd53](https://github.com/stoic-budget/stoic-budget/commit/db3dd53174d25bfa8b255765f9221b6cbccea882))
* leave past versions out of the invoice VAT schedule, offer the ledger base pair ([e97d746](https://github.com/stoic-budget/stoic-budget/commit/e97d7467792cf44f7d3906703c97a8fc7d3fdb40))
* **ledger,tables:** pick currencies from the currency drawer, never type them ([f5da8cf](https://github.com/stoic-budget/stoic-budget/commit/f5da8cf3c8b5b33190c88a32dbbc14cbcf291825))
* **ledger,tables:** pick currencies from the currency list, never type them ([377fdcf](https://github.com/stoic-budget/stoic-budget/commit/377fdcf6f5f57c4efce2b8085423577baba16222))
* **ledger:** an empty currency field opens on click ([7336462](https://github.com/stoic-budget/stoic-budget/commit/7336462472418f872d76298a26fcd5ae06bcba8b))
* long Telegram digests never arrived, dead channels were retried for months ([4752756](https://github.com/stoic-budget/stoic-budget/commit/4752756db8fedf9c7f59915f5b1d0384a217d021))
* make migrate on the production stack, make lint and type-check do what they say ([8b3c9ba](https://github.com/stoic-budget/stoic-budget/commit/8b3c9ba4750803e8dd572130524b016df052da83))
* many MCP bulk confirms at once could hang the API ([01fca47](https://github.com/stoic-budget/stoic-budget/commit/01fca47a02090be57721bd7ec8d5b023711703d0))
* name no larger side on a two-sided tag while a row has no rate ([b53bd4c](https://github.com/stoic-budget/stoic-budget/commit/b53bd4cd5cd9b2e8c5aa47d886649f9b4371176c))
* name the currencies the ledger account card leaves out ([3b40ceb](https://github.com/stoic-budget/stoic-budget/commit/3b40cebbab63e18db791c61e4eabe0cfe00487fa))
* name the currency behind the unknown ageing figures and link to set its rate ([1905a9c](https://github.com/stoic-budget/stoic-budget/commit/1905a9c3d249d2cf12eedd62870f0d4349514401))
* name the currency crypto rows were left out for and total flows at each row's day rate ([756e39e](https://github.com/stoic-budget/stoic-budget/commit/756e39e09479e0df01967e7c4d917f88ec4bbd9e))
* name the currency of a holding with no rate, and offer every unrated currency on the rates page ([15b2a40](https://github.com/stoic-budget/stoic-budget/commit/15b2a40723b68e5985cf060481ccc79c182c16aa))
* name the currency that leaves a top table with no change against the period before ([0e1a2a0](https://github.com/stoic-budget/stoic-budget/commit/0e1a2a0b2c678f5a8d8a4109f0636ea477a9a7a2))
* name the currency that leaves a top table's change unknown and link to set its rate ([cb9f9e7](https://github.com/stoic-budget/stoic-budget/commit/cb9f9e7cb3efcc4378907c52ab9767b1f9dba6c7))
* name the currency with no rate in the Telegram net worth and goals replies ([6ba1f1c](https://github.com/stoic-budget/stoic-budget/commit/6ba1f1cb64a63bc8849d23a21d2f10eb2b6b6958))
* name the first day to rate in the DATEV preview and prefill it on its link ([0e85b37](https://github.com/stoic-budget/stoic-budget/commit/0e85b371e170bd311d718cc08a20ccb2fd8df56e))
* name the missing currency and offer to set a rate where a figure is only a dash ([35fc0ee](https://github.com/stoic-budget/stoic-budget/commit/35fc0ee12474116673840dcee22d429627ac7dbb))
* name the past currencies that leave a budgeted share unknown ([69b0894](https://github.com/stoic-budget/stoic-budget/commit/69b0894f47c26bbea4d32faea8d75a19a637b431))
* name today for an investment holding with no rate, so its link prefills it ([c8fb960](https://github.com/stoic-budget/stoic-budget/commit/c8fb960589b96596c2d8c5a1c6ec609914086304))
* never offer a rate day after the workspace's today for a held currency ([7f03cc4](https://github.com/stoic-budget/stoic-budget/commit/7f03cc43ff736fddd992253fac976baae321778e))
* no figure for a category, flow node or link that holds a row with no rate, in the cash-flow map, its CSV and the spend flow ([c7dd91d](https://github.com/stoic-budget/stoic-budget/commit/c7dd91d9ab3eb43eafda9841de8110e328f1e26c))
* no goal flow, plan or month figure while a row has no rate, and no relabelled contributions ([103aef9](https://github.com/stoic-budget/stoic-budget/commit/103aef9752f4be111a56af79e10ede10ca75f11b))
* no partial total anywhere a rate is missing ([7feb433](https://github.com/stoic-budget/stoic-budget/commit/7feb433a48e5a7c18629aa4112d13964ac0517b1))
* no partial total behind holdings, metal cost and the returns curve, and name the first day ([7db0c95](https://github.com/stoic-budget/stoic-budget/commit/7db0c95e8daa4fcf0b94672d195f632ed58b088c))
* no rate leaves charts and breakdowns unknown, and the rate link keeps its day ([c5f794a](https://github.com/stoic-budget/stoic-budget/commit/c5f794aa1cc6bb35b0c68123fdbf9494381a3dca))
* no rate means a dash in report documents, the balance sheet export and trends ([b198abb](https://github.com/stoic-budget/stoic-budget/commit/b198abb0a670f539dcbca465cdc5dd82dfbb79db))
* no seam beside the sign-in form on a phone ([f492a58](https://github.com/stoic-budget/stoic-budget/commit/f492a58a27d88b9b344950c8cd5e4d5445fd4207))
* no tax year category or income and expense total while one of its rows has no rate ([4b84029](https://github.com/stoic-budget/stoic-budget/commit/4b840294ac1810e444d98a67d38438b8844fbd30))
* nothing linked to user management ([8db7d68](https://github.com/stoic-budget/stoic-budget/commit/8db7d68cdb7d5acd1ef0c9df2ea7f3f6062dc176))
* notifications made while the socket was down never reached the bell ([43296f7](https://github.com/stoic-budget/stoic-budget/commit/43296f7965485d735ae36c45a837145fd1b84cb9))
* offer the currency pair a missing rate needs, on the link and the rates page ([2e4d9d1](https://github.com/stoic-budget/stoic-budget/commit/2e4d9d17d2a24e70c578c5445d928e6ea3eab8a5))
* offer to set a rate wherever a figure is only a dash ([c1b1d9e](https://github.com/stoic-budget/stoic-budget/commit/c1b1d9ef0db281a2a64e2c6918eeadf4ea0ed0a2))
* one credit note never mixes whole-yen and hundredth-unit invoices ([0663742](https://github.com/stoic-budget/stoic-budget/commit/06637422cceea5cd302c19a705e4f6879fef5915))
* one IMAP message that always failed stopped all later mail from importing ([ffd9d4f](https://github.com/stoic-budget/stoic-budget/commit/ffd9d4ff34da661f16577af21bb7fc830715dc66))
* one Peppol document that always failed stopped every invoice behind it ([91168d5](https://github.com/stoic-budget/stoic-budget/commit/91168d5c3c037b042667e63eee15f12cc2295127))
* one set of day helpers on the dashboard after the merge ([3fd71b4](https://github.com/stoic-budget/stoic-budget/commit/3fd71b48e06389e828884daf6f2ff19d09847a2e))
* pages kept old figures for 30 s after an edit elsewhere ([af58e99](https://github.com/stoic-budget/stoic-budget/commit/af58e99c0a531c4155fe807a6f0d6177b6b1ccae))
* payees outside VIES filled the daily VAT re-check batch for good ([8737440](https://github.com/stoic-budget/stoic-budget/commit/8737440fa1ef6d8f6c9dd415756242b6d1da31ed))
* prefill the earlier of the linked day and the first day without a rate ([2aadedb](https://github.com/stoic-budget/stoic-budget/commit/2aadedb5f0b80ce2216b0778029a41762b09d804))
* prefill the first missing day on more of the rate links ([c896a63](https://github.com/stoic-budget/stoic-budget/commit/c896a63145d8b7a182a1dd9f0c508f273ac79ab6))
* prefill the first missing day on the tax and dashboard rate links ([0eb5f4e](https://github.com/stoic-budget/stoic-budget/commit/0eb5f4ec16204bf144af9412f0347b210aedf475))
* prefill the rates page with the earliest day anything held in a currency is dated ([cad8c83](https://github.com/stoic-budget/stoic-budget/commit/cad8c83c2fa0b3ba45dae0cfc7a1ae39ceb70ac3))
* push fallback title in the service worker ignored APP_NAME ([5e086cf](https://github.com/stoic-budget/stoic-budget/commit/5e086cf826b7eb419d985e4d6826cf828e737604))
* rank no top merchants or categories once a converted row had no rate ([7fc3bc0](https://github.com/stoic-budget/stoic-budget/commit/7fc3bc092cdd508800fdb72c62fcb3186ef38d84))
* rank nothing by an amount while one of the rows has no rate ([1b3c59d](https://github.com/stoic-budget/stoic-budget/commit/1b3c59d152d870665191e4a18dbf8f10ab5b122f))
* read a typed amount one way in every form ([4120f88](https://github.com/stoic-budget/stoic-budget/commit/4120f8879363df6c3a2f1f3d87ab1bad3d1d16b4))
* read income and spending outside the reports as the reports do ([ff3dfd3](https://github.com/stoic-budget/stoic-budget/commit/ff3dfd3f3dbbf4d84a325aae980c8fb41c761338))
* recalculate converted formula cells when a rate is entered ([0d385cc](https://github.com/stoic-budget/stoic-budget/commit/0d385cc6951d9ad0c3297a0736872b25fa2eb3af))
* receipt-match candidates and the MCP statement answer name the workspace currency for a row with none ([fc9fcfa](https://github.com/stoic-budget/stoic-budget/commit/fc9fcfab9cfc0a4b1154425b7c3d2446c59c55f7))
* refuse an ambiguous lone-comma amount in every money field of a three-decimal currency ([8adde8f](https://github.com/stoic-budget/stoic-budget/commit/8adde8f9154237e70919f0b6598001015049e094))
* removed or re-roled members stayed in Review, mentions and goal followers ([e7ab9a9](https://github.com/stoic-budget/stoic-budget/commit/e7ab9a940ab94d99899ccde62d88f8b8ee03ef96))
* report no rising category while its money floor has no rate ([914d6d0](https://github.com/stoic-budget/stoic-budget/commit/914d6d04930a9f8146054b3534e37d9b6a274e67))
* returns give no summary, curve or flow totals while a rate is missing ([03e6e8b](https://github.com/stoic-budget/stoic-budget/commit/03e6e8b6f7e42738b8188448498c18ab8b2b67eb))
* review of the calmer palette ([02928bf](https://github.com/stoic-budget/stoic-budget/commit/02928bf55a21f0b92fec9e1d6b065c82d1a9ed01))
* review of the check skill ([ec64e4a](https://github.com/stoic-budget/stoic-budget/commit/ec64e4ae27cfc03eea3eb8598ff07d0f460163b3))
* review of the line icons ([3fed2c4](https://github.com/stoic-budget/stoic-budget/commit/3fed2c41499890e06b83db71a16b6088b142958c))
* rewrite transactions once and book ledger lines at the full stored rate ([634234a](https://github.com/stoic-budget/stoic-budget/commit/634234a0143621a76657fba49703b571bca6fd19))
* roll past-due subscriptions forward on the workspace's due day after the merge ([f52ad4f](https://github.com/stoic-budget/stoic-budget/commit/f52ad4f18b95e87cec5170a08754ccf8f7adaba4))
* round a receipt split in the workspace currency when the row has none ([f6eeec1](https://github.com/stoic-budget/stoic-budget/commit/f6eeec1ea196ffbad1b7ffc5d8546bcd26208769))
* run the server in UTC whatever the machine's zone is ([c50c22b](https://github.com/stoic-budget/stoic-budget/commit/c50c22b9a8074995ab84ee9f52e25cdd22481b35))
* S3 and WebDAV copies of same-named statements overwrote or skipped each other ([75de822](https://github.com/stoic-budget/stoic-budget/commit/75de822e6d921cd1d03e66c5e2cf8eb28ffd956d))
* saving workspace settings swapped the tab for its skeleton mid-save ([6790754](https://github.com/stoic-budget/stoic-budget/commit/679075488bdb5620b6a80fd0ea9d32a80983f51a))
* say an unknown subscription reserve is unknown in the AI budget lines ([8ac5c10](https://github.com/stoic-budget/stoic-budget/commit/8ac5c10d811b281202c38ca0b5bc9b3f4569315b))
* say that contributions the page does not list still hold a goal's currency ([8bc1429](https://github.com/stoic-budget/stoic-budget/commit/8bc1429d73ad4b7506527f24a8c942f1e2648f6a))
* second review of the check skill ([99327e4](https://github.com/stoic-budget/stoic-budget/commit/99327e4f5a70883a5426f7f67813a997342b6901))
* sender's day for Telegram expenses, whole balance digits, pdfmake 0.3 mock, UTC test without the runtime switch ([5f8244f](https://github.com/stoic-budget/stoic-budget/commit/5f8244fa9e2d5ed52b9092e2b8e910129ffbe014))
* show no money in and no gain for metals whose cost has no rate ([cdeebed](https://github.com/stoic-budget/stoic-budget/commit/cdeebed6c5542206ce70fd2ec8067fef0629a1cb))
* show the figure after a rate is saved instead of the cached dash ([59ea5e0](https://github.com/stoic-budget/stoic-budget/commit/59ea5e05017388eed79832249a9659875752ca84))
* SIGTERM was ignored, so every restart killed the backend mid-work ([ceee3b4](https://github.com/stoic-budget/stoic-budget/commit/ceee3b42dd795c12902c5825ab4c693f974bf64c))
* six primary actions could only be done with a mouse ([e1f6fff](https://github.com/stoic-budget/stoic-budget/commit/e1f6ffff66f8f4b0620cf8ef6926bd9ac15a1a13))
* some dates and rates followed the browser's locale, not the app's ([ee2ebf6](https://github.com/stoic-budget/stoic-budget/commit/ee2ebf6e634a00d05487c5e891641e3983e4d1f4))
* split and merge keep the foreign amount's own decimals ([964341b](https://github.com/stoic-budget/stoic-budget/commit/964341b1cb7aedb7792181b16846091961885a2f))
* state no total or movement for a statement in several currencies ([d3597dc](https://github.com/stoic-budget/stoic-budget/commit/d3597dc992b1a984c557722cc15878e732bd5275))
* statement edit page listed only the first 1,000 rows ([c4c14a1](https://github.com/stoic-budget/stoic-budget/commit/c4c14a1e751193160917d0a687665422ab6b1aed))
* **statements:** a mixed-currency statement has no total wherever it is read ([9f98e70](https://github.com/stoic-budget/stoic-budget/commit/9f98e70c1c85786025edf50b56d5dcc07e158e54))
* **statements:** mixed totals are hidden only on statements of the asking workspace ([fa42ebf](https://github.com/stoic-budget/stoic-budget/commit/fa42ebf3b7e2f83895925f2711b9755b6b0e07a5))
* subscriptions step past a charge on the column's day, not the machine's, and read the next date back as a local day ([7d1f5e3](https://github.com/stoic-budget/stoic-budget/commit/7d1f5e3138c0fb6c121476ec5ee6e3bd42ab0962))
* sum no booked-later rows past one with no rate ([b2b72d3](https://github.com/stoic-budget/stoic-budget/commit/b2b72d3265eb8addca9a93cec9584e9e8e16dcba))
* sum no custom-table amounts across currencies in the summary and the report ([5ab3d7f](https://github.com/stoic-budget/stoic-budget/commit/5ab3d7f15c61c592b912770adb8cbc7427d4deea))
* **tax:** a row whose rate has arrived reads the same on every return list ([a983488](https://github.com/stoic-budget/stoic-budget/commit/a983488115438151a6dd223d319b2fd40b3d7b4e))
* **tax:** DATEV, the reserve and the threshold read a rate that has arrived ([0f2a548](https://github.com/stoic-budget/stoic-budget/commit/0f2a548e6cd9759f631b784de5fac7bae88d47a5))
* **tax:** reading a period saves no draft, and a manual rate does not wait for chain resyncs ([e314cf1](https://github.com/stoic-budget/stoic-budget/commit/e314cf1dda53253f5e51f6dc56830a4812ab3527))
* **tax:** the return and the UStVA read a waiting row's figures once its rate has arrived ([f025e9d](https://github.com/stoic-budget/stoic-budget/commit/f025e9d9473254a954e0a6d990c2aafb37848c60))
* Telegram expenses and /report used the UTC day instead of the sender's ([9d9d92b](https://github.com/stoic-budget/stoic-budget/commit/9d9d92bfbf9710f6d295a9a81e1f66a3884a8ab3))
* tell the sync button which currency it left rows out for ([1ce9494](https://github.com/stoic-budget/stoic-budget/commit/1ce9494f1aa5e580a50131a0b40944643335ed3d))
* the "Set a rate" link takes the theme accent ([9dbeb95](https://github.com/stoic-budget/stoic-budget/commit/9dbeb95cee21703d2026819f1f4b153c4171fe83))
* the balance sheet reads a typed balance with the shared parser, and three EUR fallbacks go ([60510b6](https://github.com/stoic-budget/stoic-budget/commit/60510b6f09ebeb4fc4fb0af2d0a3e4075b624eba))
* the cache was a per-process map with lifetimes a thousand times too short ([c8315c6](https://github.com/stoic-budget/stoic-budget/commit/c8315c6d902b13b0f6eb3e743b1b5d5d0a39e43a))
* the credit note dialog rounds a typed yen amount the way a new yen note is priced ([f9b7767](https://github.com/stoic-budget/stoic-budget/commit/f9b776739fc2044dd5815fe607f412e369907ddd))
* the dashboard prints no balance group or recent amount without a rate ([ebc1759](https://github.com/stoic-budget/stoic-budget/commit/ebc1759d11b8e198d5f8c775c7b6e1307cfe251a))
* the filter list's empty tick boxes show on the light card ([bf05cc3](https://github.com/stoic-budget/stoic-budget/commit/bf05cc3602c7fbe9dfbacdf7ede75ea3b81226c6))
* the ledger converts at the unrounded rate, as the reports do ([04aa389](https://github.com/stoic-budget/stoic-budget/commit/04aa38935d3004330575af2aa0101b0c263a7a1a))
* the net worth card draws nothing partial while a rate is missing ([497f5b9](https://github.com/stoic-budget/stoic-budget/commit/497f5b91f0172244251c143483fa3bf929e9fd48))
* the receipt matcher shows a non-currency code exactly as scanned, as the row answers do; currencyOrOwn keeps its normalising ([7b3ab20](https://github.com/stoic-budget/stoic-budget/commit/7b3ab20342622ca5c8161d5f4144b3f948fb9ccc))
* the receipt page prints the e-invoice panel in the workspace currency when the scan names none ([eef8e72](https://github.com/stoic-budget/stoic-budget/commit/eef8e72f58d830beef5c642b42c018bc3cf83b71))
* the received e-invoice panel formats amounts with the shared money formatter; e2e for blank-currency answers ([b57aae9](https://github.com/stoic-budget/stoic-budget/commit/b57aae90438e5b61bb4d269bb6ef1504c1f5fa89))
* the tax return list answers a draft's live figures as decimal strings ([802b332](https://github.com/stoic-budget/stoic-budget/commit/802b3322dab42fb680ca0f729e17316ac49793dd))
* the VAT advance return gives no Kz 83 or unplaced amounts while a rate is missing ([89eb51e](https://github.com/stoic-budget/stoic-budget/commit/89eb51e648c0a22522361929c6656af59c4748d8))
* third review of the check skill ([28e6ce9](https://github.com/stoic-budget/stoic-budget/commit/28e6ce93fe840d64e0e51dd2826661747b1ba0d4))
* three links went through redirect stubs ([68ad3bc](https://github.com/stoic-budget/stoic-budget/commit/68ad3bc40f3c294aaf2739deae3f77da5cf238e3))
* thumbnails of deleted documents stayed cached for a week ([88c4452](https://github.com/stoic-budget/stoic-budget/commit/88c4452f1ae4df5711f001522b86f514c014d19a))
* TODAY() in custom tables is the workspace's day ([ebec8c3](https://github.com/stoic-budget/stoic-budget/commit/ebec8c366c3f621c85640cdf71f30395c6abab6f))
* Top tables show nothing, not a rates banner, while they load ([ea42dd6](https://github.com/stoic-budget/stoic-budget/commit/ea42dd62752fa6d1418024e02d78a577b8921355))
* total a statement's rows per currency instead of adding currencies together ([d849ed3](https://github.com/stoic-budget/stoic-budget/commit/d849ed33f5d551949614c2a98aac2e3edafd87c1))
* total the workspace export per currency instead of adding currencies up 1:1 ([4ac84a9](https://github.com/stoic-budget/stoic-budget/commit/4ac84a9195d774b3f72c992c75c5851d450fde1c))
* treat a ledger report with a failed opening balance as not up to date and name the currency ([da93bc4](https://github.com/stoic-budget/stoic-budget/commit/da93bc48718e932ff8e6ca363ca381dd1f78cb14))
* two first reads of notification preferences at once failed one request ([ea2f69c](https://github.com/stoic-budget/stoic-budget/commit/ea2f69c4ad99aae927063ac68ebafd4e03899035))
* **ui:** categories, tags and tables lists fit a phone without sideways scroll ([c72dcfb](https://github.com/stoic-budget/stoic-budget/commit/c72dcfbc5eea205d9d27c63edd7e3d1f094ba9e1))
* **ui:** categories, tags and tables lists fit a phone without sideways scroll ([833f7c0](https://github.com/stoic-budget/stoic-budget/commit/833f7c0dcaa0eb864007bc3f192cb75ed96fc89a))
* **ui:** span only the phone-visible columns in grid empty/loading rows ([9bde457](https://github.com/stoic-budget/stoic-budget/commit/9bde45706ae9768227190fe96fc3fe34fbbe01db))
* urgent insights reached Telegram only when the morning run created them ([619fe42](https://github.com/stoic-budget/stoic-budget/commit/619fe42923ffe569ed772801f7dfb82fe008a6a0))
* warn once a minute, not on every reconnect, while Redis is down ([17ba38f](https://github.com/stoic-budget/stoic-budget/commit/17ba38f2eae8feb5e04325485139f3093e78fbd9))
* webhook delivery that never ends or cannot be stored, ledger sync stuck after a failed job ([075a738](https://github.com/stoic-budget/stoic-budget/commit/075a7387ba739e59bf614f1cc39cab036a802bb8))
* **website:** require a Node version that can require() ES modules ([21a1b7d](https://github.com/stoic-budget/stoic-budget/commit/21a1b7d9d74d5054bea5a8ebc9d0b849db626af2))
* **website:** require a Node version that can require() ES modules ([f778ccb](https://github.com/stoic-budget/stoic-budget/commit/f778ccb8454dccfd6cf0659b8643a7783f133933))
* write invoice VAT from listeners and a schedule, redo it when a rate changes, list waiting payments on filed returns ([6fdd988](https://github.com/stoic-budget/stoic-budget/commit/6fdd988f1e4c58e336304e231d55156f1218dabc))


### Performance Improvements

* draw a long statement's rows as the table is scrolled ([adc032f](https://github.com/stoic-budget/stoic-budget/commit/adc032f014ba02863360f5f85f29d59f4b0e2789))
* stop re-reading every receipt twice a minute ([a83ae6e](https://github.com/stoic-budget/stoic-budget/commit/a83ae6ee8d8a4bc681b1593eeaabe50efa9e1439))
* taking a version held every document of the workspace in memory ([caaab1e](https://github.com/stoic-budget/stoic-budget/commit/caaab1eef2ccb9c6381c43e1fcbd1a1b8c4bc794))
* the storage list ran two queries per statement ([7ce84d3](https://github.com/stoic-budget/stoic-budget/commit/7ce84d31160fdff2268da5ee9edb1edcd69fbe7b))

## [Unreleased]

### Changed

- **A row or receipt with no currency code is in the workspace currency everywhere.** Duplicating a row, the transactions table and the row drawer, a receipt's form, and rounding an edited row used the app's default currency (USD), or two decimals, in a workspace of another currency.
- **Typed amounts are read one way in every form.** Account balances and limits, loans, the paycheck buffer, ledger lines, trade fees and dividends, paid, insured and sale figures of metal lots, new expenses, amount filters and the ROI calculator share one reading: "1 234,50", "1,234.50" and "1.234,50" are the same number. A lone "1,000" or "1.000" in a two-decimal currency is no longer read as 1 or sent as typed; the field refuses it, except where it has always meant a thousand (opening and bank balances, amount filters, ROI). In a three-decimal currency "5.250" is five and a quarter, no longer 5250 in account balances, and "1,500" (a lone comma and three digits after a non-zero whole part) is refused in every money field there, since it could be either; "1.500" and "0,125" are still read. A price per unit (trades, own closes) written "1,500" is refused in every currency. A refused amount is marked on its field, and an account whose stored figure is finer than its currency can be saved again without that figure being rewritten.
- **One definition of income and spending on the figures outside the reports.** The forecast's averages and paydays, the paycheck plan, the salary that starts a pay period, the cash-flow map, generated report documents, the statements summary, the All transactions category pie, the dashboard's day tooltips and recent rows, net worth's savings income and investment dividends now read a row as the reports do: a refund lowers spending instead of counting as income, and a row with no debit or credit side counts its amount.
- **API shapes around a missing exchange rate.** `missing` entries (and the rates coverage, tax return and German VAT return rows) may carry `to`: the currency the figure needs the rate into, absent when that is the workspace currency. A tax return's `notInFiledReturn[].taxAmount` is `null` for an invoice payment still waiting for a rate. The tag summary's category, payee and year amounts, and the statements summary's days, categories and counterparties, are `null` where an unrated row counts (they were emptied before); `direction` is the side the months show. `GET /statements` answers `totalDebit` and `totalCredit` as `null` for a statement in several currencies, and statement coverage answers `counted` and `pending` as `null` for it. The custom-table summary names `currencies` and answers its totals per currency (`null` where they cannot be summed).
- **A rate that is asked for is the one that helps.** "Set a rate" and the exchange-rates page offer the pair and day a figure lacks, including a pair that does not lead into the workspace currency.
- **Invoice VAT on payment rows** is written when a rate is entered, hourly for a provider's rate and before a return is filed, no longer by reading a return. Changing a hand-entered rate redoes unfiled rows; a filed row is never touched.
- **Custom-table money totals** name unrated currencies in `missingRates` (formerly `missing`); `missing` is now the list with the day each rate is needed from.
- **A statement in several currencies shows no total** on its page, in writes and in storage; the documents list sorts it last and amount filters skip it.
- **A late invoice payment whose rate has arrived** is listed on a filed return as `changed_late` with its tax (unless already confirmed late); the filed figures do not change.
- **The server runs in UTC whatever the machine's zone is.** Outside Docker, on a machine west of UTC, some dates were stored a day early. If you run the server outside Docker with another `TZ`, scheduled jobs now run on UTC hours and timestamps stored before the upgrade read shifted by that offset; workspace days still follow the workspace's time zone. Database sessions run in UTC as well, whatever zone the database is set to, so due times and defaults filled by `now()` agree with the server; values the database filled in another zone before the upgrade keep that offset. A connection pooler in between has to accept the `options` startup parameter: PgBouncer does since 1.20; an older one refuses the connection, or drops the setting if `ignore_startup_parameters` lists `options`.
- **Reading a tax return period saves nothing.** `GET /tax/returns/period` no longer stores a draft; a period without a stored return answers an empty `id`, and `GET /tax/returns` lists only returns that were filed (and those reopened).
- **Crypto movements left out for want of a rate** make income, expense and cost basis unknown instead of smaller, and are booked once the rate is entered (database migration: `crypto_wallets.awaiting_rate`).

- **API-key and MCP clients get null totals and empty lists when an exchange rate is missing.** A figure that needs the rate is `null` (a chart or list built from it is empty), where it used to be the sum of what converted. Check for `null` before reading a total; `missingRates` names the currencies. The net worth, balance sheet, payee comparison, metals, investment returns, investment account and allocation responses also carry `missing: [{ currency, firstDay }]`, the day a rate has to cover. An asset with no price is still left out and listed; it blanks nothing.
- **A holding with no rate blanks the balance sheet's asset total** and the Excel export's, and metal cost with no rate gives no cost or gain.
- **The screens that showed only a dash now name the currency and link to "Set a rate"** with that day filled in: Holdings, Returns, the dashboard balances card, the German VAT return and custom-table totals. The rates page also lists the currencies of metal costs and sales, trades and custom-table money.
- **A draft tax return's CSV names the rows left out** for want of a rate.
- **A past month's crypto summary answers `realized: null`**, not 0: gains of a past month are not kept.
- **A goal with contributions refuses a currency change**, including contributions the page no longer lists (from a trashed statement).

### Added

- **No partial totals anywhere a rate is missing.** A figure that needs a missing exchange rate is unknown (null in the API, a dash or a gap on the page) with the currencies named, never the sum of what did convert: the net worth page's chart, "What changed it", Money and Revaluation; the monthly and daily cash flow, spend over time, payee comparison, transactions overview and daily/monthly reports; investment contributions and returns, metals, custom-table money totals, balance check, crypto shares, VAT return preview, drafts, documents and the German VAT advance return. A balance-sheet field with no rate shows what was typed, in its own currency, and saves only an edit.
- **No partial totals in report documents, the balance sheet export and trends**: a generated template report and the balance sheet XLSX/PDF print a dash for every figure that needs a missing rate and name the currencies; `GET /dashboard/trends` (read by the assistant's prompts and MCP `get_trends`) answers null totals and empty lists.
- **Dashboard without a rate**: Recent transactions shows a dash instead of 0 for an unrated row, the balances card dashes its group figures, and the net worth card draws no line, high or asset classes.
- **Exchange rates in Settings** also list currencies held only in accounts, balance values, bills, subscriptions, budgets, goals, holdings or crypto (USD), so each can be given a rate there.
- **Settings → Data → Time zone**: pick the zone your workspace's days are cut in (a searchable list with each zone's offset), or leave it on the owner's. "Today", the end of the month and the day a rate is taken from follow it. Owners and admins change it; a zone that is not an IANA region (an offset such as `+01:00`, an abbreviation such as `EST`) is refused, and `timeZone: null` on `PATCH /workspaces/:id` clears it.
- **Habits count "today" on the workspace calendar**, not the server's: a workspace ahead of UTC no longer shows the previous month for the first hours of a new one.
- **Unknown-total messages say what to do.** Every note that names the currencies with no rate (tax threshold, tax year, VAT return, DATEV, balance sheet, holdings and metals) now carries a "Set a rate" link to the exchange-rate settings; the VAT return and cash-flow notes name the earliest day the rate must cover. A refused DATEV download (HTTP 422) now shows its message with the currencies instead of "Request failed with status code 422".
- **A credit note over invoices priced in different units** (whole yen against hundredths) now says so (`CREDIT_NOTE_MIXED_PRICING`) instead of repeating the "one currency" message. In all 35 languages.
- **Top spenders:** rows typed in by hand are headed "Entered by hand" in the reader's language, not the English "Unknown". In all 35 languages.
- **Storage precision (plan D)**: tax rates keep four decimals (8.255 % is stored as typed); exchange rates, manual ones included, and the rate on a statement row keep twelve (0.000012345); balance-sheet values and data entries in a three-decimal currency (KWD, BHD, OMR) are kept to the fils instead of cents; a transaction now records the currency of its foreign amount when the statement names it (Fio, Czech Raiffeisenbank and UniCredit, Hapoalim) and reads as unknown (empty) otherwise. Five migrations, none rewrites a stored amount; invoices stay at two decimals. The ledger now converts a foreign line at the same unrounded rate as the reports and records it to twelve decimals (`journal_lines.fx_rate` widened to match; booked lines are not touched by the upgrade), so a rate such as 0.000012345678 no longer gives a base amount that disagrees with the reports; splitting and merging a transaction keep the foreign amount to its own currency's decimals (a KWD amount keeps its fils). Upgrade note: the retypes take ACCESS EXCLUSIVE locks (reads and writes wait): `transactions` is rewritten once (exchange rate and crypto fee together), `journal_lines` once (on generated tables of 2 million rows, on a busy machine: 47 seconds for `transactions` and 26 for `journal_lines`; not measured on real data); the down of the exchange-rate migration fails loudly, changing nothing, on a stored transaction rate of 1,000,000 or more, and the down of the ledger one on a booked rate under 5e-9.
- **The workspace's day, in more places**: a filed VAT return's document dates the filing, and `TODAY()` in a custom table answers, on the workspace's calendar instead of UTC's.
- **Days written without a time zone keep their day**: date fields of a statement and a table cell, the "last seen" day of a payee, a scanned receipt's date and the default start of the top-categories range are no longer a day off on a server or browser away from UTC.
- **Days on a server that is not on UTC**: a picked dashboard date, the 90-day cash-flow weeks, Excel date cells stored as serial numbers, a subscription's next charge date and the date a failed statement check names are no longer a day (or a week) off.
- **A currency sign names no currency on a statement**: Hapoalim's printed `$`, `€` or `£` no longer becomes USD, EUR or GBP; a foreign amount is stored with its currency only when the file prints the ISO code (as the Czech Fio, Raiffeisenbank and UniCredit parsers already did), and reads as unknown otherwise.
- **Rates for "today" follow the workspace's time zone**: goal limits, subscriptions and other rate lookups without a date ask for the workspace's day, not UTC's; a day the provider has not published yet uses the last rate and makes no request.
- **Top tags are summed by the server too** (`groupBy=tag`): a row with two tags is in both tag rows and counted once in the total; a row with no tag is left out. A currency with no rate blocks the table only when a tagged row is in it.
- **Top categories, payees and spenders are summed by the server** (`GET /reports/top-leaderboard`): the rows the reports count, each at its own day's rate, refunds subtracted, private rows left out. A currency with no rate gives no total and names the currency instead of a partial sum.
- **Top tables: the change against the previous period** now compares with the period of the same length right before it (as the reports do), and shows nothing when that period has no rate for one of its currencies. While a table loads it shows nothing, never the previous month's, tab's or type's figures.

#### Bank sync through your own SimpleFIN account (2026-10-01)

- **Integrations → Bank sync via SimpleFIN**: paste the setup token from your own SimpleFIN Bridge
  account; Lumio exchanges it once (`POST /integrations/simplefin/connect`), keeps the access
  credential encrypted, lists the accounts and pulls them (`POST /integrations/simplefin/sync`) on
  demand or every six hours. Per-account *Pull* switch and target wallet
  (`POST /integrations/simplefin/settings`), *Refresh accounts*, disconnect deletes the credential.
- Each pull becomes an **OFX statement through the regular import**: dedupe, rules, review inbox
  and audit are the same as for an uploaded file. Provider transaction ids are document numbers, so
  nothing is imported twice; the first pull covers 90 days, later ones overlap by a week; pending
  rows wait until they post. A rejected credential flips the integration to *Needs a new token*.
- README positioning: Lumio holds no bank integration of its own; you may connect your own
  provider account. Enable Banking is not wired (needs an application registered with them).

#### Multi-currency: no silent 1.0, manual rates (2026-10-01)

- A missing exchange rate is now said out loud: `GET /exchange-rates` answers `missing: true`, the
  dashboard snapshot lists `missingRates` and shows a banner, Settings → Data → **Exchange rates**
  lists every currency in the workspace's rows with the rate used (or "no rate") and a field to
  **set a rate by hand** (`POST /exchange-rates/manual`; it wins over the provider for that day).
- The transaction drawer shows the amount **in the workspace currency** with the rate and its date,
  or that no rate exists and the row counts at face value in totals.

#### Import formats: OFX/QFX, QIF, camt.053, MT940, bank CSV presets, mailbox (2026-10-01)

- **Four more statement formats**: OFX/QFX (SGML and XML), QIF (date order inferred from the whole
  file), ISO 20022 camt.053 and SWIFT MT940 (structured `:86:` details). Recognised by extension and
  content, whatever MIME type the browser sends; a file that only has the extension is refused.
- **CSV presets for 22 bank layouts** (Revolut, Wise, N26, Monzo, Starling, Chase, Bank of America,
  Capital One, American Express, Wells Fargo, PayPal, ING, Rabobank, Sparkasse/DKB, Commerzbank,
  Nordea, Santander, Barclays, HSBC, Lloyds, Tinkoff): matched by the header row, columns mapped
  exactly instead of guessed, signed amounts and card-style charges handled per bank.
- **Forward a statement to the mailbox**: an export attached to an email in the IMAP inbox goes
  through statement import instead of the receipt pile (PDFs stay receipts).

#### Mobile layer: offline entries and web push (2026-10-01)

- **Works without a network**: a service worker caches the app shell and serves an offline page;
  a manual expense or a receipt photo added while offline is kept on the device (IndexedDB) and
  sent as soon as the connection is back, with an idempotency key so a retry cannot double-book.
  A strip at the top shows "Offline" or "N waiting to send" with a *Send now* button.
- **Web push**: a new *Push* column in notification settings and *Push on this device* to subscribe
  the browser or installed app; budget alerts, subscription price changes, "N waiting for review"
  and the rest reach the phone with the app closed. Digests go as one push. Needs VAPID keys on
  the server (`npx web-push generate-vapid-keys` → `WEB_PUSH_VAPID_*`); without them the channel
  says it is off. Dead subscriptions are dropped on the next send.
- **Home-screen shortcuts**: *Add expense* and *Scan receipt* on a long-press of the app icon.

#### Small-business pack (2026-10-01)

- **Bank reconciliation** (`/statements/reconcile`, linked from Payables): open bills and
  receivables next to the bank rows that look like their payment (same amount and currency, the
  vendor in the row's text, a date near the due date), one row per bill, confidence shown. *Confirm*
  links the row and settles the bill through the existing mark-as-paid path.
- **AR/AP ageing**: open amounts per direction in current / 1–30 / 31–60 / 61–90 / 90+ days past
  due, with the largest counterparties.
- **Duplicate bills**: open bills with the same counterparty, amount and currency due within a week.
- **Dunning reminders**: *Send reminder* on a sent or overdue invoice emails the client (EN/RU) and
  counts it on the invoice; needs SMTP and a client email, and says so otherwise.
- **Owners report** for business subscriptions: every active subscription with owner, monthly cost in
  the workspace currency, next charge and last review, totals per owner, CSV download
  (`GET /subscriptions/business-report?format=csv`).

#### MCP and AI as a trusted agent (2026-10-01)

- **Scoped API keys**: a key names what it may do (the same strings as the permissions the routes
  check), with *Read only* / *Read and write* / hand-picked presets in the MCP panel. A key is never
  wider than its owner's role; managing keys, people, workspace settings or integrations is never
  granted to a key. `GET /api-keys/scopes`; new keys require `scopes`. Keys made before scopes keep
  their owner's full reach (`scopes: null`).
- **Every agent write is on the record and undoable**: requests authenticated with an API key are
  audited as the actor *Integration* with the key's name and prefix; the in-app assistant's writes
  carry `X-Lumio-Actor: ai-chat` and are audited as the new actor *AI assistant*. Both record whom
  they acted for and are undoable wherever rollback knows the entity. The activity log filters by
  *AI assistant*.
- The assistant is told that every number in a reply comes from a tool result, never from an estimate.
- Docs: *MCP and API keys* (Claude Code / Claude Desktop setup, scopes) and *Security posture*
  (threat model, what is encrypted, what leaves the server and when, how to switch AI off entirely).

#### Reports: cash-flow map (2026-10-01)

- **Cash flow** tab on the reports page: a Sankey of income sources → income → categories →
  subcategories, a treemap of spending by size (click a category for its subcategories), and a
  by-category table with the period before and the change.
- Period presets or custom dates, a **"compare with the period before"** switch, an **"include
  transfers and investments"** switch (off by default: they are not spending), category chips
  with All / None, and a CSV export of the table.
- `GET /reports/cash-flow-map?dateFrom&dateTo&compare&includeTransfers&categories&format=csv`.

#### Investments v1 (2026-10-01)

- **Investment and retirement accounts** under the balance sheet's Investments section, with
  holdings entered by hand (ticker, class, quantity, price). The account's value is written as
  today's balance snapshot on every change, so the balance sheet and net worth read the same number.
- **Prices by ticker** from Stooq (free, no key; `AAPL` → `AAPL.US`, `VWCE.DE`), crypto from
  CoinGecko; cached fifteen minutes, egress-guarded. A price that cannot be fetched is simply kept.
- **Contributions count as transfers**: "Mark as a contribution" on an expense in the transaction
  drawer turns it into a one-leg transfer of kind `investment`. It leaves every spending aggregate;
  the account shows contributed, value and gain.
- **Net worth**: ranges 1M / 3M / 6M / 1Y / 3Y / 5Y / All, the all-time high with its date, and an
  allocation by asset class (stocks, ETFs, funds, bonds, crypto, cash, real estate, other).
- Endpoints under `/investments` (accounts, holdings, `refresh-prices`, `contributions`).

#### Cash-flow forecast (2026-10-01)

- **`/forecast`**: the balance 30, 90 or 365 days ahead, day by day, from unpaid bills, active
  subscriptions, sent invoices, dated goals (what each needs per month), paydays detected from
  history and the everyday spending average of the last three months. The low point and its day,
  the first day the balance goes negative, the closing balance.
- **Safe to spend** until the next payday (committed items only, never below zero) for a home
  workspace; **runway** in months at the current burn for a business one.
- **Scenarios**: untick any item ("what if I cancel Netflix"), scale income (50–150%) and spending
  (50–150%). `GET /forecast?days=&exclude=&incomeFactor=&expenseFactor=`.
- The dashboard's cash runway card now opens the forecast.

#### Workspace profile: Home or Business (2026-10-01)

- A workspace now says what it is for. **Home** hides invoices, the ledger, the tax declaration and
  custom tables from the menu (and from the welcome tutorial); nothing is deleted and every page
  still opens by link. **Business** is the default and is how every workspace behaved before.
- Chosen when creating a workspace (first step) and changed any time in Settings → Data →
  Workspace profile (`PATCH /workspaces/:id { profile }`, stored in `settings.profile`).

#### Budget mechanics (2026-10-01)

- **Rollover**: a budget now says what happens to unspent money. *Resets* is the old behaviour;
  *Carries over* moves leftover and overspend whole into the next period (the envelope for
  irregular costs); *Refills to the limit* tops the budget back up but never above it, and still
  deducts an overspend. The card shows the amount available this period and what was carried in.
- **Parent-category budgets**: a budget on "Food" counts "Groceries" and "Restaurants" too, and
  a spend in a subcategory is checked against every budget up the tree.
- **"What would this do"** under the category field of a manual expense: which budgets it pushes over
  (and by how much), and whether it takes the default account below zero. Advice, never a gate
  (`GET /budgets/impact`).

#### Subscriptions 2.0 (2026-10-01)

- **Price change with the yearly effect**: when the last two charges of a known subscription settle
  on a new price (more than 5% off the old one), the row is flagged, the delta per charge and per
  year is shown on the card, and the workspace gets a notification saying both numbers. A change is
  announced once; "Keep" clears the flag.
- **Possible duplicates**: two active or detected rows of one service (same domain, or the same
  name without plan words such as Premium/Basic) are grouped under `GET /subscriptions/duplicates`,
  counted on the page and marked on the row.
- **Cost per use**: a "Used it" tap on the card counts a use; the card then shows the price per use
  since the first tap, so "is Netflix worth it" has a number.
- **Set aside for annual and quarterly bills**: the card offers the monthly amount that covers the
  next charge by its date; one tap creates a savings goal linked to the subscription
  (`POST /subscriptions/:id/sinking-fund`, idempotent; `GET /subscriptions/sinking-funds` lists them).
- **Bills and invoices in the charge calendar**: open payables appear next to subscriptions with a
  "bill" label; sent invoices appear as money coming in and stay out of the month totals.
- **Switch for "is this a subscription?" prompts** in Settings → Notifications (`subscriptionPrompts`).

#### Telegram inbound (2026-10-01)

- **Send the bot a photo of a receipt** (or an image as a file): it goes through the same scan
  pipeline as the in-app camera, lands in the review inbox, and the bot answers with the vendor,
  the amount and a delete button. PDFs still go to statement import.
- **Type an expense**: "coffee 4.50", "taxi 15 EUR", "taxi 1500 KZT" books a manual expense dated
  today, unreviewed and uncategorised on purpose, so the category is picked in the review inbox.
  The reply carries a delete button. `/help` explains both.

#### Receipts meet bank rows (2026-10-01)

- **Receipt → transaction match:** after parsing, a receipt is matched to the bank row it documents
  (same money, same direction, within three days, the name agrees; exactly one plausible row) or to
  the several charges of one order (Amazon bills per shipment). Approving attaches the receipt to
  that row and copies its image as a transaction attachment instead of booking the expense a second
  time; `POST /receipts/:id/approve` takes `{transactionId}` to pick another row or `null` to book
  a new one, `GET /receipts/:id/transaction-matches` lists the candidates.
- **Split by line items:** `GET /receipts/:id/split-suggestion` categorises each line (keywords,
  then the model) and groups them into parts that add up to the transaction; `POST /receipts/:id/split`
  applies it through the ordinary split. Line categories are remembered on the receipt.
- **Receipts in the email body:** order confirmations without an attachment now get their line items
  (and a total when the amount scan found none) from the stripped text, and a `YYYY-MM-DD` date
  instead of the raw header.

#### Review inbox (2026-10-01)

- **One queue for everything that needs a decision** at `/review` (`GET /review-inbox`,
  `GET /review-inbox/counts`): transactions nobody categorised or the model categorised, receipts
  without an amount, suspected duplicates, detected subscriptions. Read from the existing rows,
  so an item leaves the queue the moment it is resolved anywhere.
- Keyboard-first on desktop (`j`/`k`, `x`, `a`, `c`, `Esc`), group by payee with one-click group
  selection, a date range for "everything from the trip → Vacation", approve with a category or as
  is (`POST /review-inbox/transactions/approve`, which records a manual pick and learns from it),
  keep or confirm a duplicate (`POST /review-inbox/duplicates/:id/resolve`), approve receipts,
  confirm or dismiss subscriptions. On mobile, swipe right approves and left skips.
- Settings → Processing: "Trust AI picks" keeps the model's categories out of the queue.
- A weekly notification "N items are waiting for review" (Monday morning, through the existing
  "uncategorised items" preference and digest mode).

#### Data you can trust: transfers, reimbursements, category provenance (2026-10-01)

- **Transfers between your own accounts** are paired automatically after every statement import
  (same money, different account, within three days, exactly one counterpart) and by hand
  (`POST /transactions/:id/link-transfer`, `unlink-transfer`, `transfer-candidates`,
  `POST /transactions/transfers/detect`). Paired rows keep their direction but no longer count as
  spend or income anywhere: dashboard, reports, budgets, goals, insights, subscriptions, tax drafts.
  The list filter `type=transfer` shows them; unlinked pairs are never re-paired automatically.
- **Reimbursements:** an incoming row can be linked to the expense it pays back
  (`link-reimbursement`, `unlink-reimbursement`, `reimbursement-candidates`). A full repayment
  becomes a `reimbursement` pair and leaves the aggregates; a partial one keeps the link and still
  counts gross.
- **Category provenance:** every transaction records which step set its category (`manual`, `rule`,
  `keyword`, `learned`, `history`, `ai`, `default`) and why (the rule name, the learned payee, the
  keyword, the model's confidence). The details drawer shows it. The order is fixed and stated in
  Settings → Processing: your pick → rules → keywords → your corrections → payee history → AI →
  "Uncategorised". A hand-picked category is sticky and bulk re-classification skips it.
- **Switches** in Settings → Processing: AI categorisation (off means no model calls and no reuse of
  what the model taught), AI merchant names, and learning from corrections.
- **Learning guard:** one correction does not replace a payee's established category; the second
  one does, and what you taught outranks what the model taught at any confidence.

### Changed

- **With rounding off, the dashboard prints a dinar amount (KWD, BHD, OMR) with its three decimals**, as the other pages do.
- **A holdings report prints each price's day on the workspace calendar**, not UTC's: a price taken late in the evening ahead of UTC now shows the day the workspace had.
- **A tax return in a three-decimal currency (KWD, BHD, OMR) prints its figures with all three decimals**; they were cut to two.
- **Turning a custom table into a statement rounds half a cent up** (0.015 becomes 0.02), as the rest of the app does.

- New invoices and credit notes in a zero-decimal currency (JPY, KRW, VND and the like) are priced,
  totalled and printed in whole units (pricing version 3, #1216): the PDF, the e-mail, the public
  page and the invoice form show the figure that was counted. Invoices and credit notes issued
  before this keep their numbers and print as they did; nothing stored is rewritten.
  One credit note cannot cover yen invoices of whole and of hundredth units; it is refused with the
  "one currency" message.
- A transaction with no currency is now answered in the workspace's currency by the transactions
  list, the single-row answer and the statement page (API keys and MCP see the code filled in; other
  endpoints still return it empty, and the stored row is unchanged).
- A scanned receipt keeps the currency code it was scanned with, even when it is not a currency
  (such a row shows as unknown, with no total). Before, it was saved in the workspace's currency.

- Cross-statement duplicate detection no longer matches rows from two different accounts: the same
  coffee on two cards is two coffees. Overlapping re-imports of one account are still caught.
- The AI result is applied only where rules, keywords and your corrections found nothing; the
  statement import and the custom-table conversion now agree on that order.

#### One counting rule for money on every screen (2026-12-07)

- **Subscriptions: the rest.** Month status (`paidAmount`, `unpaidAmount`, each item's `amount`), the charge calendar
  (`monthTotals`, each cell of `amounts`) and the business report (`monthlyCost`, `totalMonthlyCost`) are `null` where a
  currency has no rate (they counted it at face value, or a past month left it out). The summary, month status and
  calendar also answer `missing: [{ currency, firstDay }]`. The summary's `realizedAnnualSavings` is now converted from
  the subscription's currency. The business-report CSV still prints the face value with its own code.
- **Bills and invoices summary.** `GET /payables/summary` figures (`toPay`, `overdue`, `dueThisWeek`, `paidThisMonth`,
  `paidTotal`, `unbookedTotal`) are `null` when a bill is in a currency with no rate (they counted it at face value) and the
  answer adds `missing: [{ currency, firstDay }]`. The cards show a dash.
- **Forecast.** When a currency has no rate, `GET /forecast` is unknown instead of counted at face value: the opening and
  closing balance, totals, lowest balance, safe to spend and monthly figures are `null`, `days` and `events` are empty, and
  `missingRates` names the currencies. The dashboard tile shows a dash.
- **Habits.** A habit's `thisMonth`, `averageMonth` and each entry of `months` are `null` when a row in that month (or in the
  twelve behind the average) is in a currency with no rate; they left it out and summed the rest. Cards show a dash.
- **Crypto without a USD rate.** With no USD rate to the workspace currency, `GET /crypto/summary` no longer shows USD
  prices as if they were in it: each holding's `price` and `value` and the `portfolioValue` are `null` (so are `unrealized`
  and its percent), and `missing` names USD. The daily portfolio snapshot is skipped, history days from a USD snapshot with
  no rate are `null`, and the returns page leaves the crypto line out with a `missing_fx` flag (`crypto_face_value` is no
  longer sent).
- **All transactions overview.** `GET /transactions/overview` answers `missing`: currencies with no rate on a row's day,
  whose rows are left out of the pies; the page names them above the pies.
- **Commitments.** `GET /dashboard/commitments` leaves a bill or subscription in a currency with no rate out of its figures
  (it counted them at face value) and answers `missingRates`.
- **Paycheck plan.** `GET /forecast/paychecks` answers no `periods` when a currency it converted has no rate (it counted
  it 1:1); `rates` names it with `rate: null`.
- **Investment accounts and reconciliation.** An investment account's `value` is `null` while a holding has no rate (the gain
  already was). `GET /reconciliation` ageing buckets, totals and top vendors, and each open item's `amountInWorkspace`, are
  `null` where a bill's currency has no rate (they counted it as 0).
- **Insights.** An advice card that would add a figure in a currency with no rate is left out (a category with such a
  row gives no trend) instead of counting it as 0.
- **Exchange-rate endpoints.** `GET /exchange-rates` and `POST /exchange-rates/convert` answer `rate: null` (and
  `converted: null`) with `missing: true` when a pair has no rate, instead of `1`. API-key and MCP clients that read `rate`
  without checking `missing` must handle null.
- **Returns sources.** `GET /investments/returns` rows of an account with an unrated holding have `endValue` and `gain`
  `null` (they showed 0 and a loss).
- **Goals that follow an account with no rate.** `GET /goals` answers `currentAmount`, `remaining` and `percent` `null`
  (and `isReached: false`) when the followed account's currency has no rate to the goal's, instead of 0. Forecast skips
  such a goal; the bot and assistant say the progress is unknown.
- **Commitments.** `GET /dashboard/commitments` answers `openingBalance`, `totalCommitted`, `unscheduledCommitted`, `lowestBalance`,
  `lowestBalanceDate` `null` and an empty `days` while `missingRates` names a currency; `items` lists what could be converted.
- **Accounts, top lists and the payee comparison.** An account with a row in a currency that has no rate has no balance (a dash,
  naming the currency) instead of a smaller figure; the accounts summary, the dashboard balance, the balance chart and the
  running balance follow. The Top categories, merchants and spenders tabs and the payee comparison show only the currencies to
  rate while the period on screen has a row without a rate.
- **`POST /exchange-rates/convert` rounds.** `converted` is now rounded once per row in the target currency's digits (it was the
  raw product). A client that sends an amount of 1 to read a rate should read `rate`, not `converted`.
- **Top spenders also subtract refunds**, and a day with only refunds shows as negative spending. The Top bar charts compare rows
  in the workspace currency (they sorted by face value across currencies) and show no bars while a currency has no rate.
- **Top spenders counts the same rows as Top categories.** Rows typed in by hand (no statement) now count, under a heading of
  their own, and a row with an approved receipt counts from the bank row, not from the receipt.
- **One money formatter** in the transaction table, its detail drawer helpers and the analytics helpers: amounts show the currency's
  own decimals (yen without cents, dinar with three) where the analytics helpers showed two for every currency.
- **Top tables sort by what a row is worth in the workspace currency**, not by its face value across currencies, and an
  unlinked receipt that is money in counts as income in payees and spenders too, as in categories.
- **A metal sale whose cost was entered in a currency with no rate** makes the realized result unknown (a cost that
  was never entered is still left out), and the pay-period plan names the currency a tax reserve lacks.
- **The tax reserve is a dash while a row has no rate.** VAT, the share of earnings, what was carried over, payments
  and the total to hold back are all unknown (not the part that could be converted), the page names the currency,
  and the forecast's safe-to-spend and the pay-period plan are unknown too instead of too generous.
- **Custom-table totals, `SUM`/`SUMIF`/`AVERAGEIF` and `RUNNING_SUM` over money are a dash while one currency has no
  rate**, and name it, instead of the sum of the rest; the export writes "no rate for X" in the cell. Known gap: a
  formula that adds such an unknown total to another term still reads it as 0.
- **The balance sheet prints the currency's own digits**: a dinar balance shows its third digit (12.346) in the sheet,
  the totals, the spreadsheet, the PDF and the input, and a yen balance none (the input keeps a yen's stored hundredths).
  A saved snapshot still keeps two decimals until the column is widened.
- **A row with no currency is in the workspace's currency everywhere**: the transaction list, the overview, goals,
  the forecast, subscriptions, investments, imports, data-entry tables, the VAT return, the DATEV export and the tax pack no longer
  read it as a fixed USD, EUR or KZT, or as the installation default. A subscription created through the API
  without a currency now gets the workspace currency, not USD.
  Only an empty currency is read that way: a code that is not a currency (such as "USDT") stays itself, has no rate, and
  shows as a dash, and the DATEV export refuses it.
- **Amounts print in their own currency's digits** in the Top charts, the payables list and the table preview: a dinar
  keeps its third digit and a yen has none. The converted CSV and the pay-period balances keep the stored digits
  (a dinar's third digit, a yen's hundredths) so a file read back adds up. A bank-sync balance drift in a dinar
  account is kept to three digits.
- **The net-worth milestone date is counted on the reader's own calendar day**, not Greenwich's.
- **Metal sales with no rate leave the realized result unknown** on the card and the summary (a dash), and
  investment returns say a rate is missing instead of blaming the cost; a custom-table total with one unrated
  currency is a dash that names it, in summaries too.
- **No rate, no chart either.** While a row has no rate, "Where the money went", the spend-flow and dashboard flow charts,
  the cash-flow calendar, the account-balance total, the balance-sheet lines, and a category's or tag's breakdowns show
  unknown instead of figures worked out without that row. `GET /reports/cash-flow-map` answers `transfers: null` and an
  empty `sankey` and `treemap`; `GET /tags/:id/summary` answers a `null` amount for such a month.
- **"Set a rate" lands on the day that lacks one.** The link carries the day, and the manual-rate form has a date field:
  the linked day, else the earliest day without a rate, else today. `GET /exchange-rates/coverage` answers `today` and each
  currency's `firstMissingDay`, and lists a currency with only old rows while one of them has no rate.
- **An expense added by hand is headed "Entered by hand"** in Top spenders, not "other", and its source reads "Manual"
  unless a file is attached. `GET /reports/top-leaderboard` can answer `sourceChannel: manual`.
- **The time zone picked in the dark theme is readable** in the Settings drawer.
- **No rate, no total, in three more places.** A metal sale in a currency with no rate on the day sold shows its
  proceeds as unknown (not 0, which read as a loss of the whole cost); a custom-table column that mixes currencies
  gives no converted total while one of them has no rate, and names it; sending an invoice or a credit note into a
  currency with no ledger rate answers a clear 422 instead of a server error.
- **Typed amounts have one reading.** `1,5` and `1.234,56` are read the same on every form that adopted the parser (the row
  editor, the budget notice). `5,000` and `1,234` are refused as ambiguous and the field is marked, instead of being read as 5 or 1.234.
- **The invoice form's totals come from the server's pricing function** (the money core). A half cent of tax on a negative line
  now rounds away from zero in the preview, as the saved invoice does.
- **Top categories and payees subtract refunds.** Money back on a spending category lowers it (a negative spending row) instead
  of showing as income, as the reports count it. `GET /transactions` names the `type` of a row's category.
- **Top tabs.** Top categories, merchants and spenders no longer multiply amounts by rates in the browser: the server converts
  and rounds each row once, as the reports do, and the tabs add the answers up.
- **Planner, pre-spend check, balance check, loans and goals.** The paycheck plan has no periods, the pre-spend check shows no
  balance, the balance check cannot match, a loan has no actual line and a goal account is unknown while an account has a row
  in a currency with no rate on its day.
- **Stoic habits.** Income-drop, savings and generosity reflections are skipped while the month's income or spending left a
  currency with no rate out.
- **Stoic balance and reflections.** `GET /budgets/stoic-balance` answers `missing` (currencies with no rate); the page shows the
  currencies to rate instead of shares built from a part of the money, and the Stoic reflections, the reserve, the
  subscriptions share and the idle-cash advice stay silent until the rate is set.
- **Goal detail.** `GET /goals/:id/flow` answers `goal.currentAmount` and `goal.remaining` `null` for a goal following an
  account with no rate. The paycheck plan is unknown too when a receivable, a goal instalment or the tax reserve is in a
  currency with no rate.
- **Goal plans follow a followed account.** A goal that follows an account in a currency with no rate to the goal's gets
  status `unknown`.
- **Spend flow nodes follow.** A category or merchant node holding spending in a currency with no rate carries
  `incomplete: true` and the chart shows a dash for it.
- **Cash flow map categories follow.** A category or subcategory holding spending in a currency with no rate comes back with
  `incomplete: true` (a category made only of such rows is listed with 0), and the table shows a dash instead of the part
  that has a rate.
- **Top categories rows follow.** In `/reports/top-categories` a category, bank or counterparty entry holding spending in a
  currency with no rate has `amount: null`, and every `percentage` is `null` while the total is unknown.
- **Goal flow follows.** A goal's flow answers `null` for a budget's actual, planned and share, and for the three totals,
  while spending or a limit is in a currency with no rate; `missing` names it. The goal page shows dashes, the same as
  the budget card.
- **Subscriptions follow.** The summary's monthly cost, 30-day amount and yearly price effect are `null` while a currency
  has no rate (they used to count it at face value); `missingRates` still names it.
- **Goal plans follow.** With a currency that has no rate (the goal's, a budget's, an income day) the plan's status is
  `unknown` and its money figures are `null`, with `missing` naming what to add; the Stoic advice skips such a goal.
- **Goal cost lines follow.** A goal's cost-line totals (estimate, committed, paid, outstanding, unallocated) and the
  plan's estimated figures are `null` while a line is in a currency with no rate; `missing` names it.
- **Budgets follow.** A budget with a row that has no rate shows a dash for spent, used and left (and the carry from
  a past period with such a row is unknown); `missing` names the currency and the day a manual rate must cover.
  No alert fires and none is claimed for it, so once a rate is added the next budget check (a new or confirmed row) can still fire it. The dashboard's "left to
  spend", the impact notice on a new expense and the custom-table budgets source say unknown too.
- **Spend flow follows.** Its total is `null` while a row has no rate, and the answer lists `missing`
  (currency and the day a rate must start).
- **Payees follow.** A payee with a row that has no rate shows a dash for its amount on the Payees page; the page
  total, the payee card's year and average, and the dashboard's top payees show a dash too, and a month with such a
  row is a gap in its bars.
- **Category and tag pages follow.** A category page shows a gap for a month that holds a row with no rate, and
  a dash for this month, the average and the year when those figures need it; a tag page shows a dash for spent,
  received and net. A manual rate for the row's day brings them back.
- **Reports follow too.** The monthly report (its month, the month before and the change between them), the
  statements summary and the top-categories report return `null` money totals while a currency in their rows has
  no rate, and the Telegram monthly message shows a dash. Row counts stay.
- **Balances follow: no rate, no total.** Net worth (current, change, assets, liabilities), the balance sheet's
  totals and difference, the accounts summary and the dashboard's balance show a dash while an account's currency
  has no rate, instead of a total that left it out; the accounts still list each currency to fix. Exports and the
  Telegram net-worth line say the same. In the API those fields are `null`. A balance still counts at a first
  quote carried back to earlier days.
- **Dashboard flows follow the same rule.** The month's income, spending, net and the bills still to pay show a dash
  while a currency in them has no rate, instead of a total that left it out. In the API, `income30d`, `expense30d`,
  `netFlow30d`, `totalPayable` and `totalOverdue` can be `null`; `totalBalance` follows with the balance sheet.
- **No rate, no total (cash-flow map first).** When a currency has no exchange rate for one of its days,
  the cash-flow map used to add up what it could and name the currency below. It now shows a dash for
  income, spending and net instead of a partial sum, names the currencies, and links to where a rate is
  added. In the API, `income.total`, `expense.total`, `net` and `previous.*` are `null` and `missing`
  lists each currency with the earliest day a manual rate must cover. Other screens follow one by one.
- **A refund lowers spending everywhere.** Money back into an expense category (a returned jacket) used to
  count as income unless you ticked "Refunds reduce their category" in Reports. It now lowers its category
  on every screen (reports, dashboard, category and payee pages, goals, budgets, habits, tags, insights)
  and the switch is gone, so Food reads the same on each. The `netRefunds` query parameter is still
  accepted and ignored. Past months with refunds now show less spending and less income.
- **Past figures can move by a cent or two.** The reports, the dashboard, the category page, the payee pages, goals, the insights, budgets, habits and tags now
  convert each transaction at its own day's rate, round it half away from zero in its currency's own
  units, and only then add the rows up. A month that read 18.55 on one screen and 18.54
  on another now reads 18.57 on both; a refund mirrors its charge. Issued invoices and filed tax returns
  do not change.
- **Invoices and credit notes remember how they were priced** (`pricing_version`). Everything issued so
  far stays version 1 and prints exactly as before; documents made from now on round a half cent of
  tax away from zero. Today an invoice cannot net below zero (prices and quantities are not
  negative), so the two versions agree on every document that can be made; the version is there so a
  later change cannot reprice an issued one.
- **Tag pages and habits** counted a foreign-currency day at today's rate; they now use each
  transaction's own day rate, as Reports' By tag does, so past figures in a non-base currency can move by
  more than a cent.
- Income and spending figures read one amount for a row: its credit (income) or debit (anything else),
  the `amount` column only when the row has no such side. A row with no `amount` is no longer left out,
  and one whose `amount` differs from its debit counts its debit.
- The cash flow map, spend flow, the top categories report, the dashboard and the category page agree
  for the same period; a refund into a spending category shows as income under that category.

### Removed

#### Income tax declaration moves to the paid edition (2026-11-15)

- The year-end income tax declaration (`/tax-declaration`, `/income-tax/*`, the DE/ES/PL form packs
  and the filing calendar) leaves the open-source app and continues, with yearly updates, in the
  paid edition. The last release that has it is v2.0.0.
- Your data stays: the `income_tax_*` tables and their migrations are untouched.
- Onboarding no longer asks how you file; the tax step sets the country only.
- Tax deadlines list VAT returns; another return joins through `TAX_DEADLINE_SOURCE`.
- Extension points for a paid build: `backend/src/extensions.ts`,
  `packages/contracts/src/extensions.ts` and `frontend/app/extensions/nav-items.ts`.

### Fixed

- **Invoices keep the figures typed.** A recurring invoice made before whole-yen pricing keeps its older pricing in every copy it generates (3 x 333.33 stays 999.99, not 1000). A line price with more than two decimals (KWD 1.234, USD 1.2345) is refused instead of being cut to 1.23. The time-zone pickers always offer UTC.
- A row with no currency is answered in the workspace's currency by the receipt match picker and by the MCP `get_statement` tool (it was an empty code); a code that is not a currency stays as it is. The received e-invoice panel on a receipt prints its amounts with the shared money formatter in the document's currency, so a yen invoice shows no decimals.
- The tax page prints each currency in its own digits: a Kuwaiti dinar amount shows its thousandths, a yen amount no decimals. Issued documents (the invoice PDF and the public invoice page) keep two decimals for every currency, so they read the same as the file already sent; the received e-invoice panel on a receipt prints each currency in its own digits.
- A saved statement row with no currency is in the workspace's currency (it was the installation default); a code that is not a currency stays as it is. The workspace export file says the same.
- The suggestion of the bank row a receipt documents (and the category it lends a statement row) reads the workspace's currency strictly: when the workspace cannot be read, the receipt gets no suggestion instead of one made in the installation default currency. The manual picker still shows every candidate. A receipt with no currency is shown in the workspace's currency on its page,, and the picker and the suggestion show a code that is not a currency exactly as it was scanned, as the row answers do.
- A new yen invoice, written as an XRechnung or a Peppol document, states its amounts in whole yen (`1100`); EN 16931 allows up to two decimals, so both are valid, and invoices issued earlier keep `1100.00`.
- A new yen invoice refuses a line whose quantity times price is not a whole yen (3 x 333.33), naming the line, instead of rounding it behind the figures typed; the same check runs when a draft is switched to yen. One credit note refuses invoices issued under different rounding (before and after the money core, or whole yen against hundredths) instead of pricing all of them by the first one. The credit note dialog rounds a typed yen amount the way a new yen note is priced.
- The "Receipts" tile of the Top tables shows the part of the total that a receipt documents (it was always 0), at the same rates as the total.
- A Top drill-down shows a busy placeholder while its operations load, not "No operations".

- "Today" on the server follows the workspace time zone, not UTC, everywhere a money figure or a due date depends on it: dashboard, budgets, goals, forecast, subscriptions, payables (overdue and due-soon sweeps judge each workspace on its own day), invoices (ageing, reminders, recurring issue, credit-note date), loans, tax thresholds, reports, insights, crypto, net worth and the day converter fallback. The zone is `settings.timeZone` (an IANA name, set through `PATCH /workspaces/:id` as `timeZone`), falling back to the owner's profile zone, then UTC. An e-mail receipt takes the day from the `Date:` header as the sender wrote it.
- Custom-table formulas treat a total with no figure (a money column where a row has no exchange rate) as unknown, not zero: arithmetic, comparisons, `IF` conditions, nested functions, `IFERROR` and sums over a formula column that holds such a cell all give no figure, with the missing currencies named, instead of reading it as 0 or taking a branch.
- The VAT registration threshold is unknown, not partial, while a counted sale has no exchange rate: turnover and percent show a dash with the currencies named, no alert is raised or cleared from a partial figure, and the DATEV export refuses (422, `TAX_RETURN_MISSING_RATES`) instead of silently leaving those rows out.
- Changing a transaction's category through `PUT /transactions/:id` or `bulk-update` answered with
  the new category but wrote the old one back to the database (TypeORM preferred the loaded
  relation over the changed id). Category, branch and wallet changes now persist.

#### Income tax declaration (2026-09-14)

- **Tax declaration wizard** (`/tax-declaration`, `GET/PUT/POST /income-tax/*`) drafts the annual
  income tax return for the self-employed: disclaimer, profile, category → form-line mapping, data
  check, draft, PDF/XLSX export, finalize and reopen. Only mappings the user confirmed count.
- **Rule packs:** Germany Anlage EÜR (2025–2026), Spain Modelo 100 estimación directa simplificada
  (2025–2026), Poland PIT-36L (2025–2026), PIT-28 and PIT-36 (2025); every other country gets a
  generic annual income and expense summary.
- **Official FX sources** for Poland (NBP table A) and Italy (Banca d'Italia); a missing rate is
  reported as an issue instead of defaulting to 1.
- **Filing information** — form, deadlines, portal and record retention — for 25 EU countries.

#### Receipt locations and self-hosted maps (2026-09-14)

- Receipts get a location from a manual pin, the geocoded merchant address, the photo's EXIF GPS or
  the device position (in-app camera only, after per-device consent); `PATCH/DELETE
  /receipts/:id/location`.
- Optional Compose profiles `maps` (Planetiler + tileserver-gl, four styles) and `geocoder`
  (Nominatim). The backend proxies tiles (`/maps/styles`, `/maps/tiles/...`); the feature stays off
  until `TILESERVER_URL` / `GEOCODER_URL` are set.

#### Account security (2026-09-14)

- Self-service password reset by email (`/auth/forgot-password`, `/auth/reset-password`): single-use
  1-hour tokens, all sessions revoked on reset.
- Email changes take effect only after the confirmation link sent to the new address is opened.

#### Content background (2026-09-14)

- A bundled or uploaded photo behind the app content, with adjustable dimming (Settings → General).

### Changed

#### Cookie sessions and API hardening (2026-09-14)

- **Breaking for API clients:** browsers now authenticate with HttpOnly `access_token` /
  `refresh_token` cookies, and `/auth/login` no longer returns tokens in the body. Scripts can still
  send `Authorization: Bearer` or `X-Api-Key`.
- Double-submit CSRF protection on cookie-authenticated writes (`csrf_token` cookie →
  `x-csrf-token` header).
- The access token lifetime dropped from 30 days (set in `docker-compose.yml` and the JWT module
  default) to **30 minutes**; the refresh token stays at 30 days.
- New settings: `CORS_ORIGINS`, `AUTH_COOKIE_SAMESITE`, `AUTH_COOKIE_DOMAIN`,
  `PASSWORD_RESET_TOKEN_SECRET`, `BCRYPT_ROUNDS`. In production the backend refuses to start without
  a CORS origin.
- helmet security headers, Redis-backed rate limit counters, and an egress guard that blocks
  private and loopback addresses for user-supplied URLs.

#### Self-hosted delivery (2026-09-14)

- CD builds, scans, signs and publishes images on `v*.*.*` tags (or manual runs) and stops there:
  no staging/production environments, no post-deploy smoke check, no `staging` branch triggers.

#### Aurum-style charts (2026-09-13)

- **Cash flow on the Trends tab** is now monthly income/expense bars with a signed net total and an
  All time / 5 years / 12 mo / This year switcher (`?cf=`), backed by the new
  `GET /dashboard/cash-flow?range=` endpoint (whole calendar months, empty months zero-filled).
- **Net worth, category donuts (Overview and Trends) and the ROI projection** moved from ECharts to
  Recharts with the same look: no Y axis or grid, year ticks only across calendar years, first/last
  label row, theme colours via CSS variables.
- Chart design follows [Aurum](https://github.com/ZProger/Aurum) by ZProger; reimplemented, no Aurum
  code included. The goal Sankey, the spend trend forecast and the statements charts stay on ECharts.

### Removed

#### Bundled monitoring and Railway (2026-09-14)

- The Prometheus + Grafana stack: `docker-compose.observability.yml`, `observability/`, and
  `make observability` / `make observability-stop`. `/api/v1/metrics` stays; guard it with
  `METRICS_AUTH_TOKEN` and scrape it with your own collector.
- Railway deployment: `RAILWAY.md`, `railway.json`, its Conftest policy and the docs page.

### Fixed

#### API URL Path in Document Viewer (2025-01-20)

- **Fixed incorrect API URL paths** in `/statements/:id/view` page
  - Added missing `/api/v1/` prefix to statement and transactions fetch requests
  - Previously: `${API_URL}/statements/:id` (404 error)
  - Now: `${API_URL}/api/v1/statements/:id` (works correctly)
  - Impact: Document viewer page now loads data successfully
  - Files changed: `frontend/app/statements/[id]/view/page.tsx`

### Added

#### Transaction Document Viewer (2025-01-XX)

- **New Document View Page** (`/statements/:id/view`)
  - Beautiful, professionally formatted document for viewing bank statements and transactions
  - Optimized for viewing and printing
  - Responsive design for desktop, tablet, and mobile devices
  
- **TransactionDocumentViewer Component**
  - Rich header with gradient background and bank information
  - Summary cards showing: starting balance, income, expenses, ending balance
  - Detailed transaction table with all fields
  - Visual indicators: color-coded borders (green for income, red for expenses)
  - Category chips displayed under transaction purpose
  - Print-optimized styles with color preservation
  
- **Action Panel Features**
  - Back button to return to previous page
  - Edit button to switch to edit mode
  - Print button with browser print dialog integration
  
- **Print Optimization**
  - A4 format with 15mm margins
  - Color preservation (gradients, borders, semantic colors)
  - Smart page breaks (no broken tables/rows)
  - Hidden UI elements (action panel not printed)
  - Optimized fonts and spacing for printing
  
- **Data Formatting**
  - Numbers: localized formatting with thousand separators (e.g., `1 234 567.89 KZT`)
  - Dates: DD.MM.YYYY format (e.g., `27.11.2025`)
  - Currency codes displayed alongside amounts
  
- **Documentation**
  - `DOCUMENT_VIEWER.md` - English technical documentation
  - `PROSMOTR_DOKUMENTA_TRANZAKTSIY.md` (name transliterated) - Russian user guide
  - `TESTING_DOCUMENT_VIEWER.md` - Comprehensive testing guide

### Changed

#### Storage Page Navigation

- **View Button Behavior**
  - Previously: Clicking eye icon (👁️) in Storage navigated to edit page (`/statements/:id/edit`)
  - Now: Clicking eye icon navigates to new document view page (`/statements/:id/view`)
  - Edit page still accessible via "Edit" button in document view or directly from statements list

### Technical Details

#### New Files
- `frontend/app/components/TransactionDocumentViewer.tsx` - Main document viewer component
- `frontend/app/statements/[id]/view/page.tsx` - Document view page wrapper
- `docs/DOCUMENT_VIEWER.md` - English documentation
- `docs/PROSMOTR_DOKUMENTA_TRANZAKTSIY.md` (name transliterated) - Russian documentation
- `docs/TESTING_DOCUMENT_VIEWER.md` - Testing guide

#### Modified Files
- `frontend/app/storage/page.tsx` - Updated `handleView()` navigation target

#### API Endpoints Used
- `GET /api/v1/statements/:id` - Fetch statement data
- `GET /api/v1/statements/:id/transactions` - Fetch transactions list

#### Dependencies
- Material-UI components: Box, Paper, Table, Typography, Chip, etc.
- Material-UI icons: TrendingUp, TrendingDown, AccountBalance, CalendarToday, Receipt
- Next.js navigation: useRouter

#### Browser Support
- Chrome/Edge (recommended for best print quality)
- Firefox
- Safari
- Opera

### Performance

- Fast loading for statements with up to 500 transactions (< 3s)
- Acceptable performance for statements with up to 2000 transactions (< 10s)
- No memory leaks detected in testing
- Smooth scrolling and hover effects

### UX Improvements

- **Visual Clarity**: Color-coded transaction types (green/red)
- **Information Density**: All data visible at once
- **Professional Appearance**: Gradient header, clean layout
- **Easy Navigation**: Clear action buttons
- **Quick Access**: One click from Storage to document view

### Known Limitations

1. Large statements (>5000 transactions) may have performance issues
2. Safari may not preserve gradient colors when printing
3. PDF export only available through browser (no server-side generation yet)
4. Internet Explorer 11 not supported

### Future Enhancements

Planned features:
- [ ] Server-side PDF generation
- [ ] Configurable column visibility
- [ ] Transaction filtering within document
- [ ] Watermark support for printed documents
- [ ] Charts and visualizations
- [ ] Period comparison
- [ ] Multiple document templates
- [ ] Company logo customization

---

## [Previous versions]

(Previous changelog entries would go here)

---

**Note**: This project uses semantic versioning. Version numbers follow the pattern MAJOR.MINOR.PATCH where:
- MAJOR: Incompatible API changes
- MINOR: Backwards-compatible functionality additions
- PATCH: Backwards-compatible bug fixes
