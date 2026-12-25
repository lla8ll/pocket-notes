import { defineConfig, devices } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4173';

export default defineConfig({
  testDir: './tests/browser',
  use: { baseURL, browserName: 'webkit' },
  projects: [
    { name: 'webkit-desktop', use: devices['Desktop Safari'] },
    { name: 'webkit-mobile', use: devices['iPhone 13'] },
  ],
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: baseURL,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  },
});
