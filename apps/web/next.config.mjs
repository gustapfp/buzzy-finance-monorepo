import path from "node:path";

const SERVICE_URL = process.env.SERVICE_URL ?? "http://localhost:8080";

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.join(import.meta.dirname, "../../"),
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${SERVICE_URL}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
