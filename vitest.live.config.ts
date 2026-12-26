import { defineConfig } from 'vitest/config'
import { resolve } from 'node:path'

/** Live network tests (YouTube, JioSaavn, Monochrome). Run with `npm run test:live`. */
export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
      '@main': resolve(__dirname, 'src/main')
    }
  },
  test: {
    include: ['tests/live/**/*.test.ts'],
    environment: 'node',
    testTimeout: 120_000,
    hookTimeout: 120_000,
    fileParallelism: false
  }
})
