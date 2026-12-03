# Couples Budget Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an Expo app where two partners share one household budget. Each month has a total split into categories, unspent category money carries over, and expenses are logged by hand. Data lives in Neon Postgres.

**Architecture:** There is no custom server. The app signs in with Neon Managed Better Auth and reads and writes through the Neon Data API using the user's token. Postgres row-level security (RLS) is the only security boundary: every row belongs to a household, and only members can touch it. The budget logic (copying a month forward and computing carry-over) lives in Postgres functions that the app calls over RPC, so both partners always see the same numbers.

**Tech Stack:** Expo (latest SDK) + Expo Router + TypeScript, `@neondatabase/neon-js`, `expo-secure-store`, TanStack Query, Drizzle ORM + drizzle-kit (schema and migrations only), Jest (`jest-expo` preset for app code, `node` environment for database tests), React Native Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-02-couples-budget-design.md`

## Global Constraints

- Store money as integer cents (`integer`/`bigint`) everywhere. Never use floats for money. USD only.
- Store months as a `date` set to the first day of the month (`YYYY-MM-01`).
- Store `spent_on` as the device's **local** calendar date (`YYYY-MM-DD`), never derived from a UTC timestamp.
- RLS is enabled on every table in `public`. The Data API role `authenticated` gets only the grants listed in Task 3.
- The owner database URL (`DATABASE_URL`) is used only by drizzle-kit and tests. It is never prefixed with `EXPO_PUBLIC_` and never imported from `app/` or `src/`.
- Only two values are public in the app: `EXPO_PUBLIC_NEON_AUTH_URL` and `EXPO_PUBLIC_NEON_DATA_API_URL`.
- Sign-in is email and password only.
- Must run on iOS and Android. Verify on iOS first.
- Carry-over: available(category, month) = budgeted + Σ over earlier budget months of (budgeted − spent). Overspending carries as a negative amount. Unassigned money does not carry.
- Logging an expense takes 3 taps from the home screen: "+" button, amount keypad entry, category chip, then Save.

## Review Focus

1. **Typed amounts:** `"12.5"`, `"12.50"`, `"1,000"`, `"0"`, `""`, `"12.345"`, `"abc"`. Valid amounts become cents. Zero, empty, and invalid input are rejected with a message instead of saving $0 or NaN. → Task 1 `parseCents` tests.
2. **Late-night expenses:** an expense saved at 11:30pm on Dec 31 belongs to December, not January (UTC). → Task 1 `toLocalDate` test.
3. **Both partners open a new month at the same moment:** exactly one budget is created, with no duplicate rows and no error. → Task 4 idempotency test.
4. **Bad invite codes:** expired, already used, or the joiner is already in a household. Each fails with a clear error and changes nothing. → Task 3 `join_household` tests.
5. **An expense pointing at another household's category,** through a crafted request. The write is rejected by RLS. → Task 3 cross-household category test.

---

## File Structure

```
couples-budget/
  app/                          Expo Router screens
    _layout.tsx                 providers + auth/household routing guard
    (auth)/sign-in.tsx
    (auth)/sign-up.tsx
    setup.tsx                   create or join household
    (app)/_layout.tsx           stack for signed-in users with a household
    (app)/index.tsx             Home / This month
    (app)/add-expense.tsx       modal, 3-tap flow
    (app)/expenses.tsx          month list + category filter
    (app)/expense/[id].tsx      edit / delete
    (app)/budget.tsx            month total + category amounts + manage categories
    (app)/settings.tsx
  src/
    lib/money.ts                parseCents, formatCents
    lib/dates.ts                toLocalDate, monthStart, addMonths, monthLabel
    lib/neon.ts                 single neon-js client (auth + data)
    api/households.ts           createHousehold, joinHousehold, myHousehold, createInvite
    api/budget.ts               ensureMonth, monthSummary, saveMonthBudget
    api/categories.ts           listCategories, createCategory, renameCategory, archiveCategory
    api/expenses.ts             listExpenses, addExpense, updateExpense, deleteExpense
    hooks/                      TanStack Query hooks wrapping src/api (one file per api module)
    components/                 AmountKeypad, CategoryChips, ProgressBar, MonthSwitcher
  db/
    schema.ts                   Drizzle tables
    migrations/0000_*.sql       generated tables
    migrations/0001_security.sql   custom: helpers, RLS, grants, household RPCs
    migrations/0002_budget_fns.sql custom: ensure_month_budget, month_summary
  tests/db/helpers.ts           test users + clients against a Neon test branch
  tests/db/*.test.ts
  src/**/__tests__/*.test.ts(x)
```

---

### Task 1: Scaffold the app and pure helpers

**Files:**
- Create: the Expo project (`npx create-expo-app@latest couples-budget --template tabs`, then remove the tab example screens), `jest.config.js`, `.env.example`, `.gitignore` (must include `.env`)
- Create: `src/lib/money.ts`, `src/lib/dates.ts`
- Test: `src/lib/__tests__/money.test.ts`, `src/lib/__tests__/dates.test.ts`

**Interfaces:**
- Produces:
  - `parseCents(input: string): { ok: true; cents: number } | { ok: false; error: string }`
  - `formatCents(cents: number): string`, for example `"$1,240.00"` and `"-$20.00"`
  - `toLocalDate(d: Date): string` returns `YYYY-MM-DD` in device local time
  - `monthStart(d: Date | string): string` returns `YYYY-MM-01`
  - `addMonths(month: string, n: number): string`
  - `monthLabel(month: string): string`, for example `"December 2026"`

- [ ] **Step 1: Scaffold.** Run `git init`. Install `jest-expo`, `@testing-library/react-native`, and `@tanstack/react-query`. Configure `jest.config.js` with two projects: `app` (preset `jest-expo`, roots `src`, `app`) and `db` (testEnvironment `node`, roots `tests/db`). Add npm scripts `test:app` and `test:db`.
- [ ] **Step 2: Write the failing tests**

```ts
// money.test.ts
expect(parseCents('12.5')).toEqual({ ok: true, cents: 1250 });
expect(parseCents('12.50')).toEqual({ ok: true, cents: 1250 });
expect(parseCents('1,000')).toEqual({ ok: true, cents: 100000 });
expect(parseCents(' 7 ')).toEqual({ ok: true, cents: 700 });
for (const bad of ['', '0', '0.00', '12.345', 'abc', '-5']) expect(parseCents(bad).ok).toBe(false);
expect(formatCents(124000)).toBe('$1,240.00');
expect(formatCents(-2000)).toBe('-$20.00');

// dates.test.ts  (run with TZ=America/New_York set in jest config for this file's project)
expect(toLocalDate(new Date(2026, 11, 31, 23, 30))).toBe('2026-12-31');
expect(monthStart('2026-12-31')).toBe('2026-12-01');
expect(addMonths('2026-12-01', 1)).toBe('2027-01-01');
expect(addMonths('2026-01-01', -1)).toBe('2025-12-01');
expect(monthLabel('2026-12-01')).toBe('December 2026');
```

- [ ] **Step 3: Run `npm run test:app`.** Expected: FAIL because the modules are not found.
- [ ] **Step 4: Implement both modules.** `parseCents` does string math (strip commas and spaces, then match `^\d+(\.\d{1,2})?$`) and never uses `parseFloat`. The date helpers do string and local `Date` math with no date library.
- [ ] **Step 5: Run `npm run test:app`.** Expected: PASS.
- [ ] **Step 6: Commit** `feat: scaffold expo app with money and date helpers`

---

### Task 2: Database schema

**Prerequisite (J, once):** Create a Neon project and enable **Data API with Managed Better Auth**. Create a `dev` branch and a `test` branch. Put the owner URLs in `.env` as `DATABASE_URL` (dev) and `TEST_DATABASE_URL`, and put the public URLs in `.env` as `EXPO_PUBLIC_NEON_AUTH_URL` and `EXPO_PUBLIC_NEON_DATA_API_URL`. Put the test branch's equivalents in `TEST_NEON_AUTH_URL` and `TEST_NEON_DATA_API_URL`.

**Files:**
- Create: `db/schema.ts`, `drizzle.config.ts`, `db/migrations/0000_*.sql` (generated)

**Interfaces:**
- Produces these tables (snake_case in SQL; all `id` columns are `uuid default gen_random_uuid()`; user ids are `text`, matching `auth.user_id()`):
  - `households(id, name text not null, created_by text not null, created_at timestamptz default now())`
  - `household_members(household_id fk→households on delete cascade, user_id text, display_name text not null, role text check in ('owner','member'), joined_at)`. `display_name` is how the expense list shows the partner's name, because the `neon_auth` user table isn't readable by the app., with PK (household_id, user_id) and a **unique index on user_id** (v1 allows one household per user)
  - `household_invites(code text pk, household_id fk, created_by text, expires_at timestamptz not null, used_by text null, used_at timestamptz null)`
  - `categories(id, household_id fk, name text not null, color text not null, sort_order int not null default 0, archived_at timestamptz null)`, with unique (household_id, id) so that composite FKs can point at it
  - `monthly_budgets(id, household_id fk, month date not null check (extract(day from month)=1), total_cents bigint not null default 0 check ≥0)`, with unique (household_id, month)
  - `category_budgets(monthly_budget_id fk on delete cascade, category_id fk, amount_cents bigint not null check ≥0)`, with PK (monthly_budget_id, category_id)
  - `expenses(id, household_id fk, category_id, amount_cents bigint not null check >0, spent_on date not null, note text null, created_by text not null default auth.user_id(), created_at, updated_at)`, with a **composite FK (household_id, category_id) → categories(household_id, id)** and an index on (household_id, spent_on)

- [ ] **Step 1: Write `db/schema.ts`** with the tables above, then run `npx drizzle-kit generate`.
- [ ] **Step 2: Apply to the dev and test branches** with `npx drizzle-kit migrate` (once per URL). Expected: the tables are listed in the Neon console.
- [ ] **Step 3: Commit** `feat(db): household, budget and expense schema`

---

### Task 3: Security — RLS, grants, and household RPCs

**Files:**
- Create: `db/migrations/0001_security.sql` (via `npx drizzle-kit generate --custom --name security`)
- Create: `tests/db/helpers.ts`, `tests/db/rls.test.ts`, `tests/db/households.test.ts`

**Interfaces:**
- Produces SQL:
  - `is_member(hid uuid) returns boolean`: SECURITY DEFINER, STABLE, `set search_path = public`
  - `create_household(p_name text, p_display_name text) returns uuid`: SECURITY DEFINER. Raises `'already_in_household'` if the caller is already a member. Inserts the household plus an owner membership row.
  - `create_invite() returns text`: SECURITY DEFINER. Requires membership. Creates a 6-character uppercase code (no 0/O/1/I) that expires in 7 days.
  - `join_household(p_code text, p_display_name text) returns uuid`: SECURITY DEFINER. Raises `'invalid_code'` (not found, expired, or used) or `'already_in_household'`. Marks the code used and inserts a member row, in one transaction.
- Produces TS test helpers:
  - `makeUser(): Promise<{ client: NeonClient; userId: string }>` signs up `test+<uuid>@example.com` on the test branch
  - `resetDb(): Promise<void>` truncates the public tables via `TEST_DATABASE_URL`

- [ ] **Step 1: Write the failing tests**

```ts
// rls.test.ts — A and B each create their own household and a category in it
it('hides other households on every table', async () => {
  // A has seeded a row in every table. B reads each table in full.
  for (const t of ['households','household_members','household_invites','categories','monthly_budgets','category_budgets','expenses']) {
    const { data } = await B.client.from(t).select('*');
    expect(data!.filter(belongsTo(aHousehold))).toHaveLength(0); // belongsTo checks household_id, id (households), or the parent budget (category_budgets)
  }
});
it('rejects writes into another household', async () => {
  const { error } = await B.client.from('expenses').insert({ household_id: aHousehold, category_id: aCategory, amount_cents: 100, spent_on: '2026-12-03' });
  expect(error).not.toBeNull();
});
it('rejects an expense using another household\'s category', async () => {
  const { error } = await B.client.from('expenses').insert({ household_id: bHousehold, category_id: aCategory, amount_cents: 100, spent_on: '2026-12-03' });
  expect(error).not.toBeNull();
});
it('rejects anonymous reads', async () => { /* unauthenticated client gets 0 rows or 401 on every table */ });

// households.test.ts
it('partner joins with a code and both see the same household');
it('rejects an expired code with invalid_code');   // set expires_at in the past via TEST_DATABASE_URL
it('rejects a used code with invalid_code');
it('rejects joining when already in a household with already_in_household');
```

- [ ] **Step 2: Run `npm run test:db`.** Expected: FAIL because the functions are missing or rows leak (RLS is off).
- [ ] **Step 3: Write `0001_security.sql`.** Create the functions above. `enable row level security` on all 7 tables. Grant `select, insert, update, delete` to `authenticated` on `categories, monthly_budgets, category_budgets, expenses`. Grant `select` only on `households, household_members, household_invites`. Grant `execute` on the four functions. Revoke everything from `anonymous`. Policies: one `for all to authenticated using (is_member(household_id)) with check (is_member(household_id))` per table that has `household_id`. On `households`, use `is_member(id)`. On `category_budgets`, check membership through `monthly_budgets`. On `expenses`, also require `created_by = auth.user_id()` in the insert check.
- [ ] **Step 4: Apply to the test branch, then run `npm run test:db`.** Expected: PASS. Also check that the Neon console's Data API Advisor shows no ERROR findings.
- [ ] **Step 5: Commit** `feat(db): RLS policies and household join flow`

---

### Task 4: Budget functions — month copy and carry-over

**Files:**
- Create: `db/migrations/0002_budget_fns.sql`
- Test: `tests/db/budget.test.ts`

**Interfaces:**
- Produces SQL (SECURITY INVOKER, so RLS applies; each raises `'not_member'` if `not is_member(p_household)`):
  - `ensure_month_budget(p_household uuid, p_month date) returns uuid`. Returns the `monthly_budgets.id` for that month. If missing, it creates the budget for **every missing month** from the latest existing budget month up to `p_month`, each copying the previous month's `total_cents` and its `category_budgets` for non-archived categories. If no budget exists at all, it creates one with total 0 and no category rows. Uses `insert … on conflict (household_id, month) do nothing` and then re-selects, so it is safe to call concurrently.
  - `month_summary(p_household uuid, p_month date) returns table(category_id uuid, name text, color text, budgeted_cents bigint, carried_cents bigint, spent_cents bigint, available_cents bigint)` covering the non-archived categories, ordered by `sort_order`.
    - `carried` = Σ over budget months m′ < p_month of (budgeted(c,m′) − spent(c,m′)). Only months that have a `monthly_budgets` row count, and spending before the household's first budget month is ignored.
    - `available` = budgeted + carried.
  - `month_totals(p_household uuid, p_month date) returns table(total_cents bigint, available_cents bigint, spent_cents bigint, assigned_cents bigint)`, where `available` = total + Σ carried and `assigned` = Σ budgeted.

- [ ] **Step 1: Write the failing tests** (one household, category Fun)

```ts
it('first month starts empty', async () => {
  await rpc('ensure_month_budget', { p_household: h, p_month: '2026-12-01' });
  expect(await totals('2026-12-01')).toMatchObject({ total_cents: 0 });
});
it('copies the previous month and fills gaps', async () => {
  // Dec: total 300000, Fun 20000 → ensure Mar 2027
  // Jan, Feb, Mar all exist with total 300000 and Fun 20000
});
it('carries leftovers forward', async () => { /* Dec Fun 20000, spent 15000 → Jan Fun carried 5000, available 25000 */ });
it('carries overspending as negative', async () => { /* Dec Fun 20000, spent 22000 → Jan carried -2000, available 18000 */ });
it('editing an old expense updates later months', async () => { /* change the Dec expense 15000→10000 → Jan carried 10000 */ });
it('is safe to call twice at once', async () => {
  await Promise.all([A.rpc(...'2027-01-01'), B.rpc(...'2027-01-01')]);
  // exactly one monthly_budgets row for 2027-01-01
});
it('archived categories drop out of summaries');
it('rejects non-members with not_member');
```

- [ ] **Step 2: Run `npm run test:db -- budget`.** Expected: FAIL because the functions don't exist yet.
- [ ] **Step 3: Write `0002_budget_fns.sql`** to the interfaces above, and apply it to the test branch. Grant `execute` to `authenticated`.
- [ ] **Step 4: Run `npm run test:db`.** Expected: all db tests PASS.
- [ ] **Step 5: Commit** `feat(db): month copy-forward and carry-over functions`

---

### Task 5: App data layer

**Files:**
- Create: `src/lib/neon.ts`, `src/api/{households,budget,categories,expenses}.ts`, `src/hooks/{useSession,useHousehold,useMonth,useCategories,useExpenses}.ts`
- Test: `src/api/__tests__/expenses.test.ts`

**Interfaces:**
- Consumes: the SQL functions from Tasks 3–4, and `toLocalDate` from Task 1.
- Produces:
  - `neon`: one client created with `EXPO_PUBLIC_NEON_AUTH_URL` and `EXPO_PUBLIC_NEON_DATA_API_URL`, with the session stored via `expo-secure-store`. **First, check the neon-js docs to see how it accepts a custom storage adapter.** If it has none, persist the session yourself in `useSession` and note that in the commit.
  - `type Household = { id: string; name: string }`. Also `myHousehold(): Promise<Household | null>`, `createHousehold(name: string, displayName: string): Promise<string>`, `joinHousehold(code: string, displayName: string): Promise<string>`, and `createInvite(): Promise<string>`.
  - `type CategoryLine = { categoryId; name; color; budgetedCents; carriedCents; spentCents; availableCents }`. Also `ensureMonth(h, month): Promise<string>` and `monthSummary(h, month): Promise<{ lines: CategoryLine[]; totalCents; availableCents; spentCents; assignedCents }>`.
  - `saveMonthBudget(h, month, totalCents, amounts: Record<categoryId, number>): Promise<void>`. This upserts `category_budgets`.
  - `type Category = { id; name; color; sortOrder }`. Also `listCategories(h)`, `createCategory(h, name, color)`, `renameCategory(id, name)`, and `archiveCategory(id)`.
  - `type Expense = { id; categoryId; amountCents; spentOn; note: string | null; createdBy: string; createdAt }`. Also `listExpenses(h, month, categoryId?)`, `addExpense(h, { categoryId, amountCents, spentOn?, note? })` (where `spentOn` defaults to `toLocalDate(new Date())`), `updateExpense(id, patch)`, and `deleteExpense(id)`.
  - Error mapping: the SQL errors `invalid_code`, `already_in_household`, and `not_member` become `AppError` with friendly messages ("That code didn't work — ask your partner for a new one.").
  - Hooks: after any expense or budget change, invalidate both `['month', h, month]` and **all later months** for that household (`['month', h]` prefix).

- [ ] **Step 1: Write the failing test.** Mock `neon`, then check that `addExpense(h, { categoryId: 'c', amountCents: 500 })` inserts `spent_on` equal to `toLocalDate(now)` and that RPC errors map to `AppError` messages.
- [ ] **Step 2: Run `npm run test:app -- expenses`.** Expected: FAIL.
- [ ] **Step 3: Implement** the modules above.
- [ ] **Step 4: Run `npm run test:app`.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: neon client, api modules and query hooks`

---

### Task 6: Sign-in, household setup, and routing

**Files:**
- Create: `app/_layout.tsx`, `app/(auth)/sign-in.tsx`, `app/(auth)/sign-up.tsx`, `app/setup.tsx`, `app/(app)/_layout.tsx`
- Test: `app/__tests__/routing.test.tsx`

**Interfaces:**
- Consumes: `useSession`, `useHousehold`, `createHousehold`, `joinHousehold`, `createInvite`
- Produces the routing rule: no session → `(auth)/sign-in`. Session with no household → `/setup`. Otherwise → `(app)`.

- [ ] **Step 1: Write failing tests** for the routing rule, covering the three states. Also add a setup test: entering an invalid code shows "That code didn't work — ask your partner for a new one."
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement the screens.** Sign-up and sign-in use email and password, and sign-up also asks for a first name, which is used as `displayName`. Setup has two choices:
  - "Start our budget": enter a household name, then show the invite code with a Share button (`Share.share`).
  - "Join my partner": a 6-character code field.
  - When creating a household, also create the default categories Groceries, Rent, Bills, Fun, and Other.
- [ ] **Step 4: Run tests.** Expected: PASS. Manual check in Expo Go on iPhone: sign up, create a household, see the code.
- [ ] **Step 5: Commit** `feat: auth and household setup flow`

---

### Task 7: Home screen

**Files:**
- Create: `app/(app)/index.tsx`, `src/components/{MonthSwitcher,ProgressBar}.tsx`
- Test: `app/(app)/__tests__/home.test.tsx`

**Interfaces:**
- Consumes: `useMonth(h, month)` (calls `ensureMonth`, then `monthSummary`), `formatCents`, `monthLabel`, `addMonths`

- [ ] **Step 1: Write failing tests** with a mocked summary:
  - The header shows `"$1,240.00 of $3,000.00"` and `"$1,760.00 left"`.
  - A Fun line with carried 5000 shows `"+$50.00 from Nov"`.
  - An overspent category shows its remaining amount as negative, with a warning color (`accessibilityLabel` includes "over budget").
  - If assigned is less than the total, an "Unassigned $X" line appears. If assigned is more than the total, a warning appears (non-blocking).
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement** the layout from the spec sketch. Arrows change the month. The "+" button opens `/add-expense`. The header links to Budget and Settings, and "See all" goes to Expenses. The empty state (total 0) shows "Set this month's budget" → `/budget`.
- [ ] **Step 4: Run tests.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: home month summary`

---

### Task 8: Add, list, edit, and delete expenses

**Files:**
- Create: `app/(app)/add-expense.tsx`, `app/(app)/expenses.tsx`, `app/(app)/expense/[id].tsx`, `src/components/{AmountKeypad,CategoryChips}.tsx`
- Test: `app/(app)/__tests__/add-expense.test.tsx`, `app/(app)/__tests__/expenses.test.tsx`

**Interfaces:**
- Consumes: `addExpense`, `listExpenses`, `updateExpense`, `deleteExpense`, `parseCents`, `useCategories`

- [ ] **Step 1: Write failing tests**
  - Add: type 1, 2, ., 5 on the keypad, tap the "Fun" chip, tap Save. `addExpense` is called once with `{ categoryId: fun, amountCents: 1250 }` and the modal closes.
  - Save is disabled until there is a valid amount and a category. An invalid amount shows the `parseCents` error.
  - The date and note fields are collapsed under "More" and are optional.
  - List: rows show the category, the amount, and "You" or the partner's display name. The category filter narrows the list.
  - Edit/delete: deleting asks for confirmation, then calls `deleteExpense`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** The amount keypad gets focus on open, with no system keyboard. The category chips are ordered by `sort_order`.
- [ ] **Step 4: Run tests.** Expected: PASS. Manual check: two phones or two simulators signed in as both partners. An expense added on one shows on the other after pull-to-refresh or reopening the app.
- [ ] **Step 5: Commit** `feat: expense logging, list and editing`

---

### Task 9: Budget setup and categories

**Files:**
- Create: `app/(app)/budget.tsx`
- Test: `app/(app)/__tests__/budget.test.tsx`

**Interfaces:**
- Consumes: `saveMonthBudget`, `useMonth`, `listCategories`, `createCategory`, `renameCategory`, `archiveCategory`

- [ ] **Step 1: Write failing tests.**
  - Edit the total to 3000 and Fun to 200, then save. `saveMonthBudget` is called with `(h, month, 300000, { fun: 20000, ... })`.
  - A live "Unassigned" line updates as you type, and over-assignment shows a warning without blocking Save.
  - You can add a category. Archiving one asks for confirmation that says "Past expenses keep this category".
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement** the screen. It always edits the month currently selected on Home.
- [ ] **Step 4: Run tests.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: monthly budget and category management`

---

### Task 10: Settings and the final check

**Files:**
- Create: `app/(app)/settings.tsx`, `README.md` (setup steps from the Task 2 prerequisite, plus how to run the tests)

- [ ] **Step 1: Implement Settings.** It shows the household name, a "Invite partner" button (`createInvite` + Share), and sign out.
- [ ] **Step 2: Run everything:** `npm run test:app && npm run test:db`. Expected: all PASS.
- [ ] **Step 3: Manual end-to-end on iPhone (Expo Go):** sign up as partner 1 and create a household. Sign up as partner 2 (on a second device or simulator) and join with the code. Set the December budget, log an expense with 3 taps, check it appears on both devices, go forward a month, and check the carry-over line.
- [ ] **Step 4: Android check:** run the same flow on an Android emulator (`npx expo start --android`). Fix any layout issues.
- [ ] **Step 5: Commit** `feat: settings and readme`
