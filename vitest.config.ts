import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    // Node 24 can crash when threads that load `.ts` files are ended again and again (nodejs/node#66366). Users get
    // JavaScript, which is not affected. Remove this once Node 24 has the fix.
    execArgv: ['--no-wasm-code-gc'],
    hookTimeout: 120_000,
    include: ['packages/*/test/**/*.test.ts'],
    testTimeout: 120_000,
  },
});
