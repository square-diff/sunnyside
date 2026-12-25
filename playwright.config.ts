import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  // GitHub's machines have no graphics card, so every redraw of the room is slow there.
  timeout: process.env.CI ? 150_000 : 45_000,
  use: { actionTimeout: 10_000, baseURL: 'http://localhost:4183', channel: process.env.CI ? undefined : 'chrome', viewport: { width: 1360, height: 860 }, serviceWorkers: 'block' },
  webServer: [
    { command: 'npx vite preview --port 4183 --strictPort', port: 4183, reuseExistingServer: false },
    // The dev server loads modules differently from the build, so it gets a test of its own.
    { command: 'npx vite --port 4184 --strictPort --bypass-lock', port: 4184, reuseExistingServer: false },
  ],
})
