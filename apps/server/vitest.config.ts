import { defineConfig } from "vitest/config";

// Unit tests only. Tests that use the database: `pnpm test:db`.
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    exclude: ["test/db/**", "**/node_modules/**"],
    env: {
      NODE_ENV: "test",
    },
  },
});
