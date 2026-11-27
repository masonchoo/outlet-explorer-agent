import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  experimental: {
    agentFeedback: true,
  },
  // Cache Components / partial prefetching keep page containers alive with
  // React Activity. Imperative WebGL map libraries such as MapLibre do not
  // support that lifecycle, so keep the standard unmount/remount model.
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
