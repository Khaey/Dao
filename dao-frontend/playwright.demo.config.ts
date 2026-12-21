import { defineConfig } from '@playwright/test';
import publicConfig from './playwright.public.config';

export default defineConfig({
  ...publicConfig,
  testMatch: '**/demo.spec.ts',
  workers: 1,
  webServer: undefined,
  use: { ...publicConfig.use, baseURL: 'https://dao-dev.logiclab.fr' },
});
