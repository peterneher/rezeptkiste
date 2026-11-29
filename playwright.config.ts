import { defineConfig, devices } from '@playwright/test'

// Jeder Worktree bekommt seinen eigenen festen Port (aus dem Ordnerpfad), damit
// parallele Testläufe sich nicht stören. PW_PORT setzt ihn ausdrücklich.
const worktreePort = () => 4200 + ([...process.cwd().toLowerCase()].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 700)
const PORT = Number(process.env.PW_PORT) || worktreePort()

export default defineConfig({
  testDir: 'tests/e2e',
  // Screenshot-Runden nur auf Anfrage (npm run screens, npm run screens:readme)
  grepInvert: process.argv.some((a) => /@screens|@readme/.test(a)) ? undefined : /@screens|@readme/,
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
    // nie einen schon laufenden Server übernehmen: das könnte der eines anderen
    // Worktrees sein – dann lieber laut scheitern als den falschen Stand testen
    reuseExistingServer: false,
  },
})
