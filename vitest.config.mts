import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@oculyr/api-client': fileURLToPath(new URL('./packages/api-client/src/index.ts', import.meta.url)),
      '@oculyr/shared-types': fileURLToPath(new URL('./packages/shared-types/src/index.ts', import.meta.url)),
      '@oculyr/sync': fileURLToPath(new URL('./packages/sync/src/index.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['{apps,packages}/**/*.{test,spec}.{ts,tsx}'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/dist-auth/**', '**/e2e/**', '**/e2e-auth/**', '**/e2e-session/**'],
    reporters: ['default', 'junit'],
    outputFile: { junit: 'test-results/unit.xml' },
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts'],
      exclude: ['**/index.ts', '**/types.ts'],
      reporter: ['text', 'lcov'],
      thresholds: { statements: 90, branches: 85, functions: 90, lines: 90 },
    },
  },
})
