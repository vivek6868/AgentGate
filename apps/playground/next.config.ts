import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@agentgate/core", "@agentgate/eval"],
  outputFileTracingRoot: path.join(__dirname, "../.."),
  agentRules: false,
};

export default nextConfig;
