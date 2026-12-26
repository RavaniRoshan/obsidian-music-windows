import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 90_000,
  workers: 1,
  retries: process.env.OBSIDIAN_SKIP_LIVE_E2E === '1' ? 0 : 1,
  reporter: [['list']],
  use: {
    trace: 'retain-on-failure'
  }
})
