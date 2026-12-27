import { defineConfig } from "vitest/config";

// Tests of the whole API with the SQL database (`npm run test:db`). Every file gets
// its own empty database in memory, so the files can run side by side.
export default defineConfig({
  test: {
    include: ["test/db/**/*.test.ts"],
    maxWorkers: 4,
    testTimeout: 60_000,
    hookTimeout: 120_000,
    env: {
      NODE_ENV: "test",
    },
  },
});
