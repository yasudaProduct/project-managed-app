import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // 取り込むファイル（上限 10MB。src/domains/external-import/import-upload.ts）を Server Action で受け取るため
      bodySizeLimit: "11mb",
    },
  },
};

export default nextConfig;
