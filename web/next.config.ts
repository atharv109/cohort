import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Parallel builds (one per teammate or agent) each need their own output folder.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  // Security-upgrade agent flows; set by the next upgrade --agent=security flow.
  experimental: { agentUpgrade: "security" },
  turbopack: {
    // OneDrive paths make Turbopack infer the wrong workspace root (the parent
    // folder), which truncates the Tailwind output. Pin it to the web app.
    root: path.resolve(__dirname ?? "."),
    rules: {
      // Tailwind only processes the global stylesheet; CSS modules and plain CSS files stay untouched.
      "globals.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
