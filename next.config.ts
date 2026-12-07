import type { NextConfig } from "next";
import { readFileSync } from "node:fs";

// 머리줄의 버전 꼬리표(lib/core/version.ts)는 package.json의 version을 빌드 때 받는다
const { version } = JSON.parse(readFileSync("./package.json", "utf8")) as { version: string };

const nextConfig: NextConfig = {
  /* config options here */
  env: { NEXT_PUBLIC_APP_VERSION: version },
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
