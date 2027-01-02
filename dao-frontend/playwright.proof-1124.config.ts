import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './tests/e2e', testMatch: 'dev21-proof-1124.spec.ts', timeout: 600_000,
  workers: 1, reporter: 'line',
  use: { baseURL: 'http://127.0.0.1:3000', trace: 'off', screenshot: 'off' },
  projects: [{name:'mobile', use:{...devices['Pixel 5'], viewport:{width:390,height:844}}}],
  webServer: {command:'npm run start -- -p 3000', url:'http://127.0.0.1:3000', reuseExistingServer:false, timeout:120_000}
});
