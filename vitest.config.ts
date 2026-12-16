// nexxo-fp: d855f3c0
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

if (!process.env.DATABASE_URL_TEST && existsSync(".env")) {
  process.loadEnvFile(".env");
}

const alias = { "@": fileURLToPath(new URL("./src", import.meta.url)) };

export default defineConfig({
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: "unit",
          environment: "node",
          include: ["src/**/*.test.ts", "scripts/**/*.test.mjs"],
        },
      },
      {
        resolve: { alias },
        test: {
          name: "integration",
          environment: "node",
          include: ["tests/integration/**/*.test.ts"],
          fileParallelism: false,
          globalSetup: ["tests/setup/global-setup.ts"],
          env: {
            DATABASE_URL: process.env.DATABASE_URL_TEST ?? "",
            AUTH_SECRET: "test-secret-0123456789abcdef0123456789abcdef",
            APP_ORIGIN: "http://localhost:3000",
            EMAIL_TRANSPORT: "file",
          },
        },
      },
    ],
  },
});
