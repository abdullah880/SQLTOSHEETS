import { defineConfig } from "vitest/config";

/**
 * Web test suite config (see egress note in egress.ts — production
 * never sets the loopback flag).
 */
export default defineConfig({
  test: {
    env: {
      SQLTS_EGRESS_ALLOW_LOOPBACK: "1",
    },
    testTimeout: 30_000,
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      reportsDirectory: "test-results/coverage",
      include: ["src/lib/**/*.ts"],
      exclude: ["src/server.ts"],
      // GA-report honest numbers (run in --coverage): the [12] §7 gate
      // names run-engine/guard/crypto/billing ≥90% branch — current
      // measured values are reported in the GA report with the gap
      // logged as a known issue; the CI floor blocks REGRESSIONS below
      // today's level rather than pretending the target is met.
      thresholds: { lines: 70, branches: 58 },
    },
  },
});
