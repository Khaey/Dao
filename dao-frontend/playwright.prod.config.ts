import { defineConfig, devices } from '@playwright/test';

// Recette d'une installation neuve (#848 T4/T7), lancée par ops/prod/rehearsal.sh sur des ressources jetables.
// Volontairement séparée de playwright.config.ts : le décompte exigé par la CI complète reste inchangé.
export default defineConfig({
  testDir: './tests/prod', timeout: 90_000, workers: 2, retries: 0, reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:3100', screenshot: 'only-on-failure', trace: 'off' },
  outputDir: process.env.DAO_RECETTE_DIR ? `${process.env.DAO_RECETTE_DIR}/echecs` : 'test-results',
  projects: [
    { name: 'pc', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'mobile', use: { ...devices['Pixel 5'], viewport: { width: 390, height: 844 } } },
  ],
});
