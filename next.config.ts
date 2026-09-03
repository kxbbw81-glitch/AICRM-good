import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // 修复说明：[P0-子路径发布]，原因：/new 下发布时未设置 basePath 会让 Next 静态资源和路由落到根路径，与现有站点冲突。
  // 修复说明：[部署一致性]，原因：仓库硬编码 /new 而服务器实际以 /original 发布，构建时靠手工改源码对齐，易漂移；现改为环境变量驱动，构建时 NEXT_PUBLIC_BASE_PATH=/original 即发布到 /original，缺省保持 /new 兼容本地开发。
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || "/new",
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
  allowedDevOrigins: ['127.0.0.1', 'localhost', '0.0.0.0'],
};

export default nextConfig;
