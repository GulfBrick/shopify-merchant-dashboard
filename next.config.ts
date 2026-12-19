import type { NextConfig } from "next";

const publicData = ["./data/sample.csv", "./data/apparel-demo.csv"];
const privateData = ["./data/private/**", "./.env*", "./**/*.xlsx", "./**/*.zip"];

const nextConfig: NextConfig = {
  outputFileTracingIncludes: { "/": publicData, "/api/chat": publicData },
  outputFileTracingExcludes: { "/*": privateData, "/": privateData, "/api/chat": privateData, "next-server": privateData },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
