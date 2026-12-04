# Bank Import (Teller) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let each partner link banks through Teller. Posted purchases land in a shared household inbox, where one tap on a category makes an expense, "Already logged" links an existing expense, and Skip sets them aside.

**Architecture:**
- A Neon Function `bank` (Hono, Node 24) is the only code that touches Teller or bank tokens. It verifies the caller's Neon Auth JWT, talks to Teller over mTLS, and writes to Postgres with `pg`.
- A cron trigger syncs every 6 hours.
- The app reads the bank tables and the inbox through the Data API with RLS, and calls the function for link, sync and disconnect.
- Inbox decisions are SQL RPCs, so each one happens in a single transaction.

**Tech Stack:**
- Function: Hono, `jose`, `@neon/functions`, `@neon/env`, `pg` + Drizzle, `undici` (for mTLS)
- App: `react-native-webview`
- Tests: Vitest + PGlite for SQL and the function; Jest for the app

**Spec:** `docs/superpowers/specs/2026-12-03-bank-import-design.md` (builds on `2026-12-02-couples-budget-design.md`)

## Global Constraints

- **Secrets stay on the server.** Bank access tokens and the Teller certificate/key never reach the app, the Data API, or logs. Tokens are stored only in `private.bank_tokens`, encrypted with AES-256-GCM (`TOKEN_ENCRYPTION_KEY`, 32 bytes, base64).
- **Which transactions are imported:** only `status = 'posted'` transactions that are money going out. Not `type` `transfer`/`card_payment`/`payment`, and not `details.category = 'income'`.
- **Duplicates:** the unique key is `imported_transactions.teller_id`, so syncing twice never creates a second row.
- **First sync** starts at the first day of the current month (`start_date`). Later syncs start at `last_synced_at` minus 7 days, so late-posting transactions still arrive.
- **Shared inbox:** every household member sees every import, labeled with the owner's `display_name`.
- **Possible match:** an expense in the same household with the same `amount_cents`, `spent_on` within ±3 days of `posted_on`, and no import already linked to it.
- **Money:** integer cents. Teller's `amount` is a decimal string, parsed with string math (never `parseFloat`).
- **Teller environments:** `TELLER_ENV` is `sandbox` | `development` | `production`. Sandbox works without a certificate; development and production require it.
- **Region:** Neon Functions only run in aws-us-east-1/2, aws-eu-central-1 and aws-ap-southeast-1. If `neon deploy` rejects the function, stop and tell J.
- **New public app config:** only `TELLER_APPLICATION_ID` and the function URL.
- **Every function route except `/cron` and `OPTIONS`** requires `Authorization: Bearer <Neon Auth JWT>`, verified against `NEON_AUTH_JWKS_URL` with issuer `new URL(NEON_AUTH_BASE_URL).origin`.

## Review Focus

1. **Sign convention:** a refund on a credit card, or a deposit to checking, must not become an inbox purchase. → Task 2 `toImportRow` tests cover both account types in both directions.
2. **Double tap:** two partners accept the same import at the same moment. Exactly one expense is created, and the second gets `already_decided`. → Task 1 test.
3. **Expired bank login:** Teller answers 404 `enrollment.disconnected.*`. The link becomes `disconnected` with a readable `last_error`, other links still sync, and the cron run doesn't fail. → Task 3 test.
4. **Deleting an accepted expense:** the import shouldn't vanish or point at nothing. It goes back to `new`. → Task 1 test (FK `on delete set null` + trigger).
5. **A request without a token, or with someone else's link id:** gets 401 or 404, and nothing changes. → Task 4 tests.

---

## File Structure

```
db/migrations/0003_bank_import.sql        tables, private schema, RLS, RPCs, possible_matches
db/schema.ts                              + bank_links, bank_accounts, imported_transactions (Drizzle, public tables only)
functions/bank/
  index.ts                                Hono app (routes) — default export
  auth.ts                                 verifyCaller(request) → { userId, householdId }
  teller.ts                               TellerClient (mTLS fetch, typed responses, TellerError)
  normalize.ts                            toImportRow(tx, account) → ImportRow | null; parseAmountCents
  crypto.ts                               encryptToken / decryptToken
  sync.ts                                 linkEnrollment, syncLink, syncHousehold, syncAll, disconnectLink
  sql.ts                                  type Sql = (text, params?) => Promise<any[]>; pgSql(pool)
tests/functions/*.test.ts                 Vitest (PGlite + fakes)
src/api/bank.ts                           app data access (Data API reads, RPCs, function calls)
src/hooks/useBank.ts
src/components/TellerConnect.tsx          WebView wrapper
src/screens/BankAccountsScreen.tsx
src/screens/InboxScreen.tsx
src/app/(app)/bank.tsx, src/app/(app)/inbox.tsx
scripts/verify-bank.ts                    live check against the deployed function (Teller sandbox)
```

---

### Task 1: Database — bank tables, private tokens, inbox RPCs

**Files:**
- Create: `db/migrations/0003_bank_import.sql` (via `npx drizzle-kit generate --custom --name bank_import`)
- Modify: `db/schema.ts`
- Test: `tests/db/bank.test.ts`

**Interfaces:**
- Produces these tables:
  - `bank_links(id uuid pk, household_id fk, user_id text, institution_name text, teller_enrollment_id text unique, status text check in ('active','disconnected'), last_synced_at timestamptz null, last_error text null, created_at)`
  - `bank_accounts(id text pk /* Teller acc_ id */, link_id fk on delete cascade, household_id fk, name text, last_four text, type text, subtype text, include boolean default true)`
  - `imported_transactions(id uuid pk, household_id fk, account_id fk→bank_accounts on delete cascade, teller_id text unique, posted_on date, amount_cents bigint check >0, description text, merchant text null, teller_category text null, status text check in ('new','accepted','skipped') default 'new', expense_id uuid null fk→expenses on delete set null, decided_by text null, decided_at timestamptz null, created_at)`
  - `private.bank_tokens(link_id uuid pk fk→bank_links on delete cascade, token_ciphertext text not null, created_at)`
- Produces these RPCs. All are security invoker (except where noted) and raise `not_member`, `not_found` or `already_decided`:
  - `accept_import(p_id uuid, p_category uuid) returns uuid` (the new expense id). Uses `update … where id = p_id and status = 'new' returning`, so a concurrent second accept gets `already_decided`.
  - `match_import(p_id uuid, p_expense uuid) returns void`. The expense must be in the same household and not already linked.
  - `skip_import(p_id uuid)` and `unskip_import(p_id uuid)`. Unskip sets the status back to `new`.
  - `possible_matches(p_household uuid) returns table(import_id uuid, expense_id uuid, spent_on date, category_id uuid)`. Stable, invoker.
- **Grants:**
  - `select` on `bank_links`, `bank_accounts` and `imported_transactions` for `authenticated`.
  - `update (include)` on `bank_accounts` only.
  - No insert, update or delete on the import and link tables.
  - The `private` schema: `revoke all … from public, authenticated, anonymous`.
- **RLS:** `is_member(household_id)` on all three public tables.
- **Trigger** `imports_reopen_on_expense_delete`: when `expense_id` becomes null on an accepted import (via set null), it sets `status = 'new', decided_by = null, decided_at = null`.

- [ ] **Step 1: Write failing tests** in `tests/db/bank.test.ts`, reusing `seedHousehold` and `asUser`. Seed links, accounts and imports as the owner role (`db.query`), the way the function will:
  ```ts
  it('members read links, accounts and imports; outsiders see none')
  it('authenticated cannot read or write private.bank_tokens', /* expect rejects /permission denied/ for select and insert */)
  it('authenticated cannot insert imports or change their status directly')
  it('members can toggle bank_accounts.include but not rename accounts')
  it('accept_import creates the expense and marks the import accepted', async () => {
    const expenseId = await accept(imp, A.category);
    // expenses row: amount_cents 4210, spent_on = posted_on, note = merchant, created_by = 'user-a'
    // import: status 'accepted', expense_id = expenseId, decided_by 'user-a'
  });
  it('a second accept of the same import fails with already_decided and creates no second expense')
  it('accept_import rejects a category from another household')
  it('match_import links an existing expense without creating one')
  it('match_import refuses an expense already linked to another import')
  it('skip then unskip returns the import to new')
  it('deleting an accepted expense puts the import back to new')
  it('possible_matches finds same amount within 3 days and ignores 4 days or linked expenses')
  it('non-members get not_member from every RPC')
  ```
- [ ] **Step 2: Run `npm run test:db -- bank`.** Expected: FAIL because the relations don't exist.
- [ ] **Step 3: Write the migration** to the interfaces above, and add the three public tables to `db/schema.ts`.
- [ ] **Step 4: Run `npm run test:db`.** Expected: all PASS, earlier suites included.
- [ ] **Step 5: Commit** `feat(db): bank links, private tokens and import inbox RPCs`

---

### Task 2: Function core — Teller client, normalization, token crypto

**Files:**
- Create: `functions/bank/{teller.ts,normalize.ts,crypto.ts}`
- Modify: `vitest.config.ts` (include `tests/functions/**/*.test.ts`), `package.json` (deps: `hono`, `jose`, `undici`, `@neon/functions`)
- Test: `tests/functions/normalize.test.ts`, `tests/functions/crypto.test.ts`, `tests/functions/teller.test.ts`

**Interfaces:**
- Produces:
  - `type TellerAccount = { id: string; enrollment_id: string; name: string; last_four: string; type: 'depository' | 'credit'; subtype: string; status: 'open' | 'closed'; institution: { id: string; name: string } }`
  - `type TellerTransaction = { id: string; account_id: string; amount: string; date: string; description: string; status: 'posted' | 'pending'; type: string; details: { category: string | null; counterparty: { name: string | null } | null } }`
  - `class TellerError extends Error { status: number; code: string }`. `isDisconnected(e)` is true when `code` starts with `enrollment.disconnected`.
  - `createTeller(opts: { env: 'sandbox'|'development'|'production'; cert?: string; key?: string; fetch?: typeof fetch }): { listAccounts(token): Promise<TellerAccount[]>; listTransactions(token, accountId, startDate: string): Promise<TellerTransaction[]>; disconnect(token): Promise<void> }`
    - Base URL is `https://api.teller.io`. Auth is Basic with `token:` (empty password).
    - mTLS goes through an `undici` `Agent({ connect: { cert, key } })` dispatcher when a cert is given. Constructing with `env !== 'sandbox'` and no cert throws `teller_cert_required`.
    - `listTransactions` sends `start_date` and pages with `count=250` and `from_id` until a page has fewer than 250 rows.
    - `disconnect` calls `DELETE /accounts`.
  - `parseAmountCents(amount: string): number`, which keeps the sign, for example `"-86.46"` → `-8646` and `"42.5"` → `4250`.
  - `type ImportRow = { tellerId; accountId; postedOn; amountCents; description; merchant; tellerCategory }`
  - `toImportRow(tx: TellerTransaction, account: Pick<TellerAccount,'type'>): ImportRow | null`
  - `encryptToken(plain: string, keyB64: string): string` and `decryptToken(cipher: string, keyB64: string): string`. The format is `v1.<iv b64>.<tag b64>.<ct b64>`.

- [ ] **Step 1: Write failing tests**
  ```ts
  // normalize.test.ts — OUTFLOW_SIGN is the one place the sign convention lives
  expect(parseAmountCents('-86.46')).toBe(-8646);
  expect(parseAmountCents('42.5')).toBe(4250);
  it('imports a posted checking debit as a positive amount')      // depository, amount "-12.50" → amountCents 1250
  it('ignores a checking deposit')                               // depository "+500.00" → null
  it('imports a posted credit card purchase')                    // credit, purchase sign per OUTFLOW_SIGN.credit → 4210
  it('ignores a credit card refund')
  it('ignores pending, transfer, card_payment, payment and income')
  it('uses counterparty name as merchant, falling back to null')
  // crypto.test.ts
  it('round-trips a token'); it('fails on a wrong key'); it('fails on a tampered ciphertext');
  // teller.test.ts (fake fetch)
  it('sends Basic auth with the token and empty password')
  it('pages transactions with from_id until a short page')
  it('turns a 404 enrollment.disconnected.mfa_required into a TellerError that isDisconnected')
  it('refuses development without a certificate')
  ```
- [ ] **Step 2: Run `npx vitest run tests/functions`.** Expected: FAIL because the modules are missing.
- [ ] **Step 3: Implement the three modules.** Put `export const OUTFLOW_SIGN = { depository: -1, credit: 1 } as const` in `normalize.ts`. Teller's docs don't state the sign convention, so Task 8 confirms it against sandbox data. If it's wrong, only this constant and its tests change.
- [ ] **Step 4: Run `npx vitest run tests/functions`.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(bank): Teller client, transaction normalization, token encryption`

---

### Task 3: Function sync — link, sync, disconnect

**Files:**
- Create: `functions/bank/{sql.ts,sync.ts}`
- Test: `tests/functions/sync.test.ts` (PGlite via `freshDb()`, a fake Teller)

**Interfaces:**
- Consumes: Task 1 tables, Task 2 `createTeller`, `toImportRow`, `encryptToken` and `decryptToken`.
- Produces:
  - `type Sql = (text: string, params?: unknown[]) => Promise<any[]>`, plus `pgSql(pool: Pool): Sql`.
  - `type Teller = ReturnType<typeof createTeller>`
  - `linkEnrollment(sql, teller, key, input: { householdId; userId; accessToken; enrollmentId; institutionName }): Promise<{ linkId: string; imported: number }>`
    - Upserts the link by `teller_enrollment_id`, which supports reconnecting (`status → active`, `last_error → null`).
    - Stores the encrypted token, upserts accounts (keeping `include` on re-link), then runs `syncLink`.
  - `syncLink(sql, teller, key, linkId, today?: Date): Promise<{ imported: number }>`
    - Reads only accounts with `include = true` and `status = 'open'`.
    - The start date is the first of this month if never synced, otherwise `last_synced_at` minus 7 days.
    - Inserts with `on conflict (teller_id) do nothing`, then sets `last_synced_at = now()` and `last_error = null`.
    - On `isDisconnected`, sets `status = 'disconnected'` and `last_error = 'Your bank needs you to sign in again.'`, then returns `{ imported: 0 }` without throwing.
  - `syncHousehold(sql, teller, key, householdId)` and `syncAll(sql, teller, key)` both cover active links only and never throw because one link failed.
  - `disconnectLink(sql, teller, key, householdId, linkId): Promise<boolean>`
    - Returns false if the link isn't in that household.
    - Calls Teller `disconnect`, deletes the token, and marks the link `disconnected` with `last_error = null`.

- [ ] **Step 1: Write failing tests**
  ```ts
  it('linkEnrollment stores an encrypted token, accounts and this month’s purchases')
  it('syncing twice imports nothing new')
  it('later syncs start 7 days before last_synced_at')
  it('skips accounts with include = false')
  it('marks the link disconnected with a readable error when Teller says enrollment.disconnected, and syncAll still syncs the others')
  it('re-linking the same enrollment reactivates it and keeps include settings')
  it('disconnectLink refuses a link from another household')
  it('disconnectLink removes the token and keeps the imports')
  ```
- [ ] **Step 2: Run `npx vitest run tests/functions/sync.test.ts`.** Expected: FAIL.
- [ ] **Step 3: Implement `sql.ts` and `sync.ts`.** Tests pass `async (t, p) => (await db.query(t, p)).rows` as the `Sql`.
- [ ] **Step 4: Run `npm run test:db`.** Expected: PASS (it now includes `tests/functions`).
- [ ] **Step 5: Commit** `feat(bank): link, sync and disconnect logic`

---

### Task 4: Function HTTP app and neon.ts

**Files:**
- Create: `functions/bank/{auth.ts,index.ts}`
- Modify: `neon.ts`
- Test: `tests/functions/http.test.ts` (Hono `app.request`, fakes injected)

**Interfaces:**
- Consumes: Task 3.
- Produces:
  - `createApp(deps: { sql: Sql; teller: Teller; key: string; verify: (authHeader: string | null) => Promise<{ userId: string } | null>; parseTrigger: (req: Request) => Promise<{ ok: boolean }> }): Hono`
  - `index.ts` default-exports `createApp` with real deps:
    - a `pg` Pool (`max: 5`) wrapped by `attachDatabasePool`
    - `jose` `jwtVerify` against `NEON_AUTH_JWKS_URL`
    - `parseTriggerDelivery` from `@neon/functions/triggers`
    - `createTeller` built from env
  - The function finds the caller's household with `select household_id from household_members where user_id = $1`.
  - **Routes** (JSON bodies, CORS on every response including 401):
    - `POST /links` body `{ accessToken, enrollmentId, institutionName }` → 201 `{ linkId, imported }`
    - `POST /sync` → 200 `{ imported }`
    - `DELETE /links/:id` → 204, or 404 when it isn't the caller's
    - `POST /cron` → 200 when `parseTrigger` is ok, else 401
- **`neon.ts` additions:**
  ```ts
  functions: { bank: { name: 'bank sync', source: 'functions/bank/index.ts', env: {
    TELLER_ENV: { value: process.env.TELLER_ENV, required: true },
    TELLER_CERT: { value: process.env.TELLER_CERT, required: false },
    TELLER_KEY: { value: process.env.TELLER_KEY, required: false },
    TOKEN_ENCRYPTION_KEY: { value: process.env.TOKEN_ENCRYPTION_KEY, required: true },
  } } },
  triggers: { 'bank-sync': { type: 'schedule', function: 'bank', cron: '17 */6 * * *', functionPath: '/cron' } },
  ```

- [ ] **Step 1: Write failing tests**
  ```ts
  it('rejects requests without a valid token with 401 and changes nothing')
  it('rejects a signed-in user with no household with 403')
  it('POST /links links the enrollment for the caller’s household')
  it('POST /links with a missing accessToken is 400')
  it('POST /sync syncs only the caller’s household')
  it('DELETE /links/:id of another household is 404')
  it('POST /cron without a valid trigger delivery is 401; with one it syncs all links')
  it('answers OPTIONS with CORS headers')
  it('never includes the access token in any response body') // assert on every route's JSON
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement `auth.ts`, `createApp` and `index.ts`, then update `neon.ts`.** Make sure `npx tsc --noEmit -p tests/db` type-checks the function sources: add `functions/**` to that tsconfig's `include`.
- [ ] **Step 4: Run `npm run test:db`.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(bank): Neon Function routes, cron trigger and neon.ts`

---

### Task 5: App data layer

**Files:**
- Create: `src/api/bank.ts`, `src/hooks/useBank.ts`
- Modify: `app.config.ts`, `src/lib/config.ts`
- Test: `src/api/__tests__/bank.test.ts`

**Interfaces:**
- **Config:** `app.config.ts` adds `extra.tellerApplicationId = process.env.TELLER_APPLICATION_ID`, `extra.tellerEnv = process.env.TELLER_ENV ?? 'sandbox'`, and `extra.bankFunctionUrl = process.env.BANK_FUNCTION_URL ?? functionBaseUrl('bank')`. `functionBaseUrl` comes from `@neon/env`, wrapped in try/catch so it's `undefined` if the env vars are missing.
- **`bankConfig()`** returns `{ tellerApplicationId, tellerEnv, functionUrl } | null`. Null means bank import isn't configured, and the UI hides it.
- **Types:**
  - `type BankLink = { id; institutionName; ownerName; status: 'active' | 'disconnected'; lastSyncedAt: string | null; lastError: string | null; accounts: BankAccount[] }`
  - `type BankAccount = { id; name; lastFour; subtype; include: boolean }`
  - `type InboxItem = { id; postedOn; amountCents; merchant: string | null; description; accountName; lastFour; ownerName; tellerCategory: string | null; match: { expenseId: string; spentOn: string; categoryId: string } | null }`
- **Functions:**
  - `listBankLinks(h)`
  - `setAccountIncluded(accountId, include)`
  - `listInbox(h, status: 'new' | 'skipped')`, which joins `possible_matches`
  - `inboxCount(h)`
  - `acceptImport(id, categoryId)`, `matchImport(id, expenseId)`, `skipImport(id)`, `unskipImport(id)`
  - `linkBank(e: { accessToken; enrollmentId; institutionName })`, `syncNow()`, `disconnectBank(linkId)`. These three `fetch` the function with `Authorization: Bearer ${await auth.getJwt()}`, and a non-2xx answer becomes an `AppError`.
- **Hooks:** `useBankLinks`, `useInbox`, `useInboxCount` (with `refetchInterval: 30_000`), `useAcceptImport`, `useMatchImport`, `useSkipImport`, `useUnskipImport`, `useLinkBank`, `useSyncNow` and `useDisconnectBank`. Inbox mutations invalidate `['inbox', h]`, `['inboxCount', h]` and the budget (`useInvalidateBudget`). Bank mutations also invalidate `['bankLinks', h]`.
- **Errors:** add to `errors.ts`: `already_decided` → "Your partner already sorted this one.", and `teller_unavailable` → "Couldn't reach your bank. Try again in a bit."

- [ ] **Step 1: Write failing tests**
  ```ts
  it('linkBank posts the enrollment to the function with the user’s JWT and never stores the token')
  it('maps a 404 from DELETE to a friendly error')
  it('acceptImport calls the accept_import RPC and maps already_decided')
  it('listInbox attaches possible matches by import id')
  it('bankConfig is null when the Teller app id is missing')
  ```
- [ ] **Step 2: Run `npm run test:app -- bank`.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm run test:app`.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: bank and inbox data layer`

---

### Task 6: Connect a bank — Teller Connect WebView and Bank accounts screen

**Files:**
- Create: `src/components/TellerConnect.tsx`, `src/screens/BankAccountsScreen.tsx`, `src/app/(app)/bank.tsx`
- Modify: `package.json` (add `react-native-webview`), `src/app/(app)/_layout.tsx`, `src/screens/SettingsScreen.tsx` (a "Bank accounts" button, hidden when `bankConfig()` is null)
- Test: `src/screens/__tests__/bank-accounts.test.tsx`

**Interfaces:**
- **`<TellerConnect applicationId environment onSuccess(e) onExit() />`** renders a `WebView` with inline HTML:
  - it loads `https://cdn.teller.io/connect/connect.js` and calls `TellerConnect.setup({ applicationId, environment, products: ['transactions'], selectAccount: 'multiple', onSuccess, onExit }).open()`
  - `onSuccess` posts `{ type: 'success', accessToken, enrollmentId: e.enrollment.id, institutionName: e.enrollment.institution.name }` through `window.ReactNativeWebView.postMessage`
  - the component parses the message and accepts only `type` `success` or `exit`
- **BankAccountsScreen:**
  - each link: institution, owner name, "Synced 2 hours ago" or "Needs reconnecting" (in red), and its accounts with include switches
  - buttons: "Connect a bank" (a modal containing TellerConnect), "Sync now", and "Disconnect" (with an Alert confirm)
  - a disconnected link shows "Reconnect", which opens TellerConnect with `enrollmentId` (Teller's repair mode). Its `onSuccess` goes through the same `linkBank`, which reactivates the link (Task 3).
  - empty state: "Link a bank and new purchases show up in your inbox to review."

- [ ] **Step 1: Write failing tests** (with `react-native-webview` mocked):
  ```ts
  it('lists links with owner, account toggles and sync status')
  it('shows Needs reconnecting for a disconnected link')
  it('toggling an account calls setAccountIncluded')
  it('a success message from Teller Connect calls linkBank with the enrollment and closes the modal')
  it('ignores malformed WebView messages')
  it('disconnect asks for confirmation first')
  it('Reconnect opens Teller Connect in repair mode for that enrollment')
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Install the WebView with `npx expo install react-native-webview` if that can reach Expo. Otherwise use `npm i react-native-webview@<version listed in expo's bundledNativeModules.json>` and record the ruling.
- [ ] **Step 4: Run `npm run test:app`** and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: connect banks with Teller`

---

### Task 7: Inbox screen and Home banner

**Files:**
- Create: `src/screens/InboxScreen.tsx`, `src/app/(app)/inbox.tsx`
- Modify: `src/screens/HomeScreen.tsx`, `src/app/(app)/_layout.tsx`
- Test: `src/screens/__tests__/inbox.test.tsx`, plus additions to `src/screens/__tests__/home.test.tsx`

**Interfaces:**
- **Inbox:** "To review" and "Skipped" tabs. Each row shows the merchant (or description), amount, date, `${accountName} ••${lastFour} · ${ownerName}`, then CategoryChips and a Skip button.
  - Tapping a chip calls `acceptImport`, and the row leaves the list.
  - If `match` is set: "Looks like an expense already logged on Dec 3", with an "Already logged" button → `matchImport`.
  - The Skipped tab offers Undo → `unskipImport`.
  - Empty state: "All caught up."
- **Home:** when `inboxCount > 0`, a banner above the month card reads "3 purchases to review" (or "1 purchase to review"). Tapping it pushes `/inbox`.

- [ ] **Step 1: Write failing tests**
  ```ts
  it('accepts a purchase with one tap on a category')
  it('skips a purchase and shows it under Skipped with Undo')
  it('offers Already logged when there is a possible match')
  it('shows Your partner already sorted this one on already_decided and refreshes')
  it('labels each purchase with account and owner')
  // home.test.tsx
  it('shows the review banner with the count and opens the inbox')
  it('hides the banner when nothing is waiting')
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm run test:app`** and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: purchase inbox and review banner`

---

### Task 8: Live check and docs

**Files:**
- Create: `scripts/verify-bank.ts` (`npm run verify:bank`)
- Modify: `README.md`, `.env.example` (`TELLER_APPLICATION_ID`, `TELLER_ENV`, `TELLER_CERT`, `TELLER_KEY`, `TOKEN_ENCRYPTION_KEY`, optional `BANK_FUNCTION_URL`)

**Interfaces:**
- Consumes: the deployed function, `createAuth`, and Teller sandbox. A sandbox access token is created from Teller's dashboard or Connect with the sandbox user `username` / `password`; the script reads it from `TELLER_SANDBOX_TOKEN`.
- The script:
  1. signs up two throwaway users and pairs them
  2. `POST /links` with the sandbox token, then `POST /sync`, and checks the second sync imports 0
  3. reads the inbox, accepts one item, matches or skips another
  4. checks the month summary moved and an outsider sees no imports
  5. disconnects, then cleans up the household and users as `verify-neon.ts` does
  6. prints a sample of the raw transactions, so the `OUTFLOW_SIGN` assumption can be confirmed

- [ ] **Step 1: Write the script and the README section:**
  - creating the Teller app and downloading the certificate
  - `openssl rand -base64 32` for `TOKEN_ENCRYPTION_KEY`
  - `neon deploy --env .env.local`
  - `neon functions get bank`
  - `npm run verify:bank`
  - switching `TELLER_ENV` to `development` for real banks
- [ ] **Step 2: Run** `npx tsc --noEmit`, `npm run test:app`, `npm run test:db` and `npm run build`. Expected: all PASS.
- [ ] **Step 3: Commit** `feat: bank import live check and setup docs`
- [ ] **Step 4: Hand off to J:** run `neon deploy --env .env.local`, then `npm run verify:bank`, from J's terminal, because Neon and Teller are unreachable from Claude's workspaces. Confirm the sign convention from its output.
