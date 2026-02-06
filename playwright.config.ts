import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
  expect: {
    timeout: 10_000
  },
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:4173",
    headless: true
  },
  webServer: [
    {
      command: "QUEUE_DRIVER=memory RATE_LIMIT_DRIVER=memory bun run db:seed && QUEUE_DRIVER=memory RATE_LIMIT_DRIVER=memory bun run dev",
      url: "http://127.0.0.1:3000/api/v1/health",
      reuseExistingServer: false,
      timeout: 120_000
    },
    {
      command: "bun run web:dev:e2e",
      url: "http://127.0.0.1:4173/login",
      reuseExistingServer: false,
      timeout: 120_000
    }
  ]
});
