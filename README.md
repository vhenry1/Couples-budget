# Couples Budget

A shared budget app for two partners. Each person has their own login, and the two accounts share one household. Every month has a total split into categories, unspent category money carries over to the next month, and expenses are logged by hand in about 3 taps.

Built with Expo (iOS and Android) and Neon Postgres. Neon handles sign-in, the Data API, and row-level security, so there is no server of its own.

- Design: `docs/superpowers/specs/2026-12-02-couples-budget-design.md`
- Plan: `docs/superpowers/plans/2026-12-03-couples-budget.md`

## 1. Set up Neon (once)

1. In the [Neon Console](https://console.neon.tech), create a project in an AWS region.
2. Turn on **Auth** (Managed Better Auth) and the **Data API**. Choose Managed Better Auth as the Data API's auth provider.
3. Create two branches: `dev` (for the app) and `test` (for tests).
4. Copy `.env.example` to `.env` and fill it in from the Console. Keep `.env` on your machine: it's git-ignored, so never commit it or paste it anywhere.

| Variable | Where it comes from | Used by |
|---|---|---|
| `EXPO_PUBLIC_NEON_AUTH_URL` | dev branch → Auth → Auth URL | the app |
| `EXPO_PUBLIC_NEON_DATA_API_URL` | dev branch → Data API → URL (ends in `/rest/v1`) | the app |
| `DATABASE_URL` | dev branch → Connection string (owner) | migrations only |
| `TEST_DATABASE_URL`, `TEST_NEON_AUTH_URL`, `TEST_NEON_DATA_API_URL` | the same values from the `test` branch | Neon-backed tests (coming later) |

The owner connection strings must never get an `EXPO_PUBLIC_` prefix, because anything with that prefix is bundled into the app.

5. Apply the database setup to each branch:

```bash
npm install
npx drizzle-kit migrate                                # dev (uses DATABASE_URL)
DATABASE_URL="$TEST_DATABASE_URL" npx drizzle-kit migrate  # test
```

6. In the Console, open the **Data API Advisor** and check that it reports no errors.

## 2. Run the app

```bash
npx expo install --fix   # line package versions up with the Expo SDK
npx expo start           # scan the QR code with Expo Go on your iPhone
npx expo start --android # Android emulator or device
```

## 3. Tests

```bash
npm run test:app   # app logic and screens (Jest)
npm run test:db    # database security and budget math (Vitest, local in-memory Postgres)
npm run typecheck
```

The database tests run every migration against an in-memory Postgres (PGlite). They mimic Neon's `authenticated` role and its `auth.user_id()` function, so the security rules and the carry-over math can be tested offline.

## How the data stays private

- Every table has row-level security turned on. People can only read or write rows for a household they belong to (`is_member()`).
- Creating a household, joining one, and making invite codes all go through database functions, so nobody can add themselves to someone else's household.
- Nobody can change who logged an expense, and no expense can be moved into another household.

## How carry-over works

For each category, money available this month = this month's amount + everything left over (or overspent) in earlier budget months. The leftover is recalculated every time instead of saved, so editing an old expense updates every later month. When a new month is opened for the first time, it copies the previous month's budget.
