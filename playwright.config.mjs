import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";

// End-to-end tests in the installed Chrome, against the dev server. Every API
// request is answered by the test itself, so no account, server or AI is used.
const PORT = 3127;
const recording = fileURLToPath(new URL("./e2e/.generated/question.wav", import.meta.url));

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.mjs",
  globalSetup: "./e2e/support/global-setup.mjs",
  timeout: 60000,
  // Generous, for a busy machine; a passing check returns at once.
  expect: { timeout: 15000 },
  workers: 2,
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: "chrome",
    permissions: ["microphone"],
    serviceWorkers: "block",
    launchOptions: {
      args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
        `--use-file-for-fake-audio-capture=${recording}%noloop`],
    },
  },
  webServer: {
    command: `npx vite --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
    // Same-origin API paths, whatever this machine has set.
    env: { REACT_APP_API_URL: "", REACT_APP_TURNSTILE_SITE_KEY: "" },
  },
});
