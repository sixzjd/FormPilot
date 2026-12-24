import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
export default defineConfig({
  resolve: {
    alias: {
      '@gah/core': root + 'packages/core/src/index.ts',
      '@gah/browser-driver': root + 'packages/browser-driver/src/index.ts',
      '@gah/adapters': root + 'packages/adapters/src/index.ts',
    },
  },
  test: {
    include: ['packages/**/test/**/*.test.ts', 'tests/unit/**/*.test.ts'],
    testTimeout: 20000,
    hookTimeout: 20000,
  },
});
