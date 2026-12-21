import { defineConfig, devices } from '@playwright/test';

const dev = process.env.DAO_DEMO_DEV === '1';
const baseURL = dev ? 'https://dao-dev.logiclab.fr' : 'http://127.0.0.1:3000';
export default defineConfig({
  testDir: './tests/demo', workers: 1, timeout: 120000,
  use: { baseURL, screenshot: 'only-on-failure',
    launchOptions: { executablePath: process.env.DEMO_CHROMIUM } },
  webServer: dev ? undefined : { command: 'npm run dev -- -H 127.0.0.1', url: baseURL, reuseExistingServer: true },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'mobile', use: { ...devices['Pixel 5'], viewport: { width: 390, height: 844 } } },
  ],
});
