import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Keep Node-native logging and Redis queue drivers external from Next.js server bundles.
  serverExternalPackages: ["pino", "bullmq", "ioredis"],
};

export default nextConfig;
