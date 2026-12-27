import type { MetadataRoute } from "next";

// 私人站点：不收录
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", disallow: "/" }],
  };
}
