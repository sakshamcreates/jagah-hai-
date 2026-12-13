import type { NextConfig } from "next";

const api = (process.env.SURVEYOR_API_BASE_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");

const config: NextConfig = {
  devIndicators: false,
  async rewrites() {
    return [
      { source: "/api/v1/walkability/:path*", destination: `${api}/api/v1/walkability/:path*` },
      { source: "/api/v1/surveyor/:path*", destination: `${api}/api/v1/surveyor/:path*` },
      { source: "/api/v1/reviewer/:path*", destination: `${api}/api/v1/reviewer/:path*` },
      { source: "/api/v1/public-photos/:key", destination: `${api}/api/v1/public-photos/:key` },
    ];
  },
};

export default config;
