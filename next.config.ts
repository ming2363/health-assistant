import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  basePath: "/health",
  poweredByHeader: false,
  serverExternalPackages: ["exceljs"],
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
};

export default nextConfig;
