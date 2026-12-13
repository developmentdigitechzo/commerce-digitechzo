import type { NextConfig } from "next";
import { staticSecurityHeaders } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  // Embedded Postgres (dev/POC) ships WASM + data files; keep it out of the bundle.
  serverExternalPackages: ["@electric-sql/pglite"],
  poweredByHeader: false,
  // Fallback for paths the proxy does not run on (static assets). Pages get these plus the nonce CSP
  // and optional HSTS from src/proxy.ts at request time (HSTS_ENABLED is read at runtime, not build time).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: Object.entries(staticSecurityHeaders({ hsts: false })).map(([key, value]) => ({ key, value })),
      },
    ];
  },
};

export default nextConfig;
