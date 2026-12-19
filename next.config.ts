import type { NextConfig } from "next";

const publicData = ["./data/sample.csv", "./data/apparel-demo.csv"];
const privateData = ["./data/private/**", "./.env*", "./**/*.xlsx", "./**/*.zip"];

const nextConfig: NextConfig = {
  async redirects() {
    // The public demo key belongs only to the reviewed preview branch.
    const preview = process.env.DASHBOARD_PREVIEW_URL;
    if (process.env.VERCEL_ENV !== "production" || !preview ||
        !/^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(preview)) return [];
    return [{ source: "/", destination: preview + "/", permanent: false }];
  },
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
