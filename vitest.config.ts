import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    globals: false,
    // Windows + tmp + AV-scanned dirs make filesystem IO unpredictably slow;
    // many concurrent-IO tests need more than the 5s vitest default.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
