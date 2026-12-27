import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  ...(process.env.BUILD_TARGET === "desktop" ? { output: "export" as const } : {}),
};

export default nextConfig;
