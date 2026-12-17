import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

// Use a system Chrome if one exists (CI images often ship one); otherwise Playwright's own Chromium.
const systemChrome = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => existsSync(p));

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  use: {
    baseURL: 'http://localhost:4173',
    viewport: { width: 1440, height: 900 },
    launchOptions: systemChrome ? { executablePath: systemChrome, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] } : {},
  },
  webServer: {
    command: 'npm run build && npm run preview',
    url: 'http://localhost:4173',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
