# Bank Import (Teller) — Design

Date: 2026-12-03
Status: Approved by J (2026-12-03)
Builds on: `2026-12-02-couples-budget-design.md`

## Intent

Typing every purchase by hand is the part of budgeting that couples give up on. J wants each partner to be able to link their bank accounts through Teller, so purchases flow into the app on their own. Nothing counts toward the budget until one of them reviews it: an **inbox** of new purchases, where each one gets a category (and becomes a normal expense) or gets skipped.

Manual entry stays exactly as it is.

## Goals

- Each partner can link their own bank through Teller's connect screen inside the app, and unlink it.
- Purchases from linked accounts arrive in a shared household inbox automatically (every few hours), and on demand with "Sync now".
- In the inbox, one tap on a category turns a purchase into an expense. Skip sets it aside.
- If a purchase looks like an expense someone already typed, the inbox says so and offers "Already logged".
- Bank credentials never reach the phone app or the Data API.

## Non-goals (v1)

- Auto-categorizing, or counting purchases without review.
- Webhooks (approach B). They can be added later.
- Balances, net worth, or anything besides spending.
- Income, refunds, transfers between your own accounts, or credit-card payments.
- Real-time sync.

## Anti-goals

- A bank token or Teller certificate ends up somewhere the app or the Data API can read.
- The same purchase gets counted twice (imported twice, or imported and also typed in, with no warning).
- The inbox fills with transfers and card payments that nobody wants to review.

## Constraints

- Teller's free developer tier: up to 100 live connections, US banks.
- Calls to Teller's API need a client certificate (mTLS) plus the account's access token. Both are secrets, so a server is required.
- Neon Functions only run in aws-us-east-1, aws-us-east-2, aws-eu-central-1 and aws-ap-southeast-1. Check the project's region on the first deploy.
- Neon is unreachable from Claude's workspaces, so deploys and live checks run from J's terminal.

## Approaches

1. **Neon Function, polling (chosen by J).** A Hono app runs as a Neon Function next to the database. It holds the secrets, links accounts, and pulls transactions on a cron trigger and on "Sync now". One provider, declared in `neon.ts`, branches with the database.
2. **The same, plus Teller webhooks.** The inbox would fill as soon as a transaction posts. That adds webhook signature checks and is harder to test. It can be layered on later.
3. **A server on another host (Vercel or Cloudflare).** That means a second provider, and Cloudflare handles Teller's client certificate awkwardly. Only worth it if the Neon region can't run Functions.

## Decided by J

- Purchases go through a review inbox before they count.
- Approach 1: a Neon Function with polling.
- Shared inbox: purchases from both partners' linked accounts go into one household inbox, labeled with whose account they came from, and either partner can review any of them.

## Design (Claude's calls, open to correction)

### Teller

- **Environments:** start in `sandbox` (fake banks, free), then switch to `development` for real banks (the free tier with 100 connections). The function's env selects which.
- **Linking:** Teller Connect, the official JS widget, loads in a `react-native-webview` page inside the app. `react-native-webview` ships in Expo Go. On success, the WebView posts `{ accessToken, enrollmentId, institutionName }` to the app, and the app sends them straight to the function. The app never stores them.
- **Only posted transactions are imported.** Pending ones change or disappear, which would create duplicates.
- **What gets imported:** only money going out, and nothing Teller marks as a transfer or card payment. The builder confirms the exact `type` values and sign convention against sandbox data.
- **First sync** reaches back to the start of the current month. Later syncs fetch only what's new; a unique key on Teller's transaction id makes repeated syncs safe.

### Data (new migration `0003_bank_import.sql`)

- `private.bank_tokens(link_id pk, token_ciphertext, created_at)`: lives in a `private` schema the Data API doesn't expose, with no grants to `authenticated` or `anonymous`. The token is encrypted with AES-256-GCM using `TOKEN_ENCRYPTION_KEY`, a function secret, so a database dump alone doesn't leak working tokens.
- `bank_links(id, household_id, user_id, institution_name, teller_enrollment_id, status 'active'|'disconnected', last_synced_at, last_error, created_at)`: members can read it. The function does all writes.
- `bank_accounts(id = Teller account id, link_id, household_id, name, last_four, type, subtype, include boolean default true)`: members can read it and can update only `include`.
- `imported_transactions(id uuid, household_id, account_id, teller_id unique, posted_on date, amount_cents bigint >0, description, merchant, teller_category, status 'new'|'accepted'|'skipped', expense_id null, decided_by, decided_at, created_at)`: members can read it. Status changes go through RPCs.
- RLS works like the core app: `is_member(household_id)`.
- RPCs (security invoker; each checks membership and that the row's status is `new`):
  - `accept_import(p_id, p_category)`: inserts an expense (amount, `spent_on = posted_on`, note = merchant, `created_by = auth.user_id()`) and marks the import accepted. Done in one transaction.
  - `match_import(p_id, p_expense)`: links the import to an existing expense in the same household, with no new expense, and marks it accepted.
  - `skip_import(p_id)` and `unskip_import(p_id)`.
- **Possible match:** a view or function finds an expense in the same household with the same amount, a `spent_on` within 3 days, and no import already linked to it.

### Function `bank` (Hono, Neon Function)

- **Auth:** each app call sends the user's Neon Auth JWT as `Authorization: Bearer`. The function verifies it against `NEON_AUTH_JWKS_URL` and finds the caller's household with SQL.
- **Endpoints:**
  - `POST /links`: store the link and the encrypted token, fetch accounts, run the first sync.
  - `POST /sync`: sync the caller's household.
  - `DELETE /links/:id`: tell Teller to disconnect, delete the token, mark the link disconnected. The imports stay.
  - `POST /cron`: a Function Trigger every 6 hours, verified with `parseTriggerDelivery`, that syncs every active link.
- **Errors:** if Teller reports an expired or disconnected enrollment, the link goes to `disconnected` with `last_error`, and the app offers "Reconnect".
- **Secrets** (declared in `neon.ts` and required): `TELLER_CERT`, `TELLER_KEY` (PEM), `TELLER_ENV`, `TOKEN_ENCRYPTION_KEY`.
- **Database access:** `pg` + Drizzle with a small module-scope pool and `attachDatabasePool`, per Neon guidance.

### App

- **Config:** two new public values reach the app through `app.config.ts`: `TELLER_APPLICATION_ID` and `BANK_FUNCTION_URL`, the function's invocation URL from `neon functions get bank`.
- **Settings → Bank accounts:** lists the links, each with "Synced 2h ago" or "Needs reconnecting". It also offers per-account include toggles, a "Connect a bank" button that opens Teller Connect, "Sync now", and "Disconnect".
- **Inbox screen:** new purchases, newest first. Each row shows the merchant, amount, date and which account it came from, plus who owns that account. Category chips accept it in one tap, and Skip sets it aside. A "Possible match" row offers "Already logged". A Skipped tab allows undo.
- **Home:** a "3 to review" banner above the month card opens the Inbox.
- **After accepting:** the month summary refreshes, using the same invalidation as manual expenses.

### Testing

- **SQL tests (PGlite):** RLS on the new tables; `private.bank_tokens` can't be reached by `authenticated` or `anonymous`; accept, match and skip happen in one step and work only once; the duplicate-match rules.
- **Function unit tests:**
  - turning Teller data into import rows: sign, type filter, posted-only
  - token encryption round-trip
  - JWT rejection
  - sync idempotency, with a mocked Teller and PGlite
- **App tests:** Inbox (accept, skip, already logged), Bank accounts screen, Home banner.
- **Live:** `npm run verify:bank` links a Teller sandbox user through the deployed function, syncs, and accepts one import. Run from J's terminal.

## Left to the builder

- Inbox and Bank accounts styling, following the existing theme.
- The exact Teller field mapping (verify against sandbox).
- Copy for empty states and errors.
