# Couples Budget — Design

Date: 2026-12-02
Status: Approved by J (2026-12-03)

## Intent

A React Native app for J and their partner to budget together. Each person
logs in with their own account. The two accounts share one household budget:
an overall amount set per month, split into categories. Both partners log
expenses by hand into the same pool and can see what's spent and what's left
at any time.

For now it's only for the two of them. It should still be built so that it
can open up to other couples later without a rewrite.

## Goals

- Separate logins for each partner, linked into one shared household.
- Each month has its own overall budget amount.
- That amount splits into categories (for example Groceries, Rent, Fun), each with its own amount.
- Logging an expense is fast: about 3 taps (amount, category, save).
- Both partners see the same numbers live: spent and remaining, overall and per category.
- Each expense records who added it.

## Non-goals (v1)

- Bank or card syncing (Plaid and similar). This may come later.
- Tracking who owes whom or splitting costs. The model is one shared pot.
- Multiple currencies. v1 is USD only.
- App store release, onboarding polish, or monetization.
- Offline-first sync. The app needs a connection to save.
- Push notifications.

## Anti-goals (signs it failed, even if it technically works)

- Logging an expense is slow enough that the two of them stop doing it.
- Anyone can read another household's data.
- Setting up each month's budget feels like a chore.

## Constraints

- The database is Neon Postgres. (J's choice)
- The app is React Native. (J's choice)
- Database credentials must never ship inside the app.

## Approaches considered

1. **No custom server: Neon Managed Better Auth, the Neon Data API, and row-level security (RLS).**
   The app queries Neon directly using the signed-in user's token. Postgres RLS
   policies are the security boundary. This is the least code and there's
   nothing extra to host. The risk is that one missing policy exposes a table,
   so the policies need tests.
2. **A small API layer** (Expo API routes or a Hono server) using Drizzle and the Neon serverless driver.
   All logic lives in one place, but there's more code and a server to deploy.

**Chosen: approach 1** (J picked it). If bank syncing or other trusted
logic is needed later, a small server function can be added next to the app.

## Decided by J

- Expenses are entered by hand in v1. Make it fast.
- It's for the two of them for now, with the foundations in place for other couples later.
- No custom server (approach 1).
- A new month copies the previous month's total and category amounts, and both can be edited.
- Unspent money in a category carries over to the next month.
- Sign-in is email and password.
- One partner uses an iPhone now, and an Android user comes later. Both platforms must work, and iOS is tested first.

## Design (calls Claude made, open to correction)

### Stack

- Expo with Expo Router, in TypeScript.
- `@neondatabase/neon-js` for auth and for Data API queries.
- The session token is kept in `expo-secure-store`.
- TanStack Query for fetching and caching data, and for refreshing after changes.
- Drizzle ORM for the schema, migrations, and RLS policies. The app itself never uses Drizzle at runtime.

### Data model

Money is stored as integer cents. Months are stored as the date of the first
day of that month.

- `households` (id, name, created_by, created_at)
- `household_members` (household_id, user_id, role `owner|member`, joined_at). Primary key is (household_id, user_id).
  Built for N members even though v1 has exactly two.
- `household_invites` (code, household_id, created_by, expires_at, used_by, used_at).
  This is the foundation for pairing up. In v1 one partner creates a code and the other enters it.
- `categories` (id, household_id, name, color, sort_order, archived_at).
  Categories belong to the household, not to a month. Archiving keeps old expenses intact.
- `monthly_budgets` (id, household_id, month, total_cents). Unique on (household_id, month).
- `category_budgets` (monthly_budget_id, category_id, amount_cents)
- `expenses` (id, household_id, category_id, amount_cents, spent_on date, note, created_by, created_at, updated_at)

### Security

- RLS is enabled on every table.
- A helper function, `is_member(household_id)`, is marked SECURITY DEFINER and STABLE. It checks `household_members` against `auth.user_id()`.
- Every policy follows the same rule: you can read and write rows only for households you belong to.
- Two cases need special handling: creating a household and joining one by invite. A new user isn't a member yet, so these go through SECURITY DEFINER RPC functions (`create_household(name)` and `join_household(code)`) instead of direct inserts.
- **Required tests:** two users in two separate households. Confirm that every table returns no rows across households and that every write across households fails.

### Budget rules

- The category amounts can add up to less than the monthly total. The difference shows as "Unassigned."
- If the category amounts add up to more than the total, show a warning. Don't block it.
- Expenses roll up into the month that contains their `spent_on` date.
- **New month:** the first time anyone opens a month that has no budget yet, copy the previous month's total and category amounts into it. It stays editable.
- **Carry-over:** a category's available amount for a month = its amount this month + whatever was left over last month.
  The carry-over is *calculated* from past months each time (in a SQL function or view), not stored. That way, editing or deleting an old expense keeps every later month correct.
  - Claude's call: overspending carries over too, so going $20 over on Fun last month means $20 less this month. It's easy to change this to "only leftovers carry."
  - Carry-over starts from the household's first budget month.
  - An archived category stops carrying anything over.
- The home screen shows each category's carried-over amount as a small "+$50 from Nov" line, so the numbers make sense.

### Screens

1. **Sign in / sign up**: email and password.
2. **Household setup** (first run only): create a household, which shows an invite code, or enter your partner's code.
3. **Home / This month**: overall spent of total with the amount left, then a list of categories, each with a progress bar. Arrows to move between months. A big "+" button.
4. **Add expense**: an amount keypad first, then a tap on a category chip, then save. The date defaults to today and the note is optional. This is the 3-tap path.
5. **Expenses list**: the month's expenses, newest first. Each row shows the category, the amount, and who added it. Filter by category. Tap a row to edit or delete it.
6. **Budget setup**: set the monthly total and each category's amount, and add, rename, or archive categories.
7. **Settings**: household name, invite code, sign out.

```
┌─────────────────────────┐
│  ‹  December 2026  ›    │
│  $1,240 of $3,000       │
│  ████████░░░░  $1,760 left
│                         │
│  Groceries  $310 / $600 │
│  ██████░░░░             │
│  Fun        $180 / $200 │
│  █████████░             │
│  Rent      $750 / $750  │
│  ██████████             │
│                    (+)  │
└─────────────────────────┘
```

### Platforms

- One Expo codebase for iOS and Android. During development it runs in Expo Go or a development build on the iPhone, and Android gets checked before the Android partner joins.

## Left to the builder

- Colors, icons, and visual styling. A light, friendly look.
- Folder structure, following Expo Router conventions.
- Loading and error states, and the details of the empty states.
