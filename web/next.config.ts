import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Parallel builds (one per teammate or agent) each need their own output folder.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  turbopack: {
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
