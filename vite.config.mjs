import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  // Expose only this existing public setting, never the process environment.
  const publicSettings = loadEnv(mode, process.cwd(), ["REACT_APP_API_URL", "REACT_APP_RESEARCH_FOLIO", "REACT_APP_TURNSTILE_SITE_KEY"]);
  const { REACT_APP_API_URL = "", REACT_APP_RESEARCH_FOLIO = "on", REACT_APP_TURNSTILE_SITE_KEY = "" } = publicSettings;
  return {
    plugins: [react()],
    // No automatic VITE_* exposure; the exact public override below is sufficient.
    envPrefix: [],
    define: {
      "process.env.REACT_APP_API_URL": JSON.stringify(REACT_APP_API_URL),
      "process.env.REACT_APP_RESEARCH_FOLIO": JSON.stringify(REACT_APP_RESEARCH_FOLIO),
      "process.env.REACT_APP_TURNSTILE_SITE_KEY": JSON.stringify(REACT_APP_TURNSTILE_SITE_KEY),
      "process.env.PUBLIC_URL": JSON.stringify(""),
    },
    build: { outDir: "build" },
    // The end-of-turn worker finds its WebAssembly relative to itself, which needs a module worker.
    worker: { format: "es" },
    server: { host: "127.0.0.1", port: 3000, strictPort: true },
    preview: { host: "127.0.0.1", port: 3000, strictPort: true },
  };
});
