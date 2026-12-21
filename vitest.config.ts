import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@agentgate/core": path.resolve(__dirname, "packages/core/src/index.ts"),
      "@agentgate/eval": path.resolve(__dirname, "packages/eval/src/index.ts"),
    },
  },
  test: {
    include: ["packages/*/tests/**/*.test.ts"],
    environment: "node",
  },
});
