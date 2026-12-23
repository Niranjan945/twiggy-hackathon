import type { NextConfig } from "next";

/** The browser only talks to this site, which passes /api on to the API server. */
const config: NextConfig = {
  rewrites: async () => [{ source: "/api/:path*", destination: `${process.env.API_URL ?? "http://127.0.0.1:4000"}/api/:path*` }],
};

export default config;
