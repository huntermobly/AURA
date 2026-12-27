import { defineConfig } from "@playwright/test";

// Browser tests of both apps against the running app:
//   npm run seed -- --pipeline
//   npm run dev            (keep it running)
//   npm run test:e2e       (in a second terminal)
export default defineConfig({
  testDir: ".",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:5173",
    viewport: { width: 1360, height: 900 },
    screenshot: "only-on-failure",
  },
  outputDir: "../node_modules/.e2e-results",
});
