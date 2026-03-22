import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: 'export',  // This exports static HTML/JS files
  experimental: {
    workerThreads: false,
    cpus: 1,
  },
  images: {
    unoptimized: true  // Required for static export
  }
};

export default nextConfig;

