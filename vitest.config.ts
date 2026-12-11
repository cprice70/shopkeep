import { configDefaults, defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  // The repo's tsconfig preserves JSX for Next; Vitest needs the automatic runtime to compile .tsx tests.
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    environment: "jsdom",
    globals: true,
    // The real-database tests (tests/lib/sync-service-*.test.ts and
    // tests/helpers) all truncate and write the same shopkeep_sync_test
    // database, so test files must not interleave. The suite is small enough
    // that serializing files costs well under a second.
    fileParallelism: false,
    setupFiles: ["./tests/setup.ts"],
    // Glob patterns so nested copies are excluded too — e.g. git worktrees
    // checked out inside the repo carry their own node_modules and e2e specs.
    exclude: [
      ...configDefaults.exclude,
      "**/dist/**",
      "**/.idea/**",
      "**/.cache/**",
      "**/e2e/**",
      ".claude/**",
    ],
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./"),
    },
  },
});
