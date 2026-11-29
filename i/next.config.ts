import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 云托管部署：standalone 输出只包含运行所需的最小文件，配合 Dockerfile 用
  output: "standalone",
};

export default nextConfig;
