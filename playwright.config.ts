// nexxo-fp: 574eb8fe
import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

if (!process.env.DATABASE_URL_TEST && existsSync(".env")) {
  process.loadEnvFile(".env");
}
const databaseUrl = process.env.DATABASE_URL_TEST;
if (!databaseUrl) throw new Error("DATABASE_URL_TEST is not set");

const origin = "http://localhost:3100";

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: origin, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "pnpm build && pnpm start -p 3100",
    url: origin,
    timeout: 240_000,
    reuseExistingServer: false,
    env: {
      DATABASE_URL: databaseUrl,
      AUTH_SECRET: "e2e-secret-0123456789abcdef0123456789abcdef",
      EMAIL_TRANSPORT: "file",
      APP_ORIGIN: origin,
    },
  },
});
