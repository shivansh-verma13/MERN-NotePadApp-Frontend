import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  // Expose only this existing public setting, never the process environment.
  const publicSettings = loadEnv(mode, process.cwd(), ["REACT_APP_API_URL", "REACT_APP_RESEARCH_FOLIO", "VITE_NOTES_EXPORT_MEETING_ORIGIN"]);
  const { REACT_APP_API_URL = "", REACT_APP_RESEARCH_FOLIO = "on" } = publicSettings;
  return {
    plugins: [react()],
    // No automatic VITE_* exposure; the exact public override below is sufficient.
    envPrefix: [],
    define: {
      "process.env.REACT_APP_API_URL": JSON.stringify(REACT_APP_API_URL),
      "process.env.REACT_APP_RESEARCH_FOLIO": JSON.stringify(REACT_APP_RESEARCH_FOLIO),
      "import.meta.env.VITE_NOTES_EXPORT_MEETING_ORIGIN": JSON.stringify(publicSettings.VITE_NOTES_EXPORT_MEETING_ORIGIN ?? ""),
      "process.env.PUBLIC_URL": JSON.stringify(""),
    },
    build: { outDir: "build" },
    server: { host: "127.0.0.1", port: 3000, strictPort: true },
    preview: { host: "127.0.0.1", port: 3000, strictPort: true },
  };
});
