# Project rules

## UI copy: no explanatory filler

The owner finds helper remarks "claudey". In anything a user sees (pages, cards,
tiles, empty states, toasts, error and success messages):

- Show labels, numbers, dates and short statuses only ("claimable", "no budget",
  "3 days", "not yet reimbursed").
- Do not add sentences that explain how the app works, reassure, or teach:
  e.g. "Counts toward your Giving budget, not personal spending",
  "Every decision teaches the app", "Swipe right to accept, left to reject",
  "Kept outside personal spending", "Tracked separately from everyday spending".
- No page subtitles that describe the page. No "how to" hints under controls.
- Messages are a few words: "Trip saved", "Removed", "Name and dates needed."
- Titles and labels are nouns, not questions or phrases that talk to the user:
  "Spending" not "Where it went", "Recipients" not "To whom", "Learned" not
  "What it has learned", "Members" not "Who can sign in", "AI accuracy" not
  "How often you kept the AI's suggestion", "November" not "Spent in November".
- Exception: a warning the user must act on and can't recover from
  (e.g. a key shown only once) may stay, in as few words as possible.

Explanations belong in chat replies, SETUP.md or code comments, not in the UI.

## Product rule: Wise top-ups are never spending

Moving money into Wise is a transfer. Only Wise spending counts.

- A bank payment into Wise is a **transfer**: PayNow, bank transfer or card, from any
  bank, to the Wise balance or a Wise jar/group. This holds for parsed alerts and for
  bank alerts the AI reads. It never goes in a trip or budget.
- Wise's own top-up emails are ignored, in all three formats: "Money added to your
  account", "You've added to your balance" and "<amount> added to <jar>".
- **Spending** is a Wise card purchase ("You spent …", or "… spent at X by <member>"
  from a shared jar) or a Wise transfer to someone else ("… is now in X's account").
  When a top-up funded that transfer, `mergeWiseLegs` folds the two into one spend.
- Code: `isWiseTopUpTxn` and `isWiseTopUpEmail` (src/lib/pipeline/wise.ts), applied
  in `processEmail`. Amount-based dedupe skips top-ups. Tests are in tests/wise.test.ts
  and the 0035 block of tests/db/dedupe_test.sql. If Wise adds a new email format,
  extend `isWiseTopUpEmail` and add a fixture.

## Product rule: Coinhako deposits are transfers

A bank payment into Coinhako ("SBI COINHAKO TECH PL", "HAKO TECHNOLOGY PL") moves money
between the owner's own accounts. It is a **transfer**: not spending, not investment, no
category, no trip, no Review. The BTC buys paid from the Coinhako wallet are the investment.

- Code: `topUpNote` (src/lib/pipeline/topups.ts), the same path as Wise top-ups, applied in
  `processEmail` for parsed alerts and alerts the AI reads. Amount dedupe skips these rows.
  Coinhako's "Your bank deposit has been credited" email is ignored.
- Tests: tests/pipeline.test.ts, tests/wise.test.ts and the 0037 block of
  tests/db/dedupe_test.sql. If Coinhako's PayNow name changes, extend `COINHAKO` and the
  0037-style clean-up.

## Payment processors are not merchants

"FOMO PAY PTE. LTD.", "STRIPE PAYMENTS SING" and similar name only the processor. One
spend's category says nothing about the next, so `isPaymentProcessor` keeps them out of
past-decision matching and learned merchant facts.

## Product rule: Settle-up and Interest (transfers to a partner)

Two monthly transfers to the owner's partner are not ordinary spending:

- **Settle-up**: paying her back for household spend she already made. Allocation household,
  pot `settle`. Listed on its own in Household, but never counted in household or monthly
  spending or plan lines, because her spend is counted where it happened.
- **Interest**: interest on money she keeps with him. Allocation personal, never household.
- The category fixes the allocation (`allocationForCategory`, src/lib/pipeline/categorize.ts),
  on save, on ingest and in AI suggestions. `isSettleUp` (src/lib/server/summary.ts) keeps
  settle-ups out of totals.
- Both go to the same person, so a transfer to a person is never auto-filed by payee: it waits
  in Review, with Settle-up and Interest in the quick picks. The AI only suggests.
- Tests: tests/settle.test.ts and the 0038 block of tests/db/dedupe_test.sql.

## Household: the partner's allowance vs other household costs

"Household" holds three pots. Only `allowance` is the budget the owner gives his partner.

- `allowance` (default): counts against her budget and in Monthly.
- `bills` (categories Bills, Insurance, House insurance): household costs outside her
  budget, shown under Bills on the Household page, counted in Monthly.
- `settle` (Settle-up): outside her budget and outside Monthly (see above).
- House insurance forces Household like Settle-up (`allocationForCategory`).
- Auto-filing: an active `merchant_rules` row (auto_accept, category) files that exact merchant
  key with no Review, in `ingestEmail`. The owner's home policy has one (0039, matched by hash so
  the policy number stays out of the repo). Never put policy or account numbers in code or tests.

## Second mailbox: BCA alerts

myBCA alerts go to the owner's second Gmail. A second copy of apps-script/Code.gs runs there
with script property `ONLY=bca`: it searches only BCA senders and posts with `source: "bca"`.
`script_heartbeats` has one row per (user, source) (0040), so each copy is monitored on its own;
the home "hasn't checked in" banner watches `main` only. BCA is a bank sender (alerts are the
payment leg). Parser `bca` (src/lib/pipeline/parsers.ts) reads myBCA's "Internet Transaction
Journal" table: QRIS → spend at the merchant; transfer to someone → spend to a person (Review);
transfer to an account in the owner's own name → transfer; the transfer fee → its own small
spend. WIB times. Unknown types go to the AI reader. Fixtures (anonymised): tests/fixtures/bca.ts. Money words include Indonesian
(pembayaran, transaksi) and "Rp 123.400" counts as 123400.

Code.gs reaches both Google accounts through the **Apps Script** workflow (clasp tokens only in
the GitHub environment `apps-script`, secrets CLASPRC_MAIN / CLASPRC_BIZ). Never print tokens or
script ids in its logs (the repo is public). Keep Code.gs backward compatible: an old copy may
still be running, and a push must not need new Gmail permissions without telling the owner.

## Google Sheet export

apps-script/Sheet.gs is bound to the owner's household sheet (menu Tracker → Update month…). It
rewrites one month of the "Splitwise expenses" tab (A:G only): the partner's Splitwise expenses she
paid (shares as Splitwise gives them) + the owner's confirmed Household spends in the allowance pot
from `GET /api/sheet/household?m=YYYY-MM` (no Bills, no Settle-up), shares ±half so the tab's paid
formulas (one column if G>F, the other if G<F) mark the payer. Keys have a scope (0041): `sheet` keys
read only that endpoint; `ingest` keys only post emails. Preview before writing, read-back check
after. Keep names, the sheet id and Splitwise ids out of the repo.
