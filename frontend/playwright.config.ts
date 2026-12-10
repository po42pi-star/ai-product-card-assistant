import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

const dataDir = mkdtempSync(join(tmpdir(), "studio-playwright-"));
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  use: {
    ...devices["Desktop Chrome"],
    baseURL: "http://127.0.0.1:8137",
    channel: process.env.STUDIO_BROWSER === "chrome" ? "chrome" : undefined,
  },
  webServer: {
    command: ".venv/bin/python -m uvicorn server.main:create_app --factory --host 127.0.0.1 --port 8137 --no-access-log",
    cwd: "..",
    url: "http://127.0.0.1:8137",
    env: { PRODUCT_STUDIO_DATA_DIR: dataDir, OPENAI_API_KEY: "" },
  },
});
