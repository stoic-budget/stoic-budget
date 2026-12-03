# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## 1.0.0 (2026-12-03)


### Features

* **brand:** hourglass logo ([8dca2f7](https://github.com/stoic-budget/stoic-budget/commit/8dca2f77521fa0b6977bd1846bf8fc6d48073e57))
* **brand:** hourglass logo ([e89b353](https://github.com/stoic-budget/stoic-budget/commit/e89b353c5ec271a0deb6382b2c85ee7ba464ec4b))
* **dedupe:** differently worded repeats on uploads; the bank's own id counts ([ba79c28](https://github.com/stoic-budget/stoic-budget/commit/ba79c287df098fb7d18206a6152f801554e0a38b))
* **dedupe:** the bank's own reference settles a cross-statement duplicate ([d989da1](https://github.com/stoic-budget/stoic-budget/commit/d989da19b7bda397dc833912377835880f58d228))
* **dedupe:** uploaded statements look for differently worded repeats ([86e376e](https://github.com/stoic-budget/stoic-budget/commit/86e376e1bee797ab04e954f802ae8a2ff9653ea5))
* find a category icon by search among the whole Lucide set ([67a14f2](https://github.com/stoic-budget/stoic-budget/commit/67a14f2802ac5a2ffbeb8e049165d06e2a70a96e))
* habits beside subscriptions, remembered by payee ([cc46526](https://github.com/stoic-budget/stoic-budget/commit/cc4652616f8d124b5797c5b64068a5588ca46a27))
* **import:** Apple Card and Discover CSV presets; card refunds and payments read as money in ([aa8a53c](https://github.com/stoic-budget/stoic-budget/commit/aa8a53c8db055192002dfd4578a012a6c7fdcdcb))
* **import:** Apple Card and Discover CSV presets; card refunds and payments read as money in ([0e5a9f5](https://github.com/stoic-budget/stoic-budget/commit/0e5a9f5f841ee551190a0a7ba261c934c9837d87))
* **imports:** Revolut broker statements as investment trades ([2640a06](https://github.com/stoic-budget/stoic-budget/commit/2640a06032e7cae91b45c2549d3ac7bebabb6431))
* **net-worth:** calm net worth page, holdings on their own page ([edf218c](https://github.com/stoic-budget/stoic-budget/commit/edf218c808cc640c315add9934b7b4c839b6ec3a))
* **net-worth:** calm net worth page, holdings on their own page ([0080d70](https://github.com/stoic-budget/stoic-budget/commit/0080d70fc4765c3e301f0581ab5a6c4a0db5e762))
* **parsing:** a bank message as it may be kept, its balance and codes hidden ([290defb](https://github.com/stoic-budget/stoic-budget/commit/290defbfd6ef69cdc4ef2ebdc8f16f8486d54de3))
* **parsing:** read a bank's text message into one transaction ([66321a8](https://github.com/stoic-budget/stoic-budget/commit/66321a8d692492a7fe9d565eaac0b3ff64b8c744))
* **parsing:** read a bank's text message into one transaction ([7866dff](https://github.com/stoic-budget/stoic-budget/commit/7866dff1d88f4bf68399ee7a75f9ade046fe7ecf))
* **receipts:** a deleted receipt goes to the trash, every read skips it ([35bafc2](https://github.com/stoic-budget/stoic-budget/commit/35bafc2e242a97ea0732d8ac5bc2c3841f8b3be1))
* **receipts:** a trashed receipt can be claimed by a restore (restoring_at) ([86355e3](https://github.com/stoic-budget/stoic-budget/commit/86355e37131267a58999d30d5d956593a3e1ef5f))
* **receipts:** purge a trashed receipt and the receipt trash screen (3/3) ([b7ba506](https://github.com/stoic-budget/stoic-budget/commit/b7ba5061e192a46be34c5cdeb2967a6ac572ebd0))
* **receipts:** purge a trashed receipt for good, by hand and nightly (backend) ([afac67a](https://github.com/stoic-budget/stoic-budget/commit/afac67aa245bd6d349b5fd8796ab0dc9445e7978))
* **receipts:** receipts in the Trash view, restore notice, purge by hand and nightly, docs ([e992b5a](https://github.com/stoic-budget/stoic-budget/commit/e992b5a60e581a14b9a1d4c095c8fd9b26d057b4))
* **receipts:** restore a receipt from the trash, and list the trash ([215c2b6](https://github.com/stoic-budget/stoic-budget/commit/215c2b6169a5c6c3fb93340565b9be9084540a6f))
* **receipts:** restore keeps the scan's statement and foreign audit ids safe; tests ([6795bfc](https://github.com/stoic-budget/stoic-budget/commit/6795bfcd87f99b5dcec93c1f5c200e40060fa7a1))
* reminders for loan payments through repeating bills ([aa5d5cf](https://github.com/stoic-budget/stoic-budget/commit/aa5d5cfdcaecf7ac9e0c412110377d427efecdbb))
* **sms:** paste a bank's text message into the app ([8d9d18d](https://github.com/stoic-budget/stoic-budget/commit/8d9d18dad492191e4aa0c718b386a5fb7e65c483))
* **sms:** paste a bank's text message into the app ([449a9bf](https://github.com/stoic-budget/stoic-budget/commit/449a9bfd6eff3e31d27d9c21b480f60c9b5cb9ba))
* **statements:** ask which decimal mark a three-decimal file uses, then read it again ([a20b8dc](https://github.com/stoic-budget/stoic-budget/commit/a20b8dce1278560744c4ed05251360523de729e2))
* **statements:** ask which decimal mark a three-decimal file uses, then read it again ([3e94113](https://github.com/stoic-budget/stoic-budget/commit/3e94113698dfe590008d2aa892d9a9d2581016f7)), closes [#1139](https://github.com/stoic-budget/stoic-budget/issues/1139)
* **statements:** book a bank's text message as a row in Review ([b1edf35](https://github.com/stoic-budget/stoic-budget/commit/b1edf357071ea7156773254f574cb5ff31953d2d))
* **tax:** operator command to recompute the VAT of old invoice payments ([c86e6be](https://github.com/stoic-budget/stoic-budget/commit/c86e6bec0d81cea20ba2174a278db7d93cee35bf))
* **tax:** operator command to recompute the VAT of old invoice payments ([fa891c3](https://github.com/stoic-budget/stoic-budget/commit/fa891c32bf51263a2786dc061b9d8abcbdd7500a))
* **telegram:** ask about doubtful duplicates with Yes / No buttons ([16be20d](https://github.com/stoic-budget/stoic-budget/commit/16be20d33063f57142877cff163d49189bbb41bb))
* **telegram:** ask about doubtful duplicates with Yes / No buttons ([f462dc9](https://github.com/stoic-budget/stoic-budget/commit/f462dc9336b4e69f59a82b8f2e3c261927be2119))
* **ui:** fluid layer — spring motion, press feedback, materials ([4a99a71](https://github.com/stoic-budget/stoic-budget/commit/4a99a711a9e5701fbe56f1e8054ccad7773a6d66))
* **ui:** fluid layer — spring motion, press feedback, materials ([e6ee5d5](https://github.com/stoic-budget/stoic-budget/commit/e6ee5d5b81c696a600ea0ceb51a399aa10cd43ef))
* **workspaces:** opt-in removal of remote WebDAV backups when a workspace is deleted ([7f75d15](https://github.com/stoic-budget/stoic-budget/commit/7f75d1509ee6fc7627e4f550ebd39205936eb8cf))
* **workspaces:** optionally remove remote (WebDAV) backups when a workspace is deleted ([4b37211](https://github.com/stoic-budget/stoic-budget/commit/4b3721174f05346890dd12807d834876beafd319)), closes [#1214](https://github.com/stoic-budget/stoic-budget/issues/1214)
* **workspaces:** overview in three sections, grouped business fields, quiet notices ([e940724](https://github.com/stoic-budget/stoic-budget/commit/e9407241b7d35e2e572ec78684d85558d90d877f))
* **workspaces:** settings in three sections, grouped business fields ([feba699](https://github.com/stoic-budget/stoic-budget/commit/feba69967b8e710f2d4275a1aea719b61e244c1f))


### Bug Fixes

* a holding or metal lot with no exchange rate is left out, not valued at 0 ([79f66c9](https://github.com/stoic-budget/stoic-budget/commit/79f66c955550352bf6218519e42e933ca7c26ec0))
* addresses derived from an xpub count as the user's own for crypto moves ([8dca8a8](https://github.com/stoic-budget/stoic-budget/commit/8dca8a87d5c437199e20ca75badc8a3dd02d51c2))
* addresses derived from an xpub count as the user's own for crypto moves ([7bcc325](https://github.com/stoic-budget/stoic-budget/commit/7bcc32540ebf9b111c48998cd56bf0ef49c89000))
* answer an uncaught unique violation with a 409 ([a1c60a7](https://github.com/stoic-budget/stoic-budget/commit/a1c60a725ec74d90d3d08a3605fdc4fbbd702e26))
* answer an uncaught unique violation with a 409, not a 500 ([13f3f41](https://github.com/stoic-budget/stoic-budget/commit/13f3f418678791be291087587ed3c441154a1516)), closes [#642](https://github.com/stoic-budget/stoic-budget/issues/642)
* assistant notes currencies counted at face value in forecast, subscriptions and receivables ([8bbbb9c](https://github.com/stoic-budget/stoic-budget/commit/8bbbb9c5f26a909c1c58ade18ae1352bb8f394a2))
* **audit:** put a transaction edit back through the ordinary update ([6703a45](https://github.com/stoic-budget/stoic-budget/commit/6703a45cf88fdf01bc03504ea2bf47178cc65bcd)), closes [#1113](https://github.com/stoic-budget/stoic-budget/issues/1113)
* **audit:** refuse to roll a category's type back over a filed return ([99ea4c7](https://github.com/stoic-budget/stoic-budget/commit/99ea4c755213e7438e7b67de6ed823909ceb87e0)), closes [#1128](https://github.com/stoic-budget/stoic-budget/issues/1128)
* **audit:** undo a transaction edit field by field, not from its whole snapshot ([8e5ab3b](https://github.com/stoic-budget/stoic-budget/commit/8e5ab3b8da86c96c73bb845862217e8c20d01e88))
* **audit:** undo a transaction edit field by field, not from its whole snapshot ([44f7f95](https://github.com/stoic-budget/stoic-budget/commit/44f7f957241171d37effd9bdd984d8802708974a)), closes [#1113](https://github.com/stoic-budget/stoic-budget/issues/1113)
* **backups:** a restore by the same person keeps their own private rows theirs ([8ba1559](https://github.com/stoic-budget/stoic-budget/commit/8ba15597fbb09c557a4f8a2c8361bce61ddb4045))
* **backups:** carry metal lot photos and test FILE_COLUMNS is complete ([31d9a50](https://github.com/stoic-budget/stoic-budget/commit/31d9a5002b0a15857ea2d960723175f1708f22f1)), closes [#677](https://github.com/stoic-budget/stoic-budget/issues/677)
* **backups:** keep the confirm time a restored row had, NULL included ([385c5b6](https://github.com/stoic-budget/stoic-budget/commit/385c5b68aabfa5b3aeb4b070b7caa3928abad988)), closes [#669](https://github.com/stoic-budget/stoic-budget/issues/669)
* **balances:** read account balances by the wallet-ledger rule in the runway, paycheck plan and budget impact ([9d9d342](https://github.com/stoic-budget/stoic-budget/commit/9d9d3421e41b4c781580465e90c991c31246a612))
* **balances:** read account balances by the wallet-ledger rule in the runway, paycheck plan and budget impact ([b044749](https://github.com/stoic-budget/stoic-budget/commit/b0447495f2b3578fccd99196e547c40a5280ea73)), closes [#1112](https://github.com/stoic-budget/stoic-budget/issues/1112)
* **bank-sync:** count alike payments the bank sent under their own ids ([6409e4c](https://github.com/stoic-budget/stoic-budget/commit/6409e4c90fad54b6bf7d1779f520e7f0db8a77e9))
* **bank-sync:** count alike payments the bank sent under their own ids ([b92e3c0](https://github.com/stoic-budget/stoic-budget/commit/b92e3c0bb76474b063f55c420a162c808a0e8f79)), closes [#1136](https://github.com/stoic-budget/stoic-budget/issues/1136)
* **bank-sync:** review of the alike-rows change ([0a68c79](https://github.com/stoic-budget/stoic-budget/commit/0a68c792be32a4a979fd7a6ac73540a5410802c4)), closes [#1136](https://github.com/stoic-budget/stoic-budget/issues/1136)
* **bank-sync:** second review of the alike-rows change ([713daa8](https://github.com/stoic-budget/stoic-budget/commit/713daa87bc7de374a0999e8464a93f56863a511c)), closes [#1136](https://github.com/stoic-budget/stoic-budget/issues/1136)
* **brand:** review of the hourglass logo ([c01dea9](https://github.com/stoic-budget/stoic-budget/commit/c01dea94f0de74cef1e5e236c1b2fc70855e1a13))
* **budgets:** a changed limit leaves rollover's past at the limits it had ([457fe65](https://github.com/stoic-budget/stoic-budget/commit/457fe65465bffea95020601bb57fe27631795b96))
* **budgets:** bound the rollover walk and keep long histories linear ([e2feeb6](https://github.com/stoic-budget/stoic-budget/commit/e2feeb6451d3da985316f16457781040e91c31a9)), closes [#1121](https://github.com/stoic-budget/stoic-budget/issues/1121)
* **budgets:** carry rollover from the budget's first period ([83fb4b8](https://github.com/stoic-budget/stoic-budget/commit/83fb4b8b6dbe1ca90bcfbf1501d2a45d6ac2e978))
* **budgets:** carry rollover from the budget's first period ([05902de](https://github.com/stoic-budget/stoic-budget/commit/05902de12e587613e8a5c7d977a0a50db89a91ce)), closes [#1121](https://github.com/stoic-budget/stoic-budget/issues/1121)
* **budgets:** count a budget's days left in its pay period ([972c689](https://github.com/stoic-budget/stoic-budget/commit/972c689f6f53e0955ddb2c8bc2d16b3285e5d6df))
* **budgets:** count a budget's days left in its pay period ([08183c5](https://github.com/stoic-budget/stoic-budget/commit/08183c5973746c30ae8002237cf70e16f2921c57)), closes [#1120](https://github.com/stoic-budget/stoic-budget/issues/1120)
* **budgets:** past periods keep main's zero floor for refunds ([664d11a](https://github.com/stoic-budget/stoic-budget/commit/664d11afea65c1bd306f2c44846e063b51c2af73))
* **budgets:** stop the rollover walk when the day before wraps forward ([2678087](https://github.com/stoic-budget/stoic-budget/commit/2678087fab846973bcf150910bfc28cc96832150)), closes [#1121](https://github.com/stoic-budget/stoic-budget/issues/1121)
* **budgets:** warn about a past period's overspend, announce every way of confirming rows ([4d47a4c](https://github.com/stoic-budget/stoic-budget/commit/4d47a4c63493ec7bd1fbc6cb72413dd6bcbe0237)), closes [#663](https://github.com/stoic-budget/stoic-budget/issues/663)
* **cash-flow:** Top spenders counts each month of a statement in that month ([b2afe72](https://github.com/stoic-budget/stoic-budget/commit/b2afe72aa8004c9659e41c0b5cf1c60deaf10ce9))
* **cash-flow:** Top spenders counts each month of a statement in that month ([f157b87](https://github.com/stoic-budget/stoic-budget/commit/f157b8777b2f2f59c4c0d60698babbe65d6dfbcc)), closes [#1110](https://github.com/stoic-budget/stoic-budget/issues/1110)
* **cash-flow:** Top spenders counts each row by its own day, a statement once ([ff3c008](https://github.com/stoic-budget/stoic-budget/commit/ff3c008b6972174b1bbe78f701eb637e9178ae18)), closes [#1110](https://github.com/stoic-budget/stoic-budget/issues/1110)
* **ci:** cp -R in the XRechnung validation script ([09a50e4](https://github.com/stoic-budget/stoic-budget/commit/09a50e483138d603cca8ae2172ac89bdcd0e7caf))
* **ci:** cp -R in the XRechnung validation script ([e1efafa](https://github.com/stoic-budget/stoic-budget/commit/e1efafacc520b4fb758a3d04fab3163bd2a829ad))
* close the double first sync, refresh when the last polled wallet ends ([d3ed80b](https://github.com/stoic-budget/stoic-budget/commit/d3ed80b2c92f5b201d3071efdafb35dd0dac6923))
* connect Bitcoin extended keys, derive their addresses once ([ef1ec50](https://github.com/stoic-budget/stoic-budget/commit/ef1ec507fde2f57278871c1f96294a498f4e3758))
* **crypto:** a move between two members' wallets carries cost in the per-person view ([09353ba](https://github.com/stoic-budget/stoic-budget/commit/09353ba851f4e01ae40f8974f009af9abf858a38))
* **crypto:** an exchange withdrawal to the own wallet is a move, not a purchase ([a7fc008](https://github.com/stoic-budget/stoic-budget/commit/a7fc008a7cfc3a6c545da802f7b97520c455181c))
* **crypto:** an exchange withdrawal to your own wallet is a move, not a purchase ([954fe6d](https://github.com/stoic-budget/stoic-budget/commit/954fe6de7babea4a238d6954bacc947038fed354))
* **crypto:** auto-link an exchange move only on the chain transfer's hash ([1d47aa3](https://github.com/stoic-budget/stoic-budget/commit/1d47aa35355c6427ea97661196ba4c00856df0b6)), closes [#695](https://github.com/stoic-budget/stoic-budget/issues/695)
* **crypto:** book a transfer without a price only when it is too old ever to get one ([851e97c](https://github.com/stoic-budget/stoic-budget/commit/851e97c7a432e235fa1f1fb01f647a4a60b76b1c)), closes [#692](https://github.com/stoic-budget/stoic-budget/issues/692)
* **crypto:** coins moved at no known price still move the lots ([d9ec34f](https://github.com/stoic-budget/stoic-budget/commit/d9ec34ff48da6d212ea1f5f438ccc4f7530572fb)), closes [#692](https://github.com/stoic-budget/stoic-budget/issues/692)
* **crypto:** connecting a wallet turns earlier sends to it into own moves ([01290c9](https://github.com/stoic-budget/stoic-budget/commit/01290c94d1a3e2fd003320edb9261353ee82924c))
* **crypto:** keep transfers older than the free price window ([7bd7319](https://github.com/stoic-budget/stoic-budget/commit/7bd7319447e419459df53c0c95ffcaf94e07b6d4)), closes [#692](https://github.com/stoic-budget/stoic-budget/issues/692)
* **crypto:** link an exchange move automatically only when the export names it ([d5d9e34](https://github.com/stoic-budget/stoic-budget/commit/d5d9e342749eca4bb5ca620b870d31d80cf82c52)), closes [#695](https://github.com/stoic-budget/stoic-budget/issues/695)
* **crypto:** link exchange moves to chain transfers only on strong evidence ([819e2e8](https://github.com/stoic-budget/stoic-budget/commit/819e2e8efbba05a6c6d8e813013c4631ee213cc0)), closes [#695](https://github.com/stoic-budget/stoic-budget/issues/695)
* **crypto:** list a sale with no price in the gains report, flagged ([e1c821e](https://github.com/stoic-budget/stoic-budget/commit/e1c821ef2b3df5ca526fbbc0e34f68e820b59cdf)), closes [#692](https://github.com/stoic-budget/stoic-budget/issues/692)
* **crypto:** lock a move while a row joins it; a named address needs a strict fit ([097fe82](https://github.com/stoic-budget/stoic-budget/commit/097fe82ea244242bf2f0715dd0a158729f747574)), closes [#695](https://github.com/stoic-budget/stoic-budget/issues/695)
* **crypto:** moves between members' wallets and fee owners in the per-person gains ([76ed470](https://github.com/stoic-budget/stoic-budget/commit/76ed470ce4682dd78354cfef959b1f67bd3302d5))
* **crypto:** moves on one day run in the order of what they hand on ([37e8574](https://github.com/stoic-budget/stoic-budget/commit/37e85746d9bf21137fdab4ec434cf7ddb34334f5))
* **crypto:** the activity table says "No price" for a transfer with none ([eb5cb6f](https://github.com/stoic-budget/stoic-budget/commit/eb5cb6fc2d6ec2d8fbe6fd18c4d7bc9dfb6e0289)), closes [#692](https://github.com/stoic-budget/stoic-budget/issues/692)
* **currency:** a later rate only on request, never for tax or postings ([#787](https://github.com/stoic-budget/stoic-budget/issues/787)) ([5a137f1](https://github.com/stoic-budget/stoic-budget/commit/5a137f192395a02cb72462fea30bb72abaae5754))
* **currency:** nearest rate before giving up, and no silent 1:1 left ([#787](https://github.com/stoic-budget/stoic-budget/issues/787)) ([6154b0b](https://github.com/stoic-budget/stoic-budget/commit/6154b0b70eff689c215b7bc34ce264efc04cc7ae))
* **custom-tables:** convert tables made before the conversion stamp ([#648](https://github.com/stoic-budget/stoic-budget/issues/648)) ([aa355e9](https://github.com/stoic-budget/stoic-budget/commit/aa355e9232edf65dd402330146e6dc8022722eae))
* **custom-tables:** lease wait deadline and quiet Redis errors ([#648](https://github.com/stoic-budget/stoic-budget/issues/648)) ([1c5bd05](https://github.com/stoic-budget/stoic-budget/commit/1c5bd05f13b1688ca66d30d69e45314e46483114))
* **custom-tables:** rate recalc safe across backends, onboarding currency, plain tables stamped ([#648](https://github.com/stoic-budget/stoic-budget/issues/648)) ([0c7246e](https://github.com/stoic-budget/stoic-budget/commit/0c7246eb1d7c94b4493e3e385c26b5010872f9af))
* **custom-tables:** reads never write; converted cells refresh daily and name their day ([#648](https://github.com/stoic-budget/stoic-budget/issues/648)) ([77559f0](https://github.com/stoic-budget/stoic-budget/commit/77559f043d9d40c4ea615f989cf0f6a6acc5e4b4))
* **custom-tables:** recalc lease in Redis, no pool connection held ([#648](https://github.com/stoic-budget/stoic-budget/issues/648)) ([395a56c](https://github.com/stoic-budget/stoic-budget/commit/395a56c51ea301074b2b531911305121eec7bb8b))
* **custom-tables:** review of the mixed-currency totals ([#648](https://github.com/stoic-budget/stoic-budget/issues/648)) ([f3d7134](https://github.com/stoic-budget/stoic-budget/commit/f3d713443dd67674bc352d45badc73d931fa39d1))
* **custom-tables:** shares stay ratios, converted cells never go stale ([#648](https://github.com/stoic-budget/stoic-budget/issues/648)) ([364a13e](https://github.com/stoic-budget/stoic-budget/commit/364a13eacfdbdeac4cce51a8d4e004dcbaaaa96e))
* **custom-tables:** totals and formulas over several currencies convert, and say at which rate ([4b68efb](https://github.com/stoic-budget/stoic-budget/commit/4b68efb4d7e5c461b5e37a1e28a46ef24dfde8fe))
* **custom-tables:** totals over several currencies convert at today's rate ([#648](https://github.com/stoic-budget/stoic-budget/issues/648)) ([06585d6](https://github.com/stoic-budget/stoic-budget/commit/06585d6588a38278a4f8f13c9453b17d1bbc4b85))
* **dashboard:** count only the interest of a credit card's instalment bills ([6507ab8](https://github.com/stoic-budget/stoic-budget/commit/6507ab8add90a07e8c0466107cdcc02a5825b9d8))
* **dashboard:** count only the interest of a credit card's instalment bills ([0448f5c](https://github.com/stoic-budget/stoic-budget/commit/0448f5cbb5334a6a91409df0ddd340fb81345c37)), closes [#1119](https://github.com/stoic-budget/stoic-budget/issues/1119)
* **dashboard:** left to spend counts a rollover budget's carry-in in full ([5a71c91](https://github.com/stoic-budget/stoic-budget/commit/5a71c91adc99534a9f2e3429a754ae3f505bdcfe))
* **dashboard:** left to spend counts every budget, on the server ([2af5521](https://github.com/stoic-budget/stoic-budget/commit/2af5521fda155df58621596da8f51d91cfc000cb))
* **dashboard:** left to spend counts every budget, on the server ([bd5b42f](https://github.com/stoic-budget/stoic-budget/commit/bd5b42fb95f645643df103887377b07be0e6b402)), closes [#658](https://github.com/stoic-budget/stoic-budget/issues/658)
* **dashboard:** name the currencies whose day had no rate ([1280375](https://github.com/stoic-budget/stoic-budget/commit/1280375030801acdf8811e82e0c3aa39af8a4b18))
* **dashboard:** name the currencies whose day had no rate ([2ba7b73](https://github.com/stoic-budget/stoic-budget/commit/2ba7b732b5997f4e4e59b4348581f51d898519f2)), closes [#1116](https://github.com/stoic-budget/stoic-budget/issues/1116)
* **dashboard:** project a loan's bills at its schedule's amounts ([836d4e8](https://github.com/stoic-budget/stoic-budget/commit/836d4e8589f9b38ef6726edc5164d62652811d57))
* **dashboard:** project a loan's bills at its schedule's amounts ([ec73a28](https://github.com/stoic-budget/stoic-budget/commit/ec73a28a2edf641eccb8eb81d98a45ccb5957747)), closes [#1123](https://github.com/stoic-budget/stoic-budget/issues/1123)
* **dashboard:** reduce a card bill to interest only when its debt is in the starting money ([ff13cdd](https://github.com/stoic-budget/stoic-budget/commit/ff13cdd8d8db0c438983a261a9fcf6b6c568d22c)), closes [#1119](https://github.com/stoic-budget/stoic-budget/issues/1119)
* **dashboard:** tell rows left out apart from amounts at face value ([cda09c7](https://github.com/stoic-budget/stoic-budget/commit/cda09c7dfc5163cf21ea30ee0ecfd8b03104f38f)), closes [#1116](https://github.com/stoic-budget/stoic-budget/issues/1116)
* **datev:** book an invoice payment paid at several VAT rates once per rate ([298dc1b](https://github.com/stoic-budget/stoic-budget/commit/298dc1b255bfdd7b9439af7a63337324a4bea51d))
* **datev:** book an invoice payment paid at several VAT rates once per rate ([b8d91e5](https://github.com/stoic-budget/stoic-budget/commit/b8d91e5a061cacdf1ba6527febe77f84a072a43c))
* **datev:** never book a line of nothing or less when splitting by rate ([5057a24](https://github.com/stoic-budget/stoic-budget/commit/5057a24ac23ecb43b5267146b8b34b55bf3ae89d))
* **dedupe:** a file that names no account is not an account called 'Unknown' ([5c770ce](https://github.com/stoic-budget/stoic-budget/commit/5c770cefc3531558e7fef627977c3687733080d7))
* **dedupe:** believe only per-payment bank ids; one original per row; no mutual flags ([d2ce0a9](https://github.com/stoic-budget/stoic-budget/commit/d2ce0a98b82cd472969a8c6dd515773ad43eebc8))
* **deps:** engine.io 6.6.13 and cross-spawn 7.1.2 ([39191ba](https://github.com/stoic-budget/stoic-budget/commit/39191ba8255ff9286dff94d1005d12265d9dbd2d))
* **deps:** fast-xml-parser 5.12.1 (GHSA-7cfw-w2rf-f3jc, quadratic validator scan) ([0737874](https://github.com/stoic-budget/stoic-budget/commit/0737874c08d074b0205f892da67b9123ed40bf98))
* **deps:** minimatch 11.0.10 (CVE-2026-140008, quadratic compile time) ([b3be7db](https://github.com/stoic-budget/stoic-budget/commit/b3be7db8904458c148377951db6de64a4767e2cb))
* **deps:** ws 8.23.1 (GHSA-37g9-w4hg-h9qr, unbounded pong responses) ([32f92a6](https://github.com/stoic-budget/stoic-budget/commit/32f92a692369c0f11ea79d0ed4c7c46c9248de3b))
* **e-invoices:** owe the stored total of a tax-inclusive invoice, the cent as rounding ([f9c8c3b](https://github.com/stoic-budget/stoic-budget/commit/f9c8c3b0a90b0f0cead83fbe6a9c442b76cbfd2c))
* **e-invoices:** owe the stored total of a tax-inclusive invoice, the cent as rounding ([f80b22d](https://github.com/stoic-budget/stoic-budget/commit/f80b22da2d74658e28383ea5439eac51b65f71e7)), closes [#1129](https://github.com/stoic-budget/stoic-budget/issues/1129)
* **e-invoices:** state the stored VAT, and refuse a rounding amount beyond a cent per line ([21d9485](https://github.com/stoic-budget/stoic-budget/commit/21d9485d4543f745da24c0ce39fdc53752712469)), closes [#1129](https://github.com/stoic-budget/stoic-budget/issues/1129)
* **entities:** name decimal on widened money columns; raw-read tests expect the stored scale ([500ea84](https://github.com/stoic-budget/stoic-budget/commit/500ea84bc2590641bd88891dc07e5e9b4a64d58a)), closes [#1139](https://github.com/stoic-budget/stoic-budget/issues/1139)
* first sync of a key survives Redis down and polling stops ([9ef8504](https://github.com/stoic-budget/stoic-budget/commit/9ef850415effdd6b60e8bfe9540b62b11c2a4b20))
* flag the crypto returns line when there is no USD rate ([119b823](https://github.com/stoic-budget/stoic-budget/commit/119b823c50b79d0a2ccb04c158c2ccecc3d3d286))
* flag the crypto returns line when there is no USD rate ([78ad409](https://github.com/stoic-budget/stoic-budget/commit/78ad409a1718421f73fa949aaf7c932e7bffe8df)), closes [#787](https://github.com/stoic-budget/stoic-budget/issues/787)
* **forecast:** an open invoice of a regular payer replaces its next payday ([dd3d29a](https://github.com/stoic-budget/stoic-budget/commit/dd3d29a3ac4353ed298bb4bbc5e2bc3048797cba))
* **forecast:** subtract each subscription's linked charges, not every party its name opens ([b4978e9](https://github.com/stoic-budget/stoic-budget/commit/b4978e9098d6afaa7797417efeea6ba9907006af)), closes [#1111](https://github.com/stoic-budget/stoic-budget/issues/1111)
* **forecast:** take out an unlinked subscription its own schedule charged in the history ([57854d0](https://github.com/stoic-budget/stoic-budget/commit/57854d01794c54feb1f4f013ed92d7f26c64008c)), closes [#1111](https://github.com/stoic-budget/stoic-budget/issues/1111)
* **forecast:** take out what subscription vendors cost in history, not the plans' price ([abbe220](https://github.com/stoic-budget/stoic-budget/commit/abbe2204c29710cf55faef4f866b3e0108ce02c0))
* **forecast:** take out what subscription vendors cost in history, not the plans' price ([66681e0](https://github.com/stoic-budget/stoic-budget/commit/66681e08ea7a92c9596b6a179cc9811f21ad041d)), closes [#1111](https://github.com/stoic-budget/stoic-budget/issues/1111)
* **frontend:** a full-width Download on a phone, the Shared badge in the theme's colours ([0ca74eb](https://github.com/stoic-budget/stoic-budget/commit/0ca74ebd467d405e3c8d50eca698be4fce012f64))
* **frontend:** a password refusal on a shared link does not refresh the session ([0a57aad](https://github.com/stoic-budget/stoic-budget/commit/0a57aad7c8f571a6c3937877a7509ef9d35e5fbc))
* **frontend:** open shared links without an account ([54d7b03](https://github.com/stoic-budget/stoic-budget/commit/54d7b033efc78c2102bf7026dbb9a945774a8952))
* **frontend:** open shared links without an account ([15b0675](https://github.com/stoic-budget/stoic-budget/commit/15b0675b6bc8d182b04d80b400161645a647475e))
* **frontend:** the shared file page's header wraps on a phone ([e58fb70](https://github.com/stoic-budget/stoic-budget/commit/e58fb70f085bb29f34b3f99c04f47827a4588426))
* **goals:** a linked row's contribution follows its edits on every path ([ad267a9](https://github.com/stoic-budget/stoic-budget/commit/ad267a9ff18d7ccbf8a603394af394b0a7df0929))
* guard xpub connect against double counting and abuse, read keys in the background ([4c28557](https://github.com/stoic-budget/stoic-budget/commit/4c2855771399ba3751208df26c0bba7c5a891487))
* **habits:** apply remembered habits on the connection that committed ([3506687](https://github.com/stoic-budget/stoic-budget/commit/35066879d905fbad517cf68d596cbafee2466ba0))
* **imports:** keep repeated rows and tell accounts apart in the import wizard ([17874dc](https://github.com/stoic-budget/stoic-budget/commit/17874dcd577cd9b541e9b2c154410e155375eaec))
* **imports:** keep repeated rows and tell accounts apart in the import wizard ([7445a70](https://github.com/stoic-budget/stoic-budget/commit/7445a70c6fbb272011766e09079328f4e505a986)), closes [#1137](https://github.com/stoic-budget/stoic-budget/issues/1137)
* **imports:** know an account's rows when a sheet comes again with no account ([4710213](https://github.com/stoic-budget/stoic-budget/commit/47102138b1dbc228290c5976826bbb6f829d0cff)), closes [#1137](https://github.com/stoic-budget/stoic-budget/issues/1137)
* **investments:** a holding or lot with no exchange rate says so instead of reading as 0 ([1e351ef](https://github.com/stoic-budget/stoic-budget/commit/1e351ef710a8a3aef5445b6cbf5a94728a14ac77))
* **investments:** keep the cost and money paid into rate-less holdings out of gains and returns ([6f7a9f1](https://github.com/stoic-budget/stoic-budget/commit/6f7a9f12f400c3fb5b72cf2fa2da117f9a7a5aa2))
* **investments:** lock a metal lot while it is sold ([8c80a23](https://github.com/stoic-budget/stoic-budget/commit/8c80a23ac520a2fdc06e2f370fb3b43ec5818b1f))
* **investments:** lock a metal lot while it is sold ([af1adf4](https://github.com/stoic-budget/stoic-budget/commit/af1adf413d81b2f66ad2b3630261277ebb235e85)), closes [#1131](https://github.com/stoic-budget/stoic-budget/issues/1131)
* **investments:** lock metal lot edits, keep a sale through a failed snapshot ([03fe319](https://github.com/stoic-budget/stoic-budget/commit/03fe319c42f598232f14f29ca43da97c96b22730)), closes [#1131](https://github.com/stoic-budget/stoic-budget/issues/1131)
* **investments:** no daily snapshot for an account that cannot have moved ([b383d60](https://github.com/stoic-budget/stoic-budget/commit/b383d608eb74490250997f47cd8c79b1e0682546)), closes [#696](https://github.com/stoic-budget/stoic-budget/issues/696)
* **investments:** no silent zero for an unquoted ticker, snapshots follow the rate, metal and crypto price failures said ([e700ca2](https://github.com/stoic-budget/stoic-budget/commit/e700ca26513c1d2c993c48ae6b76bc264bdfc985))
* **investments:** quote the spot price before locking a metal lot ([5933182](https://github.com/stoic-budget/stoic-budget/commit/593318272a3a3089f49d3989bcb23432c6239a08)), closes [#1131](https://github.com/stoic-budget/stoic-budget/issues/1131)
* **investments:** say when a price is missing or old ([16ef755](https://github.com/stoic-budget/stoic-budget/commit/16ef7550bc46619498f62104a7d21e7597ea1a33))
* **investments:** the stock refresh leaves the metals account to the metal job ([fa87541](https://github.com/stoic-budget/stoic-budget/commit/fa87541e94e075e3841ee718017e76aac93ce3dc)), closes [#696](https://github.com/stoic-budget/stoic-budget/issues/696)
* **invoices:** a reminder asks for what is left, and none goes for a paid invoice ([9a51b77](https://github.com/stoic-budget/stoic-budget/commit/9a51b7785421327024d215e9b0fce6305ed82db2))
* **invoices:** round the wizard preview's tax per rate group, as the server does ([5f7c29e](https://github.com/stoic-budget/stoic-budget/commit/5f7c29edf336a9dd03955d5e8235c2bf9caf5ffd)), closes [#1129](https://github.com/stoic-budget/stoic-budget/issues/1129)
* **ledger:** book own-account transfers cash to cash, not to the legs' categories ([0c08a0f](https://github.com/stoic-budget/stoic-budget/commit/0c08a0f91c7efb31ed352d46ecff9d488232eda9))
* **ledger:** book own-account transfers cash to cash, not to the legs' categories ([c7ec8a9](https://github.com/stoic-budget/stoic-budget/commit/c7ec8a91aaf00ad757496d7c902d473e497de43c)), closes [#1115](https://github.com/stoic-budget/stoic-budget/issues/1115)
* **ledger:** review of the own-transfer posting ([16d4612](https://github.com/stoic-budget/stoic-budget/commit/16d4612a3ec66ef47be37ac457853479c1edd8bb)), closes [#1115](https://github.com/stoic-budget/stoic-budget/issues/1115)
* **loans:** a loan payment another run already took off is not an error ([49b8941](https://github.com/stoic-budget/stoic-budget/commit/49b89417c8d62e576f84481e0d6f6b8e576a07d5))
* **money:** re-book rows of wide-base workspaces too; test the dirty flag ([a4c8610](https://github.com/stoic-budget/stoic-budget/commit/a4c861075d67c7eaa12c6b3e45d3a5b4492b1ab0))
* **money:** re-round on a currency change; one-decimal hints do not flip a dot file ([c05c5c0](https://github.com/stoic-budget/stoic-budget/commit/c05c5c0e1adfb7ff94fa5fe20d370b77d73cda9f)), closes [#1139](https://github.com/stoic-budget/stoic-budget/issues/1139)
* **money:** read, store and show three-decimal currencies to the fils ([84f2770](https://github.com/stoic-budget/stoic-budget/commit/84f2770ddc26694acc4fa93cfd25b1f2b74ce5c6))
* **money:** read, store and show three-decimal currencies to the fils ([195d3d1](https://github.com/stoic-budget/stoic-budget/commit/195d3d12719555afd50ebfa9a01c52b3ad5c1785))
* **money:** review of [#1216](https://github.com/stoic-budget/stoic-budget/issues/1216): JPY unchanged, re-book wide-currency rows, scale-aware writes ([30fb259](https://github.com/stoic-budget/stoic-budget/commit/30fb2590db77d3148c159953896c6f7715df4231))
* **money:** three-decimal currencies in the ledger, loans, tax, payables and validators ([7924322](https://github.com/stoic-budget/stoic-budget/commit/792432216a6cbd01cfe1003e460d99497430a348))
* **money:** three-decimal currencies on journal lines, money tables, cents engines and validators ([710022e](https://github.com/stoic-budget/stoic-budget/commit/710022e32fca7b55dc98d068f86599efabde2f31))
* **navigation:** Expenses and Income show for members and viewers ([97a84e2](https://github.com/stoic-budget/stoic-budget/commit/97a84e276b50975ecca9b9c124d229a235c529e5))
* **navigation:** Expenses and Income show for members and viewers ([a5342e1](https://github.com/stoic-budget/stoic-budget/commit/a5342e1aecf95fb96096e4bf493eb1e81871ca5b))
* **net-worth:** count a crypto row booked to an account as income ([7f4b8b2](https://github.com/stoic-budget/stoic-budget/commit/7f4b8b2813f8a255274cce6c2ed9fadbec6ca6ef)), closes [#1124](https://github.com/stoic-budget/stoic-budget/issues/1124)
* **net-worth:** count a departed member's accounts in cash, as debts do ([bc31709](https://github.com/stoic-budget/stoic-budget/commit/bc31709b81969e711392f0b65847d28f2e1fdd01))
* **net-worth:** count a departed member's accounts in cash, as debts do ([7b28454](https://github.com/stoic-budget/stoic-budget/commit/7b2845455dbde67a35913fc3af8254a37c762a14)), closes [#1125](https://github.com/stoic-budget/stoic-budget/issues/1125)
* **net-worth:** imported cash with a symbol is not called unpriced ([2c0de9c](https://github.com/stoic-budget/stoic-budget/commit/2c0de9c12b3100cedcde7850708ad7081001834e)), closes [#696](https://github.com/stoic-budget/stoic-budget/issues/696)
* **net-worth:** keep the carried-rate signal and an honest savings rate ([599b557](https://github.com/stoic-budget/stoic-budget/commit/599b557d5715d50c9bef87e5bf249c3edfd216a0)), closes [#1126](https://github.com/stoic-budget/stoic-budget/issues/1126)
* **net-worth:** leave crypto rows out of the savings-rate income ([94b0d40](https://github.com/stoic-budget/stoic-budget/commit/94b0d40fd18084be54d768f2280a451834190948))
* **net-worth:** leave crypto rows out of the savings-rate income ([a79f20f](https://github.com/stoic-budget/stoic-budget/commit/a79f20f3b32cb4e29380dc4d82278ab7c1c78e95)), closes [#1124](https://github.com/stoic-budget/stoic-budget/issues/1124)
* **net-worth:** list left-out currencies, read each debt once, local rate day ([5510375](https://github.com/stoic-budget/stoic-budget/commit/55103758be3873190322004465c1254cddbaeb59)), closes [#1112](https://github.com/stoic-budget/stoic-budget/issues/1112)
* **net-worth:** move the account gain into its own component so InvestmentsCard does not grow ([36bc594](https://github.com/stoic-budget/stoic-budget/commit/36bc594c744b7cdbed7e3b7bc3604823c601b0a0))
* **net-worth:** one walk for all debts, rows on their local day ([2a5222c](https://github.com/stoic-budget/stoic-budget/commit/2a5222c903030a480fe2534842a5031900a56a53)), closes [#1112](https://github.com/stoic-budget/stoic-budget/issues/1112)
* **net-worth:** price a balance before its currency's first quote at that quote ([63a0386](https://github.com/stoic-budget/stoic-budget/commit/63a03860aeae2cb5aa0e47b625bb283cbfc469ee))
* **net-worth:** price a balance before its currency's first quote at that quote ([e66c530](https://github.com/stoic-budget/stoic-budget/commit/e66c5302722aa881f473e5a4404ef6ce1e5defce)), closes [#1126](https://github.com/stoic-budget/stoic-budget/issues/1126)
* **net-worth:** value an account's foreign rows the Accounts-page way ([992ad22](https://github.com/stoic-budget/stoic-budget/commit/992ad22a422246aa551db614110099c3602c4753))
* **net-worth:** value an account's foreign rows the Accounts-page way ([4cecb69](https://github.com/stoic-budget/stoic-budget/commit/4cecb69f63eed5d666dc42c03d12963f337b1894)), closes [#1112](https://github.com/stoic-budget/stoic-budget/issues/1112)
* **parsing:** a failed or declined payment is not a payment ([8d15d9c](https://github.com/stoic-budget/stoic-budget/commit/8d15d9cf17e392e2f8a822ac889a878da7c4309e))
* **parsing:** bank SMS shapes measured against real-shaped corpora ([ac144b6](https://github.com/stoic-budget/stoic-budget/commit/ac144b64d410bfbe710c27b844cb9d7da9b15445))
* **parsing:** bank SMS shapes measured against real-shaped corpora ([cf43b87](https://github.com/stoic-budget/stoic-budget/commit/cf43b87b034c83e566f546f6416f295dc1dc55bf))
* **parsing:** do not take a "Balance Amount" column for the amount ([527bf6d](https://github.com/stoic-budget/stoic-budget/commit/527bf6dc3dd40375901890ee221c9ae159bc33fe)), closes [#1139](https://github.com/stoic-budget/stoic-budget/issues/1139)
* **parsing:** Excel, Word and PDF files that state no currency take the wallet's ([bbbf176](https://github.com/stoic-budget/stoic-budget/commit/bbbf17639df79094f5b71dc7e3270d83cd2957b8))
* **parsing:** hold a CSV or Excel statement that does not say money in or out ([69bd23d](https://github.com/stoic-budget/stoic-budget/commit/69bd23db58612d14d05e54b92f597cc8b4fa4f81)), closes [#1133](https://github.com/stoic-budget/stoic-budget/issues/1133)
* **parsing:** judge a card's sides by amounts, and say "may" ([16e7412](https://github.com/stoic-budget/stoic-budget/commit/16e7412b014ee1dac9d19462e39dccc8241cd5f5)), closes [#1133](https://github.com/stoic-budget/stoic-budget/issues/1133)
* **parsing:** judge a side column by its transaction rows and let it beat a sign ([ad24dab](https://github.com/stoic-budget/stoic-budget/commit/ad24dab7904e94d1d7e82d376f763a8011343250)), closes [#1133](https://github.com/stoic-budget/stoic-budget/issues/1133)
* **parsing:** keep a sole "Amount (balance currency)" column as the amount ([fc88bb4](https://github.com/stoic-budget/stoic-budget/commit/fc88bb4a400f75ad6ee3782d7eb87517d19fa7e5)), closes [#1139](https://github.com/stoic-budget/stoic-budget/issues/1139)
* **parsing:** keep MT940 account numbers as on main, cut messages at their close ([be6b2dd](https://github.com/stoic-budget/stoic-budget/commit/be6b2dd3ff9d925f7236329bdd69cdacb082dab9)), closes [#1134](https://github.com/stoic-budget/stoic-budget/issues/1134)
* **parsing:** keep the sign beside side letters and judge rows by a real date ([7fae275](https://github.com/stoic-budget/stoic-budget/commit/7fae275cb44248afaf2f1b81a3ebc22d1d5a1ddc)), closes [#1133](https://github.com/stoic-budget/stoic-budget/issues/1133)
* **parsing:** let DR and CR beat a sign like the side words ([311362f](https://github.com/stoic-budget/stoic-budget/commit/311362f7b7b0cef17e561fb72ffa5a08fb27252b)), closes [#1133](https://github.com/stoic-budget/stoic-budget/issues/1133)
* **parsing:** let the QIF file's decimal mark decide only open figures ([de204d1](https://github.com/stoic-budget/stoic-budget/commit/de204d14d4602b7feb2b09334f7b19c8000ca01a)), closes [#1135](https://github.com/stoic-budget/stoic-budget/issues/1135)
* **parsing:** order, date and split statement blocks by what they print ([12e61e7](https://github.com/stoic-budget/stoic-budget/commit/12e61e773cd954e96befbdd82ec690afcbeef277)), closes [#1134](https://github.com/stoic-budget/stoic-budget/issues/1134)
* **parsing:** read a CSV's own side column for unsigned amounts ([912ff7c](https://github.com/stoic-budget/stoic-budget/commit/912ff7c84206c54b8f1df1fa7d0ace4712a3c875))
* **parsing:** read a CSV's own side column for unsigned amounts ([ad79e3b](https://github.com/stoic-budget/stoic-budget/commit/ad79e3b37195d357daf65f07d922c13eaf8a9344)), closes [#1133](https://github.com/stoic-budget/stoic-budget/issues/1133)
* **parsing:** read a decimal comma in a three-decimal file (TND) ([d424e9b](https://github.com/stoic-budget/stoic-budget/commit/d424e9b29c8eb61271288de0082178afa4c1f7b4)), closes [#1139](https://github.com/stoic-budget/stoic-budget/issues/1139)
* **parsing:** read an Excel sheet's own side column for unsigned amounts ([7a0b9a0](https://github.com/stoic-budget/stoic-budget/commit/7a0b9a07c9b324e19b9f1de3437813ad1f527a01)), closes [#1133](https://github.com/stoic-budget/stoic-budget/issues/1133)
* **parsing:** read apostrophe thousands in the shared amount shape ([b3037f7](https://github.com/stoic-budget/stoic-budget/commit/b3037f79b3782bdf99d94ccf671a0a545f752362))
* **parsing:** read apostrophe thousands in the shared amount shape ([156a8e9](https://github.com/stoic-budget/stoic-budget/commit/156a8e97bdb20cbf6ea80f2cbc5c94bf52f1e471)), closes [#1139](https://github.com/stoic-budget/stoic-budget/issues/1139)
* **parsing:** read every statement of a camt, OFX or MT940 file ([f8b6277](https://github.com/stoic-budget/stoic-budget/commit/f8b6277dff3cf98b3e5f814756e4e6c3b162cbff))
* **parsing:** read every statement of a camt, OFX or MT940 file ([13e541a](https://github.com/stoic-budget/stoic-budget/commit/13e541a74b708434f7c02fc03eca96f936a8ba95)), closes [#1134](https://github.com/stoic-budget/stoic-budget/issues/1134)
* **parsing:** read MT940 RD and RC reversals the right way round ([2ac49d1](https://github.com/stoic-budget/stoic-budget/commit/2ac49d18ae6aac399a37b9371eb7661f1bebb41f)), closes [#1139](https://github.com/stoic-budget/stoic-budget/issues/1139)
* **parsing:** read QIF amounts with the file's decimal mark ([cc2ef92](https://github.com/stoic-budget/stoic-budget/commit/cc2ef9291768411e5a7c4cb0efa07bd4063f602a))
* **parsing:** read QIF amounts with the file's decimal mark ([97aa5df](https://github.com/stoic-budget/stoic-budget/commit/97aa5df35dc8e3d282f43205176a18d78f9bf82d)), closes [#1135](https://github.com/stoic-budget/stoic-budget/issues/1135)
* **parsing:** read three-decimal currencies to the fils in table imports ([c917e1b](https://github.com/stoic-budget/stoic-budget/commit/c917e1b3610dd82f4a78d16e4d276beede091cd6)), closes [#1139](https://github.com/stoic-budget/stoic-budget/issues/1139)
* **parsing:** review of the unsigned-amounts hold ([eaad510](https://github.com/stoic-budget/stoic-budget/commit/eaad51043c8f778b4465a43c7f5b156291d1a36e)), closes [#1133](https://github.com/stoic-budget/stoic-budget/issues/1133)
* **parsing:** rows lost on import are counted and shown, not dropped quietly ([d9e8e65](https://github.com/stoic-budget/stoic-budget/commit/d9e8e65039a9bc8d5ea2d7cf701c9c84dc75c0f0))
* **payables:** a new amount on a bill recomputes its status from the payments ([a305d9b](https://github.com/stoic-budget/stoic-budget/commit/a305d9b553e2d77f941ab2e74c5bd159546266b0))
* **payables:** a wallet pays only what is owed, and receives the payment less its fee ([1caecfa](https://github.com/stoic-budget/stoic-budget/commit/1caecfa721de68a1d884365b033e281abd3a7183))
* **payables:** answer payment candidates without the widened scale's padding ([6cc5ae8](https://github.com/stoic-budget/stoic-budget/commit/6cc5ae8fd057a861eda7746b9bac31a7bc33261d)), closes [#1139](https://github.com/stoic-budget/stoic-budget/issues/1139)
* **payables:** close the PAYABLE_LOAN_MANAGED error text ([8a0548d](https://github.com/stoic-budget/stoic-budget/commit/8a0548dc6e60caf5b2d1d866bafc5b67de2543b7))
* **payables:** lock bills before payments when linking and refusing rows ([a5c91e2](https://github.com/stoic-budget/stoic-budget/commit/a5c91e2c549a6017b0f67395b37822a6be76b6b3)), closes [#1132](https://github.com/stoic-budget/stoic-budget/issues/1132)
* **payables:** lock the bill before removing a payment ([28be811](https://github.com/stoic-budget/stoic-budget/commit/28be8111b8308bdcbca1bd3d55f549fd99256db3))
* **payables:** lock the bill before removing a payment ([18bf4a6](https://github.com/stoic-budget/stoic-budget/commit/18bf4a699153cdb0c87c6eececf9f660572e0b6f)), closes [#1132](https://github.com/stoic-budget/stoic-budget/issues/1132)
* **payables:** skip bills another writer holds when linking unbooked payments ([b759905](https://github.com/stoic-budget/stoic-budget/commit/b759905e04444e618cae8c79805b151293b7e9f7)), closes [#1132](https://github.com/stoic-budget/stoic-budget/issues/1132)
* **payables:** undoing a payment takes back the transaction it booked ([432c4f9](https://github.com/stoic-budget/stoic-budget/commit/432c4f9a9cdbc519590824f31957f7cd5a7219de))
* **privacy:** redact a forgotten account's address in the audit trail ([b0fc4d3](https://github.com/stoic-budget/stoic-budget/commit/b0fc4d3147b5b40d8b038762d2383293467f7969))
* read prepaid e-invoices on the caller's transaction ([6c89e30](https://github.com/stoic-budget/stoic-budget/commit/6c89e3091546c4e9cfac46a7696ab1a8377abf51))
* **receipts:** a receipt a restore works on is not purged ([97adc15](https://github.com/stoic-budget/stoic-budget/commit/97adc152dcf6d8fa9fc6bf9995ddc620949294bb))
* **receipts:** a receipt delete never takes a row on a statement ([595b836](https://github.com/stoic-budget/stoic-budget/commit/595b83639c72fbc683f5d287fbdaacab95262059)), closes [#649](https://github.com/stoic-budget/stoic-budget/issues/649)
* **receipts:** a receipt delete uses no other pool connection while its transaction is open ([a6b560a](https://github.com/stoic-budget/stoic-budget/commit/a6b560a0025dc89ea9a7624974199d7a9773dc68))
* **receipts:** a receipt stays in the trash until its restore is done ([eac902e](https://github.com/stoic-budget/stoic-budget/commit/eac902e6a5a2371326ab1b6f0b65b9c8bb4d8df8))
* **receipts:** a refused expense delete leaves the receipt's scan untouched ([6d6fea8](https://github.com/stoic-budget/stoic-budget/commit/6d6fea84bd2d9fbea89214ee11d9d84366c13fc2)), closes [#649](https://github.com/stoic-budget/stoic-budget/issues/649)
* **receipts:** a repeated or simultaneous delete answers like the first ([257c039](https://github.com/stoic-budget/stoic-budget/commit/257c0395df8f245099da8828b1cc3e500dee807a))
* **receipts:** a restore uses one connection per transaction, answers what happened, and checks mirror legs ([57fcfb7](https://github.com/stoic-budget/stoic-budget/commit/57fcfb7de1a5f71db8c1f8289100c4e59c32fbc0))
* **receipts:** a restore waits for a return being filed before it checks the period ([996a21d](https://github.com/stoic-budget/stoic-budget/commit/996a21df9b5e65cc389b17ebaec9d2a484e72bbd))
* **receipts:** a scoped API key needs transaction.delete to take the expense ([749f4e6](https://github.com/stoic-budget/stoic-budget/commit/749f4e6658481b7ea21dc44207c565b6ba5822d1)), closes [#649](https://github.com/stoic-budget/stoic-budget/issues/649)
* **receipts:** backfill marks a row as booked only when approval made it ([682a781](https://github.com/stoic-budget/stoic-budget/commit/682a7817c7286a7cb337d441f68af2d346a3ad17)), closes [#649](https://github.com/stoic-budget/stoic-budget/issues/649)
* **receipts:** book a prepaid e-invoice at its total, not the amount due ([807ff9b](https://github.com/stoic-budget/stoic-budget/commit/807ff9bb90eb2fd6bd932e9e683fc24204191d3b))
* **receipts:** book a prepaid e-invoice at its total, not the amount due ([54834f8](https://github.com/stoic-budget/stoic-budget/commit/54834f8f5c354296808925d5324af6c1f351d01f)), closes [#1130](https://github.com/stoic-budget/stoic-budget/issues/1130)
* **receipts:** book only the amount still due of a partly prepaid e-invoice ([231cb17](https://github.com/stoic-budget/stoic-budget/commit/231cb17c08e7d2378f602f77e49924524754d7d7)), closes [#1130](https://github.com/stoic-budget/stoic-budget/issues/1130)
* **receipts:** deleting a receipt deletes the expense its approval booked ([140a0f5](https://github.com/stoic-budget/stoic-budget/commit/140a0f590da7b8ab94b992b648a41cb4da71d169))
* **receipts:** deleting a receipt deletes the expense its approval booked ([b9dcf2e](https://github.com/stoic-budget/stoic-budget/commit/b9dcf2ef6e276b04ceab2943f76faaa4b27b207b))
* **receipts:** find the earlier card charge of a fully prepaid e-invoice ([397a6f7](https://github.com/stoic-budget/stoic-budget/commit/397a6f7bd08ccaccfa5cecec06ece446631b4aa1)), closes [#1130](https://github.com/stoic-budget/stoic-budget/issues/1130)
* **receipts:** purge compares file paths as resolved, the Trash view no longer says it is empty above receipts, bulk actions keep what they did ([35ac463](https://github.com/stoic-budget/stoic-budget/commit/35ac4632bfae34f3314e5a9f16f23084488bde02))
* **receipts:** restore never undoes a delete twice, warns of a repeated expense, names its own error ([db134a0](https://github.com/stoic-budget/stoic-budget/commit/db134a03e645d74e94f6cdb9da851b5f0de6de52))
* **receipts:** the duplicate warning never reveals another member's private row ([8820144](https://github.com/stoic-budget/stoic-budget/commit/882014479c19f2d0c0a9356199762bae5a7e030f))
* **receipts:** trash a receipt in one transaction with its expense and audit events ([693be11](https://github.com/stoic-budget/stoic-budget/commit/693be1156ab6f5cf362f4457c60ec8759fe16a1a))
* **receipts:** trash page: wrapped hint, one set of controls, readable Dismiss ([9f40f06](https://github.com/stoic-budget/stoic-budget/commit/9f40f068c6cd9cf74f3db5fc0fcde9a588d65eee))
* redact accepted invitations when an account is forgotten ([e41ab07](https://github.com/stoic-budget/stoic-budget/commit/e41ab07cfa2ff59296fbc29f6cd14cf0ec0fe0f5))
* redact accepted invitations when an account is forgotten ([1d4b915](https://github.com/stoic-budget/stoic-budget/commit/1d4b91593e943f6fb9022254b47f984a6d8e2a12)), closes [#642](https://github.com/stoic-budget/stoic-budget/issues/642)
* **reports:** count a confirmed duplicate once in the Cash flow tables ([51c3faa](https://github.com/stoic-budget/stoic-budget/commit/51c3faa42fe982cd1db94fc09db24d39bf15ba6f))
* **reports:** count a confirmed duplicate once in the Cash flow tables ([28a43f8](https://github.com/stoic-budget/stoic-budget/commit/28a43f8d31427fd31d2df32e0b0e591b26b90269)), closes [#1109](https://github.com/stoic-budget/stoic-budget/issues/1109)
* **reports:** count a paired transfer once in the cash-flow map ([7abe23e](https://github.com/stoic-budget/stoic-budget/commit/7abe23e41a1600f4eccff46073240fb57187f580))
* **reports:** count a paired transfer once in the cash-flow map ([9c4efe4](https://github.com/stoic-budget/stoic-budget/commit/9c4efe4105db7c31e1c29e714a3a46e039dc1fcf)), closes [#1117](https://github.com/stoic-budget/stoic-budget/issues/1117)
* **reports:** keep the last week or quarter in spend over time ([5369a6d](https://github.com/stoic-budget/stoic-budget/commit/5369a6dffbea862ba2c2656463dc21c88d835200))
* **reports:** keep the last week or quarter in spend over time ([155f568](https://github.com/stoic-budget/stoic-budget/commit/155f568e400fea7f0fcab3d4d024338635b2446a)), closes [#1118](https://github.com/stoic-budget/stoic-budget/issues/1118)
* **reports:** leave out loan interest whose payment does not count; cover the list flag ([0a69e0d](https://github.com/stoic-budget/stoic-budget/commit/0a69e0d8b2453f1ecb652a0cc9db5ece42d00049)), closes [#1109](https://github.com/stoic-budget/stoic-budget/issues/1109)
* review of the SMS endpoint ([8e59e63](https://github.com/stoic-budget/stoic-budget/commit/8e59e63b26b7c126786670b5eba0e4867357e63a))
* review of the SMS parser ([b2f4f42](https://github.com/stoic-budget/stoic-budget/commit/b2f4f42e8845f2c71ed6a6a3fadca96c3849ba5b))
* review of the SMS paste dialog ([15eb3f3](https://github.com/stoic-budget/stoic-budget/commit/15eb3f3604980220bd79f24defbc7a663a822c84))
* **review:** one answer per suspected duplicate, even when two arrive at once ([84dfe57](https://github.com/stoic-budget/stoic-budget/commit/84dfe5737d9d6bd634ce27cedd26b64f179af4bf))
* say crypto is at face value with its own flag, not missing_fx ([ce308d6](https://github.com/stoic-budget/stoic-budget/commit/ce308d6f9ddc08181664214e2d842cc2ee655383)), closes [#787](https://github.com/stoic-budget/stoic-budget/issues/787)
* **shell:** full-height pages subtract the strips, and strips keep their own behaviour below 1024px ([8359785](https://github.com/stoic-budget/stoic-budget/commit/835978507d419e7332b29776afe51adca3c5d6c0))
* **shell:** sidebar and pin button stay in view below the top banners ([0f5ebb8](https://github.com/stoic-budget/stoic-budget/commit/0f5ebb8cec109d041e7c95d3854903d2d5195a24))
* **shell:** sidebar and pin button stay in view below the top banners ([966b6c2](https://github.com/stoic-budget/stoic-budget/commit/966b6c20e4aacad9380f3eeb62db4b10c763fce8))
* **sms:** dates in the app's format ([4a39b0b](https://github.com/stoic-budget/stoic-budget/commit/4a39b0ba1f0d5f56cf580a7b2fee2c0a3f413cc2))
* **sms:** palette entry for every member, translated category, a title when nothing was added ([fd261b8](https://github.com/stoic-budget/stoic-budget/commit/fd261b8ca472cc52260783570b7a6ae515b83fa1))
* **sms:** review of the SMS paste dialog ([fb1e310](https://github.com/stoic-budget/stoic-budget/commit/fb1e310fb1ab459e266f0d5b80d94465501018b8))
* **statements:** ?with= of the copies count takes statement ids only ([9ea9d43](https://github.com/stoic-budget/stoic-budget/commit/9ea9d43adb2b2bc06c833cfe96e7474696ac789c)), closes [#671](https://github.com/stoic-budget/stoic-budget/issues/671)
* **statements:** a live copy reached through other copies stands in when its original is trashed ([f6ac14a](https://github.com/stoic-budget/stoic-budget/commit/f6ac14a4c8615b629bceec7938c57d22814a3248)), closes [#671](https://github.com/stoic-budget/stoic-budget/issues/671)
* **statements:** a restore runs the look-alike pass against rows stored meanwhile ([ccd28f4](https://github.com/stoic-budget/stoic-budget/commit/ccd28f4d2dd3cf00ad49fc8af933d07de65b3a69)), closes [#671](https://github.com/stoic-budget/stoic-budget/issues/671)
* **statements:** copies of a trashed statement's rows count while it is in the trash ([88f658b](https://github.com/stoic-budget/stoic-budget/commit/88f658bdc0ea0517059b1725eedc365be3e3af58))
* **statements:** copies of a trashed statement's rows count while it is in the trash ([19cb418](https://github.com/stoic-budget/stoic-budget/commit/19cb4187f7a579d47bb42ff0cefdce3d97795e28))
* **statements:** keep a bank message with its balance and codes hidden ([2b7c86e](https://github.com/stoic-budget/stoic-budget/commit/2b7c86e5fd14d61ad0321f2fcffc0a25d0f50529))
* **statements:** keep a statement file a receipt still names ([0d18a47](https://github.com/stoic-budget/stoic-budget/commit/0d18a47d9a65a4f041852a232d7c8bcab1c2cb02)), closes [#639](https://github.com/stoic-budget/stoic-budget/issues/639)
* **statements:** keep the rows safe when a decimal mark answer re-reads the file ([28e8edc](https://github.com/stoic-budget/stoic-budget/commit/28e8edcb4ec9ff0f38639db116da38492b79f409))
* **statements:** one delete dialog for documents, Cancel deletes nothing ([b86d709](https://github.com/stoic-budget/stoic-budget/commit/b86d7091949a58e45d4f3f987e8552b44340bc51)), closes [#649](https://github.com/stoic-budget/stoic-budget/issues/649)
* **statements:** recheck keeps the lost-row hold until a row is added back ([f8edbaf](https://github.com/stoic-budget/stoic-budget/commit/f8edbaf025b9221083180a8eb2416c77229ffe5c))
* **statements:** repair statements trashed before [#1197](https://github.com/stoic-budget/stoic-budget/issues/1197); restore flags re-worded rows stored meanwhile ([7155ba5](https://github.com/stoic-budget/stoic-budget/commit/7155ba529c39faf41916a511bf8c655291c6ba94))
* **statements:** repair statements trashed before the upgrade and re-check copies on restore ([ebc116b](https://github.com/stoic-budget/stoic-budget/commit/ebc116b32493d9ff1c701d1396a0af2204291adf))
* **statements:** review fixes for the trashed-copies repair and restore re-check ([a817e59](https://github.com/stoic-budget/stoic-budget/commit/a817e598e186471cb64c4430553d3083a40c0a86))
* **statements:** review of the currency mismatch warning ([70c9882](https://github.com/stoic-budget/stoic-budget/commit/70c9882ff72ecd2aae2d156302bb388191bfc3ff)), closes [#675](https://github.com/stoic-budget/stoic-budget/issues/675)
* **statements:** review of the decimal mark question ([15e87a8](https://github.com/stoic-budget/stoic-budget/commit/15e87a8408374e3b9aafd38c10bb7a402999ed6b))
* **statements:** say when a statement is not in its account's currency ([2a4379f](https://github.com/stoic-budget/stoic-budget/commit/2a4379fe066dd4b50e93cbd44229591ec81fb6b6))
* **statements:** say when a statement is not in its account's currency ([a38694b](https://github.com/stoic-budget/stoic-budget/commit/a38694bc2128a109d40352aa9d5cb67e413dd52d)), closes [#675](https://github.com/stoic-budget/stoic-budget/issues/675)
* **statements:** send the decimal mark answer with no body ([8fd07d3](https://github.com/stoic-budget/stoic-budget/commit/8fd07d3a19698d69b441ba815786f503d2181477))
* **statements:** show a statement's figures to its currency's own digits ([701f55a](https://github.com/stoic-budget/stoic-budget/commit/701f55a74ff0840fd8b160c6b721379736f9f027))
* **statements:** the trash warning counts copies outside the selection only ([5bb7cef](https://github.com/stoic-budget/stoic-budget/commit/5bb7cefc9adc9eb537256176bcaa7769444a4472)), closes [#671](https://github.com/stoic-budget/stoic-budget/issues/671)
* **statements:** three overlapping statements through the trash count each payment once ([cd96981](https://github.com/stoic-budget/stoic-budget/commit/cd969816c6c7d1ea6039734b2d0ea1dabd9aea15)), closes [#671](https://github.com/stoic-budget/stoic-budget/issues/671)
* **statements:** trash and restore of overlapping statements count each payment once ([98adb07](https://github.com/stoic-budget/stoic-budget/commit/98adb07ca23db657eadb13fd377eef6c77994026)), closes [#671](https://github.com/stoic-budget/stoic-budget/issues/671)
* **storage:** a shared link to a file in the trash answers not found ([2770ce2](https://github.com/stoic-budget/stoic-budget/commit/2770ce20bff01fedfeb3e8832f10b4de29fc81a5))
* **storage:** a shared link to a file in the trash answers not found ([cc2aacb](https://github.com/stoic-budget/stoic-budget/commit/cc2aacbca91f9dc5930e1686dbd19b3b756d60d4))
* **storage:** show Download only to those the server lets download the file ([68cbde5](https://github.com/stoic-budget/stoic-budget/commit/68cbde50c096f814193551c256dfcc06e9f737b4))
* **storage:** show Download only to those the server lets download the file ([a98a9f2](https://github.com/stoic-budget/stoic-budget/commit/a98a9f2ca99c642970918fd5d39d770f9507c122))
* **storage:** show each file's role and share controls as the access rules give them ([36eeaa7](https://github.com/stoic-budget/stoic-budget/commit/36eeaa7fe9560835da61bfe7faabedd2c9020a2b))
* **storage:** show each file's role and share right as the access rules give them ([f281e06](https://github.com/stoic-budget/stoic-budget/commit/f281e06ab4920d7d4ebbeae50fb728c84627fd6b))
* **storage:** take the uploader, the list and the page's share controls from the same rules ([84cd7ba](https://github.com/stoic-budget/stoic-budget/commit/84cd7babd2f135a7ecdf5f1f9c62a01946815937))
* **subscriptions:** count partly paid bills in the charge calendar ([b1d7fd3](https://github.com/stoic-budget/stoic-budget/commit/b1d7fd34c4626f94d1103737b84f96df5f759de1))
* **subscriptions:** count partly paid bills in the charge calendar ([438a1d4](https://github.com/stoic-budget/stoic-budget/commit/438a1d4e62afce3576bd63a55599b1fb4b32bfc4)), closes [#1122](https://github.com/stoic-budget/stoic-budget/issues/1122)
* **subscriptions:** keep the billing day, so the 31st comes back after February ([004a4ed](https://github.com/stoic-budget/stoic-budget/commit/004a4edc71e9e8b9360bd29c032fc52c5f65184a))
* **subscriptions:** the charge calendar names currencies without a rate ([734a64e](https://github.com/stoic-budget/stoic-budget/commit/734a64ee31a79cc8c31c0f906f93bd593b234a7e))
* **tax:** a VAT status applies from a day, and rows before it keep theirs ([a0b4646](https://github.com/stoic-budget/stoic-budget/commit/a0b4646fe832aa261ca12b298ea48f135d3ad787))
* **tax:** an invoice's payment carries the VAT the invoice charged ([30f2adc](https://github.com/stoic-budget/stoic-budget/commit/30f2adc5cf3da29b86241a75a05932d1929c35cf))
* **tax:** an invoice's payment carries the VAT the invoice charged ([1c4b0af](https://github.com/stoic-budget/stoic-budget/commit/1c4b0af9471aeeb66e645712120ffa16c067bf58)), closes [#1127](https://github.com/stoic-budget/stoic-budget/issues/1127)
* **tax:** assess an edited row on the save's own connection ([02b010b](https://github.com/stoic-budget/stoic-budget/commit/02b010b228e05159463f0542cdb1a48beab2e2da))
* **tax:** assess an edited row on the save's own connection ([6b8d3c1](https://github.com/stoic-budget/stoic-budget/commit/6b8d3c14ad46ea0d6d2d569c5e7f9f602d479349))
* **tax:** clear an invoice row's figures before pricing it again after commit ([40b4af6](https://github.com/stoic-budget/stoic-budget/commit/40b4af6e0e1cb8d9b76c6f99f9ce17fa403d5833)), closes [#1127](https://github.com/stoic-budget/stoic-budget/issues/1127)
* **tax:** count a row that fails in the backfill and always write the audit event ([3702ffd](https://github.com/stoic-budget/stoic-budget/commit/3702ffd18491ca862859fdb36c4bbb8e1b75d625))
* **tax:** flag rows confirmed after their VAT return was filed ([07292fa](https://github.com/stoic-budget/stoic-budget/commit/07292fa90c4733b88213b2513e300ffd9c2cf1e0)), closes [#669](https://github.com/stoic-budget/stoic-budget/issues/669)
* **tax:** index a workspace's rows by statement for the restore stamp ([79b79ae](https://github.com/stoic-budget/stoic-budget/commit/79b79aed40f7d631d800d92a2b26d503a19a6eab)), closes [#669](https://github.com/stoic-budget/stoic-budget/issues/669)
* **tax:** invoice payments carry their invoices' VAT rate by rate ([1a7a255](https://github.com/stoic-budget/stoic-budget/commit/1a7a2551d09b8e59df27be2e8ff6a83ed893d404))
* **tax:** invoice payments carry their invoices' VAT, rate by rate ([f28bea0](https://github.com/stoic-budget/stoic-budget/commit/f28bea0ab669840b5a77a2d84523469d50e23746))
* **tax:** invoice VAT only on a row that is exactly that invoice's payment ([d77caf6](https://github.com/stoic-budget/stoic-budget/commit/d77caf63aaee043f1470c8573e9733da3c6ccda6)), closes [#1127](https://github.com/stoic-budget/stoic-budget/issues/1127)
* **tax:** keep a private refund on its side, and lock a category's type ([2919c48](https://github.com/stoic-budget/stoic-budget/commit/2919c485073bd0a6d482406182bb87c25479ecd3)), closes [#1128](https://github.com/stoic-budget/stoic-budget/issues/1128)
* **tax:** keep hand-picked rates, and name invoice payments still on the engine's VAT ([cf283ca](https://github.com/stoic-budget/stoic-budget/commit/cf283cadd85714fb8ddede45cef2d4a9e9dbd4ad)), closes [#1127](https://github.com/stoic-budget/stoic-budget/issues/1127)
* **tax:** keep the confirm time on every save, stamp the real moment ([17c197b](https://github.com/stoic-budget/stoic-budget/commit/17c197b1607c21673b8a71b54c176e8d423ddf72)), closes [#669](https://github.com/stoic-budget/stoic-budget/issues/669)
* **tax:** list a filed return's missing rows by reason, never by an unrelated edit ([8648660](https://github.com/stoic-budget/stoic-budget/commit/86486602a2f6e3de34c00d88d6e10b05b13b00ed)), closes [#669](https://github.com/stoic-budget/stoic-budget/issues/669)
* **tax:** list every row a filed return does not hold, by any route ([f4bac26](https://github.com/stoic-budget/stoic-budget/commit/f4bac26319598b946e44edf7728e564e83e1898d)), closes [#669](https://github.com/stoic-budget/stoic-budget/issues/669)
* **tax:** list rows a filed VAT return does not hold, with the reason ([88c97a5](https://github.com/stoic-budget/stoic-budget/commit/88c97a5336562e915812d55cbc571e1f7c9bd831))
* **tax:** list rows moved into a filed period or taxed after filing ([ed51f81](https://github.com/stoic-budget/stoic-budget/commit/ed51f813ddbbe4f2813bea00022a64ffe9ab0049)), closes [#669](https://github.com/stoic-budget/stoic-budget/issues/669)
* **tax:** lock an invoice payment's row without deadlocking, and let it qualify again ([489fe94](https://github.com/stoic-budget/stoic-budget/commit/489fe94bf8ef56139c1bcb7d880368f11ce2088d)), closes [#1127](https://github.com/stoic-budget/stoic-budget/issues/1127)
* **tax:** look up the day rate of an invoice payment only after commit ([3e8832d](https://github.com/stoic-budget/stoic-budget/commit/3e8832d31556621d05b6679f9c64e5474a990498)), closes [#1127](https://github.com/stoic-budget/stoic-budget/issues/1127)
* **tax:** put a refund on the side of the purchase or sale it undoes ([10904fa](https://github.com/stoic-budget/stoic-budget/commit/10904fa1c5790e6338f4d51c0deeeb062cf9c69a))
* **tax:** put a refund on the side of the purchase or sale it undoes ([f2bf03d](https://github.com/stoic-budget/stoic-budget/commit/f2bf03db28d574188ce6f5fff00ab35d4e4a43e4)), closes [#1128](https://github.com/stoic-budget/stoic-budget/issues/1128)
* **tax:** reject unknown options in the VAT backfill command ([03a30d1](https://github.com/stoic-budget/stoic-budget/commit/03a30d1e224355bdc88c1f7d7ac1a615802a18bf))
* **tax:** review of the invoice VAT split ([#1127](https://github.com/stoic-budget/stoic-budget/issues/1127)) ([7f8f261](https://github.com/stoic-budget/stoic-budget/commit/7f8f261ef6ea110bea682fd52e6cf3b42596f4db))
* **tax:** rows created without VAT are assessed on insert; attached receipts reassessed ([3fc84ab](https://github.com/stoic-budget/stoic-budget/commit/3fc84ab1e9f9a5d59b9cb24d1386928c53bec670))
* **tax:** show the confirm day in the reader's own calendar ([86d0c7f](https://github.com/stoic-budget/stoic-budget/commit/86d0c7f05b9a8e2b4dab9eaa4c3a40b4009cb5f7)), closes [#669](https://github.com/stoic-budget/stoic-budget/issues/669)
* **tax:** split and budget categorising resolve tax in their transaction ([24e220d](https://github.com/stoic-budget/stoic-budget/commit/24e220d53c17d3c25374d84750f8051232be7113))
* **tax:** take the filing time from the database clock ([197f1c0](https://github.com/stoic-budget/stoic-budget/commit/197f1c0b56f957c090886d4d0e3c4f283e5ca6e3)), closes [#669](https://github.com/stoic-budget/stoic-budget/issues/669)
* **tax:** the VAT backfill compares only the figures, and warns about filing ([29d4a89](https://github.com/stoic-budget/stoic-budget/commit/29d4a89c0316c95eed57e7f70d14f71f53717438))
* **tax:** the VAT return says how many rows of the period have no category ([10cfc67](https://github.com/stoic-budget/stoic-budget/commit/10cfc67e04d697d1d11e4771ced1ab15d1fe5d4d))
* **telegram:** keep the price that follows a phone number ([6a12ffe](https://github.com/stoic-budget/stoic-budget/commit/6a12ffec94c999875a7aecff64363e884fc74c4a)), closes [#1138](https://github.com/stoic-budget/stoic-budget/issues/1138)
* **telegram:** read "1 500" and the price, not a number in the name ([b3d08c9](https://github.com/stoic-budget/stoic-budget/commit/b3d08c9b99facc2999a919fa6d22e170c1a0f245))
* **telegram:** read "1 500" and the price, not a number in the name ([959c8f8](https://github.com/stoic-budget/stoic-budget/commit/959c8f81faf6ec494ad72e67a6d3de1dd125bbe2)), closes [#1138](https://github.com/stoic-budget/stoic-budget/issues/1138)
* **telegram:** refuse a chat line whose price is a guess ([bf3ef99](https://github.com/stoic-budget/stoic-budget/commit/bf3ef99bb0db774fed6045b26b46c2e2591e9675)), closes [#1138](https://github.com/stoic-budget/stoic-budget/issues/1138)
* **telegram:** scheduled reports cover the period that ended; /report always answers ([28087d2](https://github.com/stoic-budget/stoic-budget/commit/28087d2d6044b78f2312d90ddf90565ccc05914a))
* **telegram:** the delete button says when the receipt's expense went too ([31a4eea](https://github.com/stoic-budget/stoic-budget/commit/31a4eea38484350cbb146d8db102b664561d1a0a)), closes [#649](https://github.com/stoic-budget/stoic-budget/issues/649)
* the assistant's forecast, subscriptions and receivables name currencies counted at face value ([60b9ac3](https://github.com/stoic-budget/stoic-budget/commit/60b9ac37e1b37f02be135852c405033fd5dffd30)), closes [#787](https://github.com/stoic-budget/stoic-budget/issues/787)
* **transactions:** "not a duplicate" refuses a row of a statement in the trash ([4c234a2](https://github.com/stoic-budget/stoic-budget/commit/4c234a27d97577d05b1824dcc15a18b812460a99)), closes [#671](https://github.com/stoic-budget/stoic-budget/issues/671)
* **transactions:** a seller by its first distinctive word, and the closest pairs first ([52f0392](https://github.com/stoic-budget/stoic-budget/commit/52f039230ac95a5b5fecb9c3fbee4d44568e2b56)), closes [#1130](https://github.com/stoic-budget/stoic-budget/issues/1130)
* **transactions:** bound the undo lock wait and drop a connection that may hold it ([bc5edce](https://github.com/stoic-budget/stoic-budget/commit/bc5edce48c4c31bc10ecd2f81f4629d9382d48c6)), closes [#1113](https://github.com/stoic-budget/stoic-budget/issues/1113)
* **transactions:** copies of a deleted row get an original instead of staying hidden ([7238afd](https://github.com/stoic-budget/stoic-budget/commit/7238afdbf21a2ea9b22fac2a72d158899a62a6f3))
* **transactions:** fingerprint and history compare KWD amounts to the fils ([3af0465](https://github.com/stoic-budget/stoic-budget/commit/3af04656a01624af6798921131839b4b2ad88a6b)), closes [#1139](https://github.com/stoic-budget/stoic-budget/issues/1139)
* **transactions:** its own error for linking a coin move to another coin or a bank row ([c63cb80](https://github.com/stoic-budget/stoic-budget/commit/c63cb80e19edf85a91cefd8872c80168fb895149)), closes [#695](https://github.com/stoic-budget/stoic-budget/issues/695)
* **transactions:** keep a transfer mirror with its row on every path ([eebab03](https://github.com/stoic-budget/stoic-budget/commit/eebab033c098d9240b42348c1af1172b537fc9f8)), closes [#1114](https://github.com/stoic-budget/stoic-budget/issues/1114)
* **transactions:** know a seller in cut bank names, and pair repeats in two phases ([fa1cb06](https://github.com/stoic-budget/stoic-budget/commit/fa1cb06b0417993c284b953c408d2ad20e2715a5)), closes [#1130](https://github.com/stoic-budget/stoic-budget/issues/1130)
* **transactions:** link an exchange move to its chain transfer by hand ([5bd56ae](https://github.com/stoic-budget/stoic-budget/commit/5bd56aed6bcdb403efaf6e3a94ef01b9cd3dfa51)), closes [#695](https://github.com/stoic-budget/stoic-budget/issues/695)
* **transactions:** mirror review follow-ups ([4f10051](https://github.com/stoic-budget/stoic-budget/commit/4f10051083254129ea186708c00704159e60e130)), closes [#1114](https://github.com/stoic-budget/stoic-budget/issues/1114)
* **transactions:** one undo of a row at a time, without holding the pool ([eed3201](https://github.com/stoic-budget/stoic-budget/commit/eed3201d0a7a75499b98f878cc5f8786320f720f)), closes [#1113](https://github.com/stoic-budget/stoic-budget/issues/1113)
* **transactions:** pair repeats closest-first, and look far back only for the seller ([52c54f4](https://github.com/stoic-budget/stoic-budget/commit/52c54f43f99c6f7801f9e1efa2247d89b524aefd)), closes [#1130](https://github.com/stoic-budget/stoic-budget/issues/1130)
* **transactions:** split and edit amounts in the row currency's minor units ([fe5798c](https://github.com/stoic-budget/stoic-budget/commit/fe5798c72662dc10929f263dd9e9c23b8bb28237)), closes [#1139](https://github.com/stoic-budget/stoic-budget/issues/1139)
* **transactions:** the booked other leg of "transfer to account" goes with its pair ([d55f645](https://github.com/stoic-budget/stoic-budget/commit/d55f64572205e244f566f9170c63d22ef8ec0ee8))
* **transactions:** the booked other leg of "transfer to account" goes with its pair ([f008b10](https://github.com/stoic-budget/stoic-budget/commit/f008b10cf0e463663e1d62f2507da1f968be9b81)), closes [#1114](https://github.com/stoic-budget/stoic-budget/issues/1114)
* translate the SMS re-read error, sort the contracts export ([35dad52](https://github.com/stoic-budget/stoic-budget/commit/35dad524193c7d5595cc4dc3be6a1bf5afa29ae8))
* **trends:** the integrations' forecast counts days nothing was spent ([2a68756](https://github.com/stoic-budget/stoic-budget/commit/2a6875616d8a66d70ba62cbc40e927838ac1c77c))
* **ui:** filter chips in token colours, readable in dark ([a9399f0](https://github.com/stoic-budget/stoic-budget/commit/a9399f0971a4f0a2b61b4127dd4979310ef971f6))
* **ui:** filter chips in token colours, readable in dark ([c42fee3](https://github.com/stoic-budget/stoic-budget/commit/c42fee3491aa9982c8c3083e8bf6cae8cb2bfa11))
* **ui:** filter chips keep the chosen tile on hover and focus, ink text for both ([e139856](https://github.com/stoic-budget/stoic-budget/commit/e1398560818c85e5ca30499b4fc77175c90fb34b))
* **ui:** fluid layer review — rows highlight, header gap, reduced motion ([cece453](https://github.com/stoic-budget/stoic-budget/commit/cece453eb6deeec3284326d95a83d35b90202121))
* **ui:** fluid layer review — rows highlight, header gap, reduced motion ([8776e70](https://github.com/stoic-budget/stoic-budget/commit/8776e70709fa8da8662a3482f680c8f02031e1b7))
* **users:** audit redaction test runs in its own database; skip non-object meta ([4327410](https://github.com/stoic-budget/stoic-budget/commit/432741001c45c74201e9e71abb2e4176f4bc1e84)), closes [#1213](https://github.com/stoic-budget/stoic-budget/issues/1213)
* **users:** redact a forgotten account's address in the audit trail ([79def6e](https://github.com/stoic-budget/stoic-budget/commit/79def6e5e406c7ea31432cfff3bece916fe0f0c1)), closes [#1213](https://github.com/stoic-budget/stoic-budget/issues/1213)
* warn when a metal's automatic quote is more than 3 days old ([de843d6](https://github.com/stoic-budget/stoic-budget/commit/de843d64d4b01344f0ed7632121f0eab9c992f3d)), closes [#696](https://github.com/stoic-budget/stoic-budget/issues/696)
* warn when a metal's automatic quote is stale ([709c779](https://github.com/stoic-budget/stoic-budget/commit/709c7793400dc7502615699e24785a186a562645))
* **workspaces:** a deleted workspace's local backups and reports folder go too ([43e6390](https://github.com/stoic-budget/stoic-budget/commit/43e63908e394157ab64e7c408ab8c43d8d013caa)), closes [#642](https://github.com/stoic-budget/stoic-budget/issues/642)
* **workspaces:** deleting a workspace deletes all its files, and says so ([67f5f4f](https://github.com/stoic-budget/stoic-budget/commit/67f5f4fe55bbd9c5d8439b9019d73c37d14ed67d))
* **workspaces:** deleting a workspace deletes all its files, said plainly ([b7cc009](https://github.com/stoic-budget/stoic-budget/commit/b7cc009c194a662a3a19bfaf0299fb51d8812efd)), closes [#642](https://github.com/stoic-budget/stoic-budget/issues/642)
* **workspaces:** each tab keeps its own open workspace ([1f1b925](https://github.com/stoic-budget/stoic-budget/commit/1f1b925bdeb9d199358c2095cb27cd21188c9ec1))
* **workspaces:** never delete another workspace's file named in a twisted shape ([64797d3](https://github.com/stoic-budget/stoic-budget/commit/64797d32fefa081c4c217e03f6219d3ecae0fb9e)), closes [#642](https://github.com/stoic-budget/stoic-budget/issues/642)
* **workspaces:** remote backup removal only for WebDAV, capped in time; honest hint ([0d9e50f](https://github.com/stoic-budget/stoic-budget/commit/0d9e50f8e5dfbc412d511e76ee1d9118e7a5f8b8)), closes [#1214](https://github.com/stoic-budget/stoic-budget/issues/1214)
* **workspaces:** remove only regular files inside uploads after a delete ([0def1d4](https://github.com/stoic-budget/stoic-budget/commit/0def1d46674fee0ddbd5bcfbb30a9ddfb0dafc8e)), closes [#642](https://github.com/stoic-budget/stoic-budget/issues/642)
* **workspaces:** tax links open Taxes, typed input survives tab switches, skeleton matches ([aa17f7a](https://github.com/stoic-budget/stoic-budget/commit/aa17f7abbc0214f3b91f5de9d7697f2003b3a99a))


### Reverts

* three-decimal currencies in table imports ([3a2ec10](https://github.com/stoic-budget/stoic-budget/commit/3a2ec1067720bbb8449e9a954ec4b1099d733de6)), closes [#1139](https://github.com/stoic-budget/stoic-budget/issues/1139)

## [Unreleased]

### Added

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
- **Type an expense**: "coffee 4.50", "taxi 15 EUR", "такси 1500 тг" books a manual expense dated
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

- Cross-statement duplicate detection no longer matches rows from two different accounts: the same
  coffee on two cards is two coffees. Overlapping re-imports of one account are still caught.
- The AI result is applied only where rules, keywords and your corrections found nothing; the
  statement import and the custom-table conversion now agree on that order.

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
  - `ПРОСМОТР_ДОКУМЕНТА_ТРАНЗАКЦИЙ.md` - Russian user guide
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
- `docs/ПРОСМОТР_ДОКУМЕНТА_ТРАНЗАКЦИЙ.md` - Russian documentation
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
