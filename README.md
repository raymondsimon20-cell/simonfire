# SimonFIRE

SimonFIRE is a personal portfolio, income, and allocation tracker for Schwab accounts. It combines live brokerage data, imported accounting records, saved balance history, and review tools to explain portfolio equity, income, spending, and funding.

## Ledger reading view

The ledger opens with cash↔margin bookkeeping and confirmed transfers between your accounts hidden. **Show internal movements** reveals those rows without changing totals, and the switch survives refresh. Each account includes its incoming/outgoing transfer cash; All accounts cancels both sides while retaining explicit transfer fees. External funding withdrawals appear separately from actual expenses. Unknown cash and broken matches remain visible, excluded from confirmed totals, with an unconfirmed amount.

**Transfer review** supports equal pairs, split groups and an explicitly documented fee on a single outgoing leg. Automatic matching requires a shared broker reference and unique, balanced opposite cash legs; matching amounts/dates alone only suggest a review. Open a record to distinguish external funding, an actual expense, bookkeeping, or an account transfer. Saved groups can be unlinked and repaired, with original categories restored. Decisions survive sync, shared-preference loading and backup/restore.

**Cash & margin reconciliation** compares saved Schwab cash/debt observations against all economic activity between the observations, independently of search/category filters. It shows opening and closing cash, margin change, ledger change, pending records and the unexplained difference for each account. A combined bridge requires matching observation dates for every account. The running funding register uses cash minus margin debt; missing opening observations and pending activity remain unknown. Balance agreement does not prove complete history or intraday sequence.

Filters cover account, dates, category, symbol, amount, description and tags, with clear-all and removable chips. Monthly summaries use all matching activity even when internal rows are hidden. A dividend header separates posted receipts from estimated remaining income for the selected account/month. Phones use transaction cards; desktops use a table. CSV export includes every visible matching record, its cash classification and saved transfer group, including rows not yet loaded. Category cleanup and rules sit under a collapsed tools section.

## Allocation and signal evidence

Allocation opens with a comparison of current and target bucket weights, bucket purposes, and a preview of where the next contribution goes. The calculator uses long holding market values, excluding cash, shorts and options. It shows actual proposed post-buy weights separately from targets, requested funding, account-limited usable funding, and unallocated dollars. Add-money plans fill bucket shortfalls; full rebalances disclose the trims needed to fund extra buys. Bill reserves and the 50% equity planning floor remain account-specific.

**Rebalance Insights** feeds the calculator with six factors: discount to the selected 50/100/200-day SMA, issuer market-price total return over 12 or 24 months with reinvested distributions, market-price distribution rate, CEF NAV discount, account-specific Schwab maintenance, and catch-up to target size. Per-bucket weights total 100%; factor explanations show their rules, dates, sources and evidence coverage. Missing, stale or inapplicable evidence earns no points and its weight is not reassigned. Score weighting can be disabled while retaining eligibility and size-gap checks. Historical priority is not a probability of profit.

Current and target allocation appear side by side. Expand a bucket to review each holding's value, yield, current weight, target and difference. Holding targets can be entered as a percentage of the bucket or portfolio; the saved target is always a share of its bucket. Blank means Auto: remaining weight is shared equally. Zero excludes that holding from new buys. Custom targets apply across sizing methods and cannot total more than 100% in a bucket. Unused capacity remains cash. Insights supports sortable evidence columns and 50/100/200-day SMA controls.

**Evaluate a ticker** reads a held or new equity/fund's Schwab quote and price history. Confirm its bucket to include it in the destination account's calculator at its actual owned value, or zero for an unheld candidate. Research never creates owned shares. Saved include/exclude groups, minimum scores and **Focus Mode** apply across sizing methods. Focus selects the top eligible tickers across funded buckets and respects the tighter per-ticker size limit; unused bucket budgets remain cash.

**Return, income, NAV & maintenance evidence** accepts documented entries or a validated JSON import. Returns require dated issuer periods and reinvested market-price methodology; NAV discounts require same-date price/NAV; maintenance requires the destination account's broker evidence. Imports remain labeled user-entered. Quotes expire after seven days, returns/income after 45 days, NAV after ten days and maintenance after seven days. The existing Schwab integration supplies quotes/history; it does not establish complete distribution history, issuer NAV, per-ticker maintenance or account DRIP elections. Source links and supported capabilities are shown in the app.

The **Holdings guide** includes searchable portfolio assignments and a reference catalog based on the user-selected [P2P example](https://p2ptrain-cpswo7uz.manus.space/tools), with issuer sources linked in the app. It distinguishes strategy buckets from embedded leverage and preserves account-specific choices. Cadence is labeled as observed only after four distinct payment dates, or as a sourced issuer policy. DRIP elections and issuer-plan participation can be recorded with dated account evidence; they remain unverified user records and become stale after 90 days. Issuer plan terms never imply an account election. No reference portfolio prices, yields or margin rates are copied.

Allocation uses dated 50/100/200-day averages plus 1/3/6-month price momentum, average slopes, RSI and available volatility/drawdown evidence. Signals expose their score components, confidence and entry warnings. Incomplete, stale, future-dated, anomalous or extended signals cannot qualify for priority buys. Older snapshots still work with reduced confidence; sync adds the new history fields without another market-data request. These measures describe price history, excluding distributions.

Every bucket assignment displays its source, confidence and risk flags, with editable account-specific overrides that persist through sync. Unrecognized Growth fallbacks require review before priority allocation. Income from a ticker assigned to different buckets is attributed proportionally. Buy plans enforce a configurable per-ticker concentration ceiling (20% by default), including holdings across buckets; dollars that cannot fit remain unassigned. AI shortlists use the same eligibility checks.

## Portfolio protection

**Find best protection** evaluates every holding in the selected Schwab account, including historical QQQ exposure, existing puts, debt, financing, maintenance and the equity floor. A best tested protection choice remains visible whether the account is unhedged or HOLD is preferred. Automatic roll selection follows current inventory and picks the next expiring supported put; the review links the existing close leg with the replacement and shows net cost. Each account is evaluated independently. Estimates use the supported QQQ hedge universe and a bounded search, not a guarantee or a search of every market contract. Missing broker evidence remains visible, and all orders require Schwab preview and user confirmation.

## Everyday use and responsiveness

Schwab is the sole live brokerage. One shared **Sync Schwab** action refreshes all authorized accounts, with consistent progress and reconnect status across screens. Concurrent clicks join the same request; disconnected sync never changes saved prices. PDF and CSV imports remain available for historical records.

Desktop navigation uses a compact horizontal bar for daily activity, with Plan and More menus for the remaining pages. Full-width tables keep balances and transaction details together. The account selector, date range, privacy controls and actual device-save status share a consistent toolbar. On phones, Today, Positions, Transactions, and Protection stay in the bottom bar; More opens every page with a short description. Search (Ctrl/⌘K or `/`) searches the selected account’s complete history and opens the exact holding or transaction. It performs no record scan while closed or with a blank query.

Today opens with a portfolio balance sheet, performance summary, account cards, full-width top positions and recent transactions. Income-plan assumptions and funding review remain available in an expandable section below the main data. **Worth fixing** is the single list of record problems, limited to those that can make a total wrong (possible duplicates, dividends without a symbol, sales without P/L, uncategorized cash); it disappears when there are none. A next step appears only for missing plan targets, no sync for three days, margin or position limits, and protective puts in progress. The bell is reserved for put rolls that are due and connection errors. Income reconciliation and statement imports load when opened. Position searches reuse calculated holding metrics. Transactions mount only the active desktop/mobile layout and start with 200 records; Load more adds 200. Bulk review and CSV exports still cover all matching records, including unloaded rows. A selected account also filters Today’s account cards, and the choice stays after a reload or a Schwab sync; imports, resets and restores return to All accounts.

Transactions has one search for symbols and descriptions. Choosing a data problem there (duplicates, missing tickers, missing P/L) covers all history, whatever date range is selected. Positions searches symbols and names, and each dollar and % label sorts on its own. Phones open readable holding cards with sorting and an optional table view. The dividend calendar lists the three largest payments per day; select “+N more” for the rest. Cash Flow exports every matching row, not only the rows on screen.

Protection runs its existing deterministic calculations in a background worker. Material changes cancel older work; pending or stale results cannot prepare an order. A deferred fallback supports single-file exports and browsers without workers, although an individual engine call can still pause that fallback. The worker improves responsiveness rather than changing numerical calculations or execution gates. Pages preload on intentional hover/focus, respecting the browser’s data-saving preference.

Sample-price simulation is restricted to sample data. A disconnected broker never randomizes saved live/imported prices or falsely refreshes their timestamps. Dialogs support keyboard focus containment, Escape, focus restoration, and reduced-motion preferences.

Performance checks: run `npm run build && npm run check:startup` to check that Today’s startup dependency graph excludes statement-import/PDF tools. `npm run benchmark:position-search` compares repeated filter calculations on 160 synthetic holdings and 12,000 transactions; it is not a network or whole-app speed claim. `npm run test:holdings-metrics` checks that the one-pass holding calculations match the per-holding version. Worker tests check result equivalence, cancellation and stale-request handling.

## Pages and workflows

- **Today** — plan health, net equity, margin, income coverage, equity growth, transaction changes, account summaries, and funding review by account and month.
- **Positions** — holdings, cost basis, gains, source information, sorting, and CSV export.
- **Transactions** — account-scoped activity, category/symbol/date filters, saved views, CSV export, manual corrections, and recoverable archiving. Mark individual or selected records reviewed, undo a review, and filter by review status. Manual reviews record a timestamp and reopen when material transaction details change. Transactions older than a rolling four calendar months automatically count as reviewed, including later imports; they are labeled separately from manual reviews. Reviewing is optional: unmarked records carry no flag, manually reviewed ones show a check, and one that changed afterwards says so. Neither review method dismisses data problems.
- **Cash Flow** — income, spending, contributions, margin costs, and transaction details.
- **Dividends** — separate Overview and Calendar views, received-income year selection, posted monthly distributions, current-share income estimates, and expandable income-source details.
- **FIRE Model** — account-scoped scenarios with editable take-home salary, pay frequency, and named recurring income sources. Invests available income, funds living expenses with margin, and applies cash dividends to debt; income services margin while investing is paused. DRIP elections, inflation, price growth, distribution cuts, equity thresholds, optional borrowing constraints, and milestones are editable. Includes a cash-only comparison, income crossover, five charts, annual snapshots, a monthly audit table, and CSV export. Settings are saved per taxable account scope; no orders or brokerage elections change.
- **Allocation** — bucket targets, contribution sizing, holdings review, protective-put planning, and order review. Targets use Growth, CEFs, High Yield, and Leveraged buckets. Contribution plans support gap filling, equal allocation, trend tilting, and trend priority, with account capacity and expense-reserve checks.
- **Month Close** — recorded monthly equity, debt, cash flows, coverage gaps, and a reconciliation bridge.
- **Historical Value** — recorded equity and margin history, daily estimates, time-weighted returns, and source/coverage indicators. Return displays include the investment gain in dollars for the measured window.
- **Ledger** — monthly transaction groups, running summaries, tags, and progressive loading.
- **Account Detail** — account balances, holdings, activity, and return breakdowns.
- **Reports** — portfolio and income summaries, including protective-put information.
- **Data Quality** — missing information, potential duplicates, import history, and backup/restore tools.
- **Connections** — Schwab authorization, synchronization, CSV/PDF imports, and connection status.
- **Preferences** — freshness thresholds, privacy, density, notification state, and backup status.

Global controls include account scope, date range, sync, and balance privacy. Date-range behavior is page-specific; some pages have their own range controls.

## Protective puts and orders

Allocation starts with a goal chooser for adding money, rebalancing, reviewing holdings, or managing protection. Plan explanations show how the sizing rule assigns money and why funds remain unassigned. Protective puts separates existing-position management, portfolio protection, and individual-holding scenarios; advanced portfolio assumptions are expandable.

Allocation includes individual-position protective-put scenarios and a portfolio proxy-hedge planner. The tools model contract coverage, premium cost, expiration payoff, scenario loss offsets, premium budgets, and roll timing. Available option-chain data supports contract ranking and order previews. Ranking requires a positive ask, an uncrossed bid/ask, and a future expiration. Contract identity must match the displayed strike and expiry before a portfolio plan can enter the queue. Replacement rolls preserve the existing contract quantity and account. Submitted orders become active hedges only after fill confirmation. Proxy beta and crash scenarios are planning assumptions; proxy protection does not guarantee a portfolio loss floor.

Equity and option order requests go through Netlify Functions. Live placement is disabled unless `SCHWAB_ORDER_PLACEMENT_ENABLED` is exactly `true`. A separate personal trading unlock is required for broker previews, submission and order-status requests. Set `SIMONFIRE_TRADING_KEY` to a unique random key of at least 24 characters; the app exchanges it for an expiring, secure HTTP-only session and never saves the key in browser storage. Planning a trade or copying a ticket does not submit it.

The calculator's **Review** action opens the selected buy in **Schwab orders**, preserving whole or fractional quantities (up to four decimal places). Buys of at least one share start as day limit orders; fractional buys below one share use market orders. Fractional quantities of at least one share also have a market-order choice. Confirm the destination account, shares, order type and cost, then request a Schwab preview before explicitly submitting. A fractional order requires a recognized broker validation with no rejections; eligibility can vary by security, account and API access. Broker refusals are displayed, including rejections returned inside an HTTP 200 response. [Schwab's current fractional-share rules](https://www.schwab.com/legal/schwab-brokerage-account-agreement) describe regular-session trading and supported order types; a preview is not a fill guarantee.

Market buys require an estimated purchase of at least $1, a fresh real-time bid/ask (within 60 seconds), verified regular market hours, and a planning reserve of the estimate plus 5%, rounded up to cents. The reserve counts toward both the selected account's capacity and combined batch spend. The live ask estimate must fit this reviewed reserve before submission; price movement can consume that buffer without requiring another 5%. This is a spending check, **not a broker price cap**: market fills can cost more and the 50% equity floor is an estimate at submission. Limit orders retain their price cap. Previews expire after 60 seconds for market buys and ten minutes for limits; editing the type, limit, reserve, account or plan requires a new preview. Fresh balances, buying power, SMA and the 50% equity planning floor are checked again before each order. Batch review stops on failure and never automatically resubmits an uncertain order; check its status with Schwab first. No actual orders are placed by automated tests.

When the verified regular session is closed and the other checks pass, market buys show **Waiting for market**, including the opening time from Schwab in Eastern time when available. Other selected orders can still be previewed; the batch cannot be submitted until every order has a fresh executable preview. A broker refusal or failed funding/quote check still stops the batch. Waiting does not schedule or queue trades. The user requests fresh previews and explicitly confirms after the session opens.

Order quote checks use Schwab's `BRK/A` and `BRK/B` market-data symbols while preserving displayed order symbols. Quote lookup and market-hours errors are reported separately; an absent quote or timestamp is not labeled expired. Actual stale quotes show their age. The review shows quote age at check and a live preview countdown, retaining the 60-second market-preview and real-time quote limits. Prices and capacity are fetched again before submission.

The optional **Recalculate whole-share plan** action remains available. It saves the calculator setting, recomputes quantities within the existing budget and limits, clears old reviews and selections, and sends no order.

Preview validation accepts omitted or null rejection lists within a returned validation object. If that object is absent, fractional orders require an explicitly accepted broker projection matching the requested symbol, quantity, side, type, session, duration and limit price. Explicit rejections, rejected order status, empty replies and malformed responses still block confirmation. **Broker preview details** is available in both single-order and batch reviews, including failed rows, so the returned response can be inspected without submitting a trade.

## Data and persistence

The full portfolio, transactions, statements and review decisions save in IndexedDB, with acknowledgement only after the transaction commits. This avoids the small `localStorage` quota as accounting history grows. Startup loads the saved portfolio before mounting the app. The previous `simonfire.data.v1` copy migrates in full and is removed only after a successful database commit; failed reads or migration do not silently replace a portfolio with sample data. Small display settings and older AI caches still use `localStorage`. Sample data is available without a backend. A production deployment also uses Netlify Blobs for Schwab tokens, shared preferences and transaction overrides, balance history, and rotating backups.

Shared records include transaction classifications and reviews, funding decisions, allocation targets, and the new scoring workspaces (weights, evidence, filters, Focus settings and research candidates), plus account DRIP notes and imported accounting authorities. These records are included in app backups. Older browser caches migrate only when no saved record exists; newer timestamps win per workspace or account election. Concurrent edits to the same workspace can replace that workspace; refresh shared settings to pull other-device edits. Device display settings, older calculator-input caches and AI-review caches remain local. Allocation shows local/shared save status and a retry action; other pages show actual save failures. A failed shared load keeps the device copy and blocks publishing it until the shared copy can be loaded. The app is a personal deployment; it does not currently provide a multi-user sign-in and per-user storage model.

Device saves are serialized so older writes cannot finish over a newer edit. A pending or failed device save warns before leaving the page; errors retain the prior database copy and show a retry action. Browser data can still be removed by the browser or user, so exported and server backups remain important.

Shared saves are also serialized and coalesced. After loading the shared copy, routine edits send only changed fields and changed review/workspace records, then verify the server's acknowledgement. Retained statement history is not resent with every review or target edit. Validation, server rejection, timeout and connection failures have distinct messages. A failed save retains the local copy and can be retried; shared success is shown only after confirmation.

CSV/PDF parsing occurs in the browser. Imported records and preferences can subsequently be saved to the configured backend or included in backups; imports should not be treated as browser-only storage.

### Accounting and source coverage

- Imported statement balances take precedence over automatic snapshots for the same account/month.
- Recorded equity growth includes contributions and recorded spending. Funding-adjusted diagnostics separately estimate investment results.
- Missing coverage and unresolved funding differences remain visible rather than being treated as zero.
- Income projections use available distribution information and current holdings; they are estimates.
- TWR neutralizes classified external cash flows. Its accompanying dollar gain uses the same accepted sub-periods, and is not simply the return percentage multiplied by the starting balance. Option-trade cash is neutralized where historical option values are unavailable.

### Funding review

On Today, expand **Review funding by account and month** to compare recorded deposits/withdrawals with transaction totals. Import missing records or open a transaction to correct its category. **Review funding** can classify outside funding, actual spending or bookkeeping, or confirm a balanced group of cash movements in different accounts, including split transfers and documented fees.

Decisions persist through sync. Clearing a funding decision releases every group partner and restores its original category; automatic matching then requires broker-reference evidence. Missing or changed transfer legs and unreconciled statement totals remain flagged. Include both accounts and dates when reviewing transfers.

### Automatic balance history

Every successful Schwab sync captures reported equity, margin debt, cash, and month-to-date cash flows. The scheduled `capture-month-close` function runs at **23:50 UTC** on production Netlify deployments, including weekends. It does not run automatically in Vite or preview deployments.

The balance archive retains first/latest observations per account/month, with conditional writes for concurrent captures. Month boundaries use `America/New_York`. A capture after 4 p.m. on the calendar month's final day is a recorded month-end checkpoint, not an official statement. Missed closes are not filled using a later month's balance. Imported statements can verify closes and fill older gaps.

An expired brokerage connection pauses captures. Saved history remains available, with stale/reconnect status. Reconnect through Connections.

### Backups

Data Quality supports local backup/restore and server checkpoints. The client attempts a daily server backup after live data is available; the server retains seven rotating restore points. This backup attempt depends on the client running and is separate from scheduled balance capture. Preferences shows the last recorded automatic-backup status.

## AI transaction categorization

In Transactions, use **Suggest categories** for recent unresolved Other/Transfer records in the current view, or select transactions and choose **Suggest for selected**. Up to 25 records are sent per request. Review the category, explanation, and qualitative confidence, then accept, correct, or skip each suggestion. The app does not silently apply AI output or mark accepted categories reviewed.

Accepted categories use the same durable manual overrides as other corrections and survive sync. Optional saved rules match normalized descriptions and cash direction, can affect existing non-manual records across accounts, and apply on future imports. The UI shows that scope before you enable a rule. Pending suggestions and skips are saved on this browser by account scope, so navigation or refresh does not discard the batch. Changed or removed transactions invalidate pending suggestions. Manually classified records are excluded from automatic candidate selection; you can explicitly select them for a second opinion.

### Enable AI on Netlify

1. Add `OPENAI_API_KEY` as a server-side environment variable. Never put it in source, chat, browser storage, or a `VITE_` variable.
2. Optionally set `OPENAI_CATEGORIZATION_MODEL` (defaults to `gpt-4o-mini`) and `AI_CATEGORIZATION_DAILY_LIMIT` (defaults to 50 requests per UTC day, maximum 200; 0 disables requests).
3. Redeploy, then open Transactions and request suggestions. API access and billing must be enabled for the selected model.

The Netlify function calls the OpenAI Responses API with [structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs), validates every returned category and ID, and requests `store: false`. It sends descriptions with long numeric references redacted, symbols, amounts, units, and current categories. Structured account, balance, date, and original transaction-ID fields are omitted. Descriptions can still contain identifying text; the panel discloses the provider and data before sending.

Paid requests are bounded by batch size, output limits, a timeout, and an atomic site-wide daily request ceiling in Netlify Blobs. Failed provider calls still consume a request slot. Origin/header checks reject browser requests from other sites; they are not user authentication. Use this feature within the personal deployment’s access controls. No key, quota exhaustion, malformed output, or provider failure changes transaction categories.

Run `npm run test:ai` for request validation, redaction, stale suggestions, provider failures, and concurrent daily-limit checks. Local tests mock OpenAI and do not send financial data or make billable requests. Use `netlify dev` for local UI-to-function testing; Vite alone does not run the AI endpoint.

## AI allocation and portfolio protection

Allocation’s **Review with AI** analyzes the selected account scope for a **12-month total-return objective**, with **3- and 6-month monitoring checklists**. It reviews supplied holdings and explicitly researched candidates; the AI does not discover securities or independently fetch external research. The evidence table distinguishes historical price returns from estimated distribution yields; it does not claim a validated probability of profit or a distribution-adjusted total-return forecast.

A Schwab sync now saves 3/6/12-month price-return evidence, annualized daily price volatility, historical drawdowns, and price-return beta/correlation to QQQ and SPY. It reuses the history fetched during sync, with an extra history margin for calendar boundaries. Existing cached insights need a new sync to populate these fields. Short or stale histories, incomplete moving averages, and daily price moves over 40% prevent shortlist eligibility; large moves require a corporate-action/price-adjustment check. Proxy beta is withheld when fewer than 80% of long holdings have sufficiently covered history. Estimates are historical and can fail under stress.

AI ranks only eligible supplied holdings and researched candidates and explains both the evidence and a downside for each. **Use shortlist in contribution plan** filters the deterministic engine’s original buys; it preserves share quantities, target gaps, expense reserves, and spending checks. Money excluded by the filter stays unassigned. Changing plan inputs, account scope, holdings, aggregate balances, reviewed hedge evidence, factor evidence, scoring weights or saved filters invalidates the shortlist. Quote-based filters expire with their five-minute quote window; other reviews expire after 24 hours. Allocation reviews, applied shortlists, and relevant plan inputs are saved immediately on this browser by data source and account scope. They survive navigation and refresh; expired reviews stay readable but cannot be applied, and restored shortlists retain their original expiry. Browser storage errors are shown instead of silently claiming a save. These AI review caches are device-local and are not shared to another browser. Targets and live orders never change automatically.

For protection, the review includes aggregate equity/debt, existing long puts, historical proxy estimates, and the portfolio planner’s user-assumed beta/scenario. Select a live QQQ or SPY quote in Protective Puts to include the selected contract and up to three ranked alternatives. Their sizing, premium costs, and residual losses are calculated by code. Quote-based reviews expire after five minutes. Delayed quotes and manually edited underlying prices cannot be treated as current executable evidence; edited inputs invalidate the review. These are intrinsic-payoff scenarios, not an interim loss guarantee or whole-portfolio insurance.

Additional-put sizing credits the modeled change in **existing same-proxy puts that remain active through the proposed expiration**. The credit is scenario intrinsic payoff less current market value, not original premium. Puts expiring earlier are not credited. Other proxies, credit risk, shorts, changing beta, and timing mismatches can leave substantial gaps. Replacement rolls remain a separate workflow with linked close/open quantities.

The feature uses the existing server-side `OPENAI_API_KEY`; `OPENAI_ALLOCATION_MODEL` optionally overrides the categorization model. Categorization and allocation share `AI_CATEGORIZATION_DAILY_LIMIT`. Only bounded ticker-level evidence, targets/budget, aggregate equity/debt, and option scenarios are sent. Account identifiers, transaction history, names, and credentials are excluded. OpenAI responses are validated; unknown/ineligible ticker picks are rejected. `store: false` is requested. No private portfolio data is sent until the user requests a review.

Run `npm run test:ai-allocation` for evidence, freshness, input/output validation, privacy, shortlist quantity preservation, existing-put sizing, and expiration coverage checks. Provider calls are mocked in local tests.

## Development

Built with Vite, React, TypeScript, Tailwind CSS, React Router, Recharts, and Netlify Functions/Blobs.

```bash
npm install
npm run dev      # UI development server
npm run build    # TypeScript checks and production build in dist/
npm run preview  # Preview the built UI
npm run lint
```

Use `netlify dev` with a separately installed Netlify CLI to run the UI and functions together. Vite alone does not run brokerage, preference, backup, or scheduled functions.

Key implementation areas:

- `src/lib/store.tsx` — app state, persistence, imports, and shared preferences.
- `src/lib/calc.ts` and other modules in `src/lib/` — accounting and planning calculations.
- `src/lib/allocation-engine.ts` — contribution sizing and projections.
- `src/lib/hedge.ts` — put scenarios, ranking, sizing, and roll helpers.
- `src/lib/transaction-review.ts` and `transaction-overrides.ts` — review status and durable transaction edits.
- `netlify/functions/` — brokerage access, orders, preferences, snapshots, and backups.

### Tests

Tests are grouped by module. Run the suites relevant to a change, for example:

```bash
npm run test:review
npm run test:transactions
npm run test:income-performance
npm run test:allocation
npm run test:allocation-research
npm run test:equity-orders
npm run test:trading-session
npm run test:ledger
npm run test:ledger-reconciliation
npm run test:portfolio-storage
npm run test:hedge
npm run test:twr
npm run test:balance-snapshots
```

Additional suites cover dividends, account sync, margin, realized P/L, spending, historical balances, equity reconciliation, and other workflows. See `package.json` for the complete command list. A production build does not run these test suites automatically.

## Production setup

Connect the repository to Netlify. `netlify.toml` configures the build, `dist/` publishing, functions, SPA routing, and asset caching. Uploading only `dist/` provides a static UI without the backend functions.

Configure the variables listed in `.env.example`:

- `SCHWAB_APP_KEY` and `SCHWAB_APP_SECRET` — Schwab application credentials, used server-side.
- `SCHWAB_CALLBACK_URL` — must exactly match the callback registered with Schwab, normally `https://YOUR-SITE.netlify.app/.netlify/functions/schwab-callback`.
- `APP_URL` — the exact public origin used for order-request checks.
- `SCHWAB_ORDER_PLACEMENT_ENABLED` — keep `false` until live order placement is intentionally enabled.
- `SIMONFIRE_TRADING_KEY` — unique random personal trading key, at least 24 characters; required to unlock previews and live orders. Keep it server-only and outside Git.
- `NODE_VERSION` — the example uses `22`.

After deployment, use Connections to authorize Schwab and sync. Expired authorization requires reconnection. Keep credentials and exported personal financial records out of Git.

## Limitations

Historical prices, incomplete transaction history, missing cost basis, option valuation, and proxy assumptions can affect estimates. Source labels and coverage warnings explain these gaps. Review broker records before relying on a calculation or submitting a trade.

### AI help for Today funding review

On Today, expand **Review funding by account and month** and choose **Review funding with AI**. The assistant explains possible causes of differences and suggests what to check or import. It reviews up to six account/months at a time, using monthly totals and up to 12 redacted transaction descriptions per group. Account names and identifiers are omitted from the request; transaction amounts, categories and month are included. Guidance is advisory and never changes funding decisions, statement totals or review markers. Confirm transfers and category corrections using the existing controls.

Reviews save on the current browser/device and survive navigation and refresh. When records or the selected range change, refresh the AI review before relying on it. This uses the existing `OPENAI_API_KEY`, `OPENAI_CATEGORIZATION_MODEL` and shared daily AI request limit; no additional key is needed.

### Updating an existing account from CSV

In Connections → Import, choose **Update existing account**, select the destination account, and upload its Positions and/or Transactions CSV. Use one account per import. Review cost-basis updates, matched records, new transactions and held rows before applying. This preserves live balances, quantities and prices, other accounts, manual decisions and reviews. Matching holdings receive known numeric cost basis only when quantities agree; missing basis, unmatched holdings and quantity differences are held. The same file can be imported again without adding matched records again.

Uncertain date differences, possible split fills, repeated input rows and archived-record matches are held instead of added. Held rows are visible in the preview and are not saved; compare them with broker records before reimporting. A sync or edit after preview requires a fresh preview. **Add alongside** remains an append operation and can duplicate overlapping data.

PDF statements remain the foundation for monthly balances and verified transaction history. The importer now reads dated holdings, cost basis, unrealized gains, options, estimated annual income/yield, cash/debt summaries, realized-gain summaries, reported margin rate and interest, and pending-activity totals from supported Schwab statement layouts. It does not reconstruct full tax lots. Verified statement cost basis can update matching current securities and quantities while preserving live prices and inventory; a later CSV cost-basis import takes precedence. The import preview offers a checkbox to keep snapshots without applying their basis. Snapshots retain filename/page evidence, save across devices, and can be inspected in Connections → Imported statements. Pending activity remains separate from received income and is never imported twice as a cash transaction. Unsupported or unreconciled tables are held for review.

Positions now shows a scoped, expandable source summary instead of a recurring age-only CSV banner; quantity changes against an active CSV cost-basis snapshot still raise a warning.

Statement imports support older mutual-fund tables and joined gain/yield headings, and include non-sweep money-market investments separately from transaction cash and securities cost basis. Cash-only months are verified only when zero securities basis and unrealized gain, ending cash, and account equity reconcile. Months with no transaction-detail table are marked as verified inactivity only when all six cash-activity totals and other activity are explicitly zero and opening/ending cash agree. Held transaction overlaps now include an explanation; uncertain matches are still not added again.

Cost-basis health is based on the sources actually used by current holdings. Data Quality reports PDF/CSV/API/manual counts, and the app-wide banner warns about active CSV quantity mismatches rather than the age of a retained CSV. Old position, transaction and realized-P/L import dates remain reference information; age alone does not lower confidence or invalidate historical accounting records.

### Funding review without reviewing every routine transaction

Today keeps the cash-contribution adjustment optional and collapsed. Funding review starts collapsed too; account/month sections show only exceptions first, with all cash records available in a paged detail view. Verified statement funding rows take precedence over extra API activity only when recorded deposits and withdrawals independently reconcile and every statement funding row has exactly one saved matching identity. Manual category corrections and explicit funding decisions are preserved and can still block reconciliation. Original transactions are not deleted or archived by this calculation.

Known cash sweeps and SMA bookkeeping are excluded from cash funding. Explicit Schwab Bank boundary movements are never automatically paired across brokerage accounts just because their amounts agree. When generic Transfer records explicitly identify that bank boundary, **Confirm bank transfers as outside funding** previews and saves them together, supports Undo, survives sync/reload, and rejects changed records. Missing rows, ambiguous counterparts, manual conflicts and unexplained journals remain exceptions. AI help is optional inside the review.

## FIRE projection accounting

Open **FIRE Model** and select the taxable account scope. Retirement accounts are excluded. Actual selected taxable holdings, cash and margin debt supply the opening values, with broker equity authoritative where available. Options and short holdings retain their current marked values with no modeled growth, dividend income, expiry payoff or sale proceeds. Positive cash is included as a non-yielding asset; any broker balance reconciliation remains fixed and is not treated as spendable cash. Cross-account transfers within an all-taxable scenario are assumed; the model does not check transfer or borrowing eligibility.

**Income to invest** accepts take-home salary and other recurring income after taxes and deductions. Choose weekly, every two weeks, twice monthly, monthly, or yearly amounts; the monthly projection averages 52, 26, 24, 12, or 1 payments per year. The detected W-2 deposit average is optional: editing salary saves a manual estimate that later syncs retain, and **Use W-2 deposit average** restores automatic detection. Add named sources such as partner pay, rent, pensions, or side work, optionally set start/end months, or exclude a source without removing it. Portfolio dividends are modeled separately from holdings; do not enter them again as recurring income. One-time bonuses remain in Milestone adjustments. Income settings save per account scope through the existing local and shared preferences, preserving manual transaction reviews.

By default, investing pauses when opening equity or the ordinary projected month-end equity would breach the limit: salary, other recurring income, one-time contributions and would-be DRIP distributions service margin instead. The model tests again each month and resumes investing once the opening and projected balances meet the limit. Expenses and interest continue, so a pause may not restore equity. Opening holdings earn estimated dividends and price appreciation; DRIP dividends compound while investing is active; recurring income and one-time contributions are applied at month end. During a pause, would-be DRIP distributions become cash for debt repayment and contributions reduce the remaining balance. Any surplus after debt reaches zero can be invested. In margin mode, living expenses increase debt, interest is calculated on opening debt plus those expenses, and cash dividends then repay debt. Any dividend surplus after debt reaches zero is invested. New investments follow the selected DRIP mix. Taxes, insurance premiums, and other costs must be included in expenses or reflected in lower yield assumptions.

Cash-only mode retains starting debt but creates no new borrowing. It uses cash dividends, positive cash, then asset sales for expenses and interest. The default full-timeline view flags the first modeled equity breach and continues the hypothetical projection; it does not claim the broker will allow further borrowing or collateral sales. Enable **Stop at equity limit** to end either mode at the breach. Cash-only always stops if spendable assets cannot fund expenses. These are simplified monthly constraints, not broker buying power. Opening breaches remain flagged. Automatic paydown can attempt recovery; with strict stopping enabled, the model gets one recovery month before enforcing the closing threshold.

The monthly table separates salary and other income invested, combined income routed to margin, and investment pause status. The export also separates available income, each source type's margin repayment, and redirected DRIP. The income-invested chart combines salary and other recurring contributions actually invested, excluding income used for debt repayment.

The income crossover is the first month when cash dividends cover expenses plus interest for all remaining projected months. Salary and other external contributions are excluded from that coverage test, but continue according to the scenario; the crossover is not a separate simulation of quitting work. Yields are estimated from current-share fundamentals and historical fallbacks, are held constant against projected market value, and are not total-return forecasts. Zero price growth is the default. DRIP choices are manual scenario assumptions, not inferred or changed brokerage elections. Model debt, yield, and allocation overrides can be reset to current portfolio values.

The FIRE page shows source and last-sync time, actual share/contract counts and marks, and a reconciliation of holdings, cash, debt and reported equity. **Use current portfolio** clears starting-debt, yield and new-money allocation overrides while retaining income inputs, expenses, DRIP choices and milestones. Portfolio values automatically follow later syncs and imports; a sample dataset is explicitly labeled as sample data.

## Portfolio protection and order review

**Protection** now uses a daily margin-survival model. It separates the user's equity policy (50% floor by default) from Schwab maintenance excess. NORMAL, CAUTION, DEFENSIVE, CRITICAL and EMERGENCY describe user operating rules, not official broker margin-call thresholds. Settings and scheduled flows save by account on this browser.

The dashboard compares holding, realizing one contract, one- and two-contract rolls, other supported strikes/quantities, proportional asset sales, cash deposits, and a smaller hedge with debt reduction. Scenarios cover 5/10/15/20/30/40% gradual declines, crashes and rebounds, sideways decay, volatility spikes, correlation breakdown, increased maintenance and reduced distributions. Optional seeded Monte Carlo paths and imported decimal daily returns are hypothetical scenarios, not calibrated probabilities or a historical data service. Ranking applies hard evidence, maintenance, equity and budget constraints before configurable risk/cost weights. Candidate search is bounded for interactive use and is not an exhaustive optimizer.

Every strategy follows daily balances through at least 90 days, the selected horizon and modeled option expirations. Results retain the worst maintenance excess and first deficiency, including a close-first replacement gap, rather than reporting only the terminal balance. Incoming distributions/deposits repay debt; expenses use cash then margin; interest accrues daily. Salary goes into investments while inside the operating buffer and goes toward debt while the policy pauses investing. Newly purchased securities have unknown future security-specific margin requirements. Selling existing assets reduces assets and debt together; it does not create equity.

Expiration removes the option and models monetizing intrinsic proceeds into cash/debt repayment. **This is an explicit managed-exit assumption, not automatic cash settlement of QQQ puts.** US equity/ETF puts generally involve physical delivery; actual close/exercise, settlement timing, spreads and resulting positions need broker handling. See [OIC exercise guidance](https://www.optionseducation.org/referencelibrary/faq/options-exercise). Pre-expiry values use a European Black–Scholes approximation calibrated to the quoted midpoint, floored at intrinsic and adjusted for spread. American exercise and dividend effects can differ; [OIC describes these model limitations](https://prd-web.optionseducation.org/advancedconcepts/black-scholes-formula). Quote calibration failures are flagged. The model never promises QQQ perfectly offsets income funds, leveraged funds, concentration or correlation changes.

Schwab remains authoritative for actual balances, inventory, quantities and available account/position maintenance evidence. Account maintenance, margin equity, initial margin, SMA, buying power and withdrawable funds stay separate. Account-wide requirements are never distributed across holdings. Eligibility, special/concentration requirements and option treatment remain unknown unless explicitly supplied; standard broker responses may omit them. Conservative option treatment can be selected for estimates, but cannot verify a broker requirement or authorize execution. Missing evidence yields **NO QUALIFYING HEDGE — RISK REDUCTION REQUIRED**, with scenario-specific modeled asset-sale estimates and cash targets. Those estimates can be incomplete when requirements are unknown.

The main flow remains current protection → HOLD/ROLL guidance → review. Scenario charts, comparisons, Greeks and advanced settings are expandable. **Protect now** allows exploring an exact contract/quantity independently of the preferred hedge; it does not bypass missing broker evidence. A Positions CSV remains an isolated comparison snapshot and never creates transactions or imports positions. Matching live inventories use refreshed marks and debt together; changed quantities require Sync before order preparation.

Before option execution, the server refreshes broker balances, exact contract quantities and real-time quotes, and checks maintenance evidence. Unverified post-trade maintenance/simulation blocks placement with an explanation. Broker previews, explicit confirmation, the deployment placement switch, expiring request fingerprints and duplicate-request protection remain required. Sequential rolls wait for a confirmed full close fill before separately reviewing/opening the replacement. Partial fills and accepted/submitted states never count as filled protection. No automatic trades or approvals are enabled. Multi-leg roll submission is not implemented; the model includes a configurable sequential coverage gap.

The existing AI allocation review receives aggregate protection comparisons and evidence status. AI explains the daily model and its limitations; it neither invents broker requirements nor overrides deterministic constraints or authorizes a trade.

Validation: `npm run test:margin-survival`, `npm run test:protection`, `npm run test:schwab-options`, `npm run test:ai-allocation`, and the existing core suites. Tests mock broker/provider calls and do not execute live trades.
