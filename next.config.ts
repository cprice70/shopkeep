import type { NextConfig } from "next";
import path from "path";
import { securityHeaders } from "./lib/security-headers";

const nextConfig: NextConfig = {
  /* Strict linting and build options */
  reactStrictMode: true,
  /* Turbopack configuration */
  turbopack: {
    root: path.dirname(__filename),
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders({ isDev: process.env.NODE_ENV === "development" }),
      },
    ];
  },
};

export default nextConfig;
