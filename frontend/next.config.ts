import type { NextConfig } from "next";

// `npm run build:firebase` đặt STATIC_EXPORT=1: xuất web tĩnh (dist/client) cho Firebase Hosting.
// Trang chỉ có một route client ("use client"), không cần máy chủ SSR.
const staticExport = process.env.STATIC_EXPORT === "1";

const nextConfig: NextConfig = {
  ...(staticExport ? { output: "export" as const, trailingSlash: false } : {}),
};

export default nextConfig;
