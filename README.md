# Couples Budget

A shared budget app for two partners. Each person has their own login, and the two accounts share one household. Every month has a total split into categories, unspent category money carries over to the next month, and expenses are logged by hand in about 3 taps.

Built with Expo (iOS and Android) and Neon Postgres. Neon handles sign-in, the Data API, and row-level security, so there is no server of its own.

- Design: `docs/superpowers/specs/2026-12-02-couples-budget-design.md`
- Plan: `docs/superpowers/plans/2026-12-03-couples-budget.md`

## 1. Set up Neon (once)

`neon.ts` declares the services: Postgres, Managed Better Auth (`auth: true`) and the Data API (`dataApi: true`).

```bash
npm install
npm i -g neon@latest
neon init -y --org-id org-misty-mountain-32333847 --project-id quiet-paper-48997088 --branch production --services postgres,auth
neon deploy          # provisions the services and writes .env.local
npm run db:migrate   # creates the tables, security rules and budget functions
npm run verify:neon  # end-to-end check: sign-up, household, invite, expense, privacy, sign-out
```

`neon deploy` writes these to `.env.local` (git-ignored):

| Variable | Used by |
|---|---|
| `NEON_AUTH_BASE_URL`, `NEON_DATA_API_URL` | the app, through `app.config.ts` (public URLs) |
| `DATABASE_URL`, `DATABASE_URL_UNPOOLED` | migrations and `verify:neon` only — never reaches the app |

Afterwards, in the Neon Console, the **Data API Advisor** should show no errors.

## 2. Run the app

```bash
npx expo install --fix   # line package versions up with the Expo SDK
npm run build            # bundles iOS and Android (expo export)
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
