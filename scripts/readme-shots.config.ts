import { defineConfig } from '@playwright/test';
import base from '../playwright.config';

export default defineConfig({
  testDir: '.',
  testMatch: 'readme-screenshots.spec.ts',
  outputDir: '../artifacts/readme-shots',
  timeout: 900_000,
  workers: 1,
  reporter: 'list',
  use: { ...base.use, browserName: 'chromium', baseURL: 'http://localhost:3010' },
  webServer: {
    cwd: process.cwd(),
    command:
      'npm run build -- --outDir artifacts/readme-dist && npm run preview -- --outDir artifacts/readme-dist --port 3010 --strictPort',
    port: 3010,
  },
});
