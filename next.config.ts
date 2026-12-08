import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  basePath: "/health",
  poweredByHeader: false,
  serverExternalPackages: ["exceljs", "mem0ai", "better-sqlite3"],
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
};

export default nextConfig;
