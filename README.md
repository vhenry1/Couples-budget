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

## Bank import (Teller)

Each partner can link banks. New posted purchases land in a shared **Inbox**: tap a category to turn one into an expense, tap "Already logged" if you typed it in yourself, or skip it. A Neon Function (`functions/bank`) is the only code that holds Teller credentials or bank tokens. It syncs every 6 hours and whenever you tap "Sync now".

1. **Create a Teller app** at [teller.io](https://teller.io) (the free developer tier covers 100 live connections). Note the **Application ID**, and download the **certificate** and **private key**. These are only needed for real banks, not sandbox.
2. **Add to `.env.local`:**
   ```
   TELLER_APPLICATION_ID=app_...
   TELLER_ENV=sandbox
   TOKEN_ENCRYPTION_KEY=<output of: openssl rand -base64 32>
   ```
   Keep `TOKEN_ENCRYPTION_KEY` safe and never change it. Bank tokens that are already stored can't be read without it.
3. **Deploy:**
   ```bash
   npm run db:migrate                 # adds the bank tables
   neon deploy --env .env.local       # deploys the `bank` function and its 6-hourly sync
   neon functions get bank            # if the app can't find the function, put invocation_url in BANK_FUNCTION_URL
   ```
   Functions run in aws-us-east-1/2, aws-eu-central-1 and aws-ap-southeast-1. `neon deploy` says so if your project is elsewhere.
4. **Check it end to end with fake banks:**
   ```bash
   npm run teller:sandbox   # open http://localhost:5173, connect with username / password, copy the token line into .env.local
   npm run verify:bank
   ```
   The check also prints raw sandbox transactions. Make sure purchases come through with the sign `OUTFLOW_SIGN` in `functions/bank/normalize.ts` expects. If they don't, change that one constant and the import picks up deposits instead of purchases.
5. **Switch to real banks:** set `TELLER_ENV=development`, `TELLER_CERT` and `TELLER_KEY` (the PEM contents; `\n` escapes are fine on one line), then run `neon deploy --env .env.local` again and restart Expo.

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
