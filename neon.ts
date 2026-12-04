import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  // Declare your Neon services here
  auth: true,
  dataApi: true,
  // Bank import: the only code that holds Teller credentials and bank tokens.
  functions: {
    bank: {
      name: "bank sync",
      source: "functions/bank/index.ts",
      env: {
        TELLER_ENV: { value: process.env.TELLER_ENV, required: true },
        TELLER_CERT: { value: process.env.TELLER_CERT, required: false },
        TELLER_KEY: { value: process.env.TELLER_KEY, required: false },
        TOKEN_ENCRYPTION_KEY: { value: process.env.TOKEN_ENCRYPTION_KEY, required: true },
      },
    },
  },
  triggers: {
    // Every 6 hours (UTC), off the top of the hour.
    "bank-sync": { type: "schedule", function: "bank", cron: "17 */6 * * *", functionPath: "/cron" },
  },
  // Branch policy: per-branch tuning
  branch: (branch) => {
    if (branch.isDefault) {
      // Default branch: no overrides, uses project defaults
      return {};
    }
    if (!branch.exists) {
      // New non-default branches: auto-expire
      // Run `neon checkout <name>` to create a new branch with these settings
      return { ttl: "7d" };
    }
    // Existing branch: no changes
    return {};
  },
});
