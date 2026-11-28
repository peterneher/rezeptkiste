import { defineConfig, devices } from '@playwright/test'

// PW_PORT: eigener Port, wenn in mehreren Worktrees gleichzeitig getestet wird
const PORT = Number(process.env.PW_PORT) || 4173

export default defineConfig({
  testDir: 'tests/e2e',
  // Screenshot-Runde nur auf Anfrage (npm run screens)
  grepInvert: process.argv.some((a) => a.includes('@screens')) ? undefined : /@screens/,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: `http://localhost:${PORT}/rezeptkiste/`,
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'android',
      use: { ...devices['Pixel 7'] },
    },
    {
      name: 'iphone',
      use: { ...devices['iPhone 15'] },
    },
  ],
  webServer: {
    command: `npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/rezeptkiste/`,
    reuseExistingServer: !process.env.CI,
  },
})
